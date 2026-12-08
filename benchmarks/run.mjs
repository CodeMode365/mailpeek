// Benchmarks the built package (run `npm run bench`, which builds first).
// Everything runs offline: DNS answers come from an in-memory resolver with simulated latency.
import { performance } from 'node:perf_hooks';
import { MailPeek, suggestDomainCorrection, validate } from '../dist/index.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');
// Heap figures need --expose-gc (npm run bench passes it); without it they are skipped.
const heapUsed = () => (globalThis.gc ? (globalThis.gc(), process.memoryUsage().heapUsed) : Number.NaN);
const mb = (bytes) => (Number.isNaN(bytes) ? 'n/a' : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function bench(name, iterations, fn) {
  for (let i = 0; i < Math.min(iterations, 10_000); i++) fn(i); // warm up
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn(i);
  const ms = performance.now() - start;
  console.log(`${name.padEnd(44)} ${fmt((iterations / ms) * 1000).padStart(12)} ops/s`);
}

const ADDRESSES = [
  'jane.doe@example.com',
  'support+tickets@sub.example.co.uk',
  'user@xn--bcher-kva.example',
  'not an address',
  'a@b',
  `${'x'.repeat(70)}@example.com`,
  'test@gmial.com',
  'name@[192.0.2.1]',
];

console.log(`mailpeek benchmarks, Node ${process.version}, ${process.platform}/${process.arch}\n`);

bench('validate() (mixed valid and invalid)', 500_000, (i) => validate(ADDRESSES[i % ADDRESSES.length]));
const DOMAINS = ['jane@gmial.com', 'jane@acme-corp.com', 'jane@hotmial.co.uk', 'jane@outlook.com', 'jane@yaho.com'];
bench('suggestDomainCorrection()', 200_000, (i) => suggestDomainCorrection(DOMAINS[i % DOMAINS.length]));

// Disposable dataset: cold load (dynamic import + Set construction), then lookups.
const heapBefore = heapUsed();
let start = performance.now();
const { isDisposableDomain, DISPOSABLE_SOURCE } = await import('../dist/intelligence/disposable.js');
const loadMs = performance.now() - start;
console.log(
  `${'disposable dataset load (cold)'.padEnd(44)} ${loadMs.toFixed(1).padStart(9)} ms   (${fmt(DISPOSABLE_SOURCE.count)} domains, ${mb(heapUsed() - heapBefore)} heap)`,
);
const LOOKUPS = ['mailinator.com', 'inbox.mailinator.com', 'example.com', 'gmail.com'];
bench('isDisposableDomain()', 1_000_000, (i) => isDisposableDomain(LOOKUPS[i % LOOKUPS.length]));

// In-memory resolver: every query takes `latency` ms; mail hosts resolve to a documentation address.
function fakeDns(latency) {
  let queries = 0;
  const wait = () => new Promise((r) => setTimeout(r, latency));
  const answer = async (name, type) => {
    queries++;
    if (latency) await wait();
    if (type === 'mx') return [{ exchange: `mx.${name}`, priority: 10 }];
    if (type === 'a') return ['192.0.2.1'];
    throw Object.assign(new Error(`ENODATA ${name}`), { code: 'ENODATA' });
  };
  return {
    resolver: { resolveMx: (n) => answer(n, 'mx'), resolve4: (n) => answer(n, 'a'), resolve6: (n) => answer(n, 'aaaa') },
    queries: () => queries,
  };
}

// Full check() on a warm cache: the CPU cost of one check without network waits.
{
  const dns = fakeDns(0);
  const peek = new MailPeek({ resolver: dns.resolver });
  await peek.check('warm@example.com');
  const n = 20_000;
  start = performance.now();
  for (let i = 0; i < n; i++) await peek.check(`user${i}@example.com`);
  const ms = performance.now() - start;
  console.log(`${'check() with a warm DNS cache'.padEnd(44)} ${fmt((n / ms) * 1000).padStart(12)} ops/s`);
}

// Batch: 5,000 addresses over 50 domains, 2 ms per DNS query, concurrency 20.
console.log('\nverifyBatch: 5,000 addresses, 50 domains, 2 ms per DNS query, concurrency 20');
const emails = Array.from({ length: 5_000 }, (_, i) => `user${i}@domain${i % 50}.example`);
for (const [label, cache] of [
  ['shared cache (default)', undefined],
  ['cache: false', false],
]) {
  const dns = fakeDns(2);
  const peek = new MailPeek({ resolver: dns.resolver, cache });
  start = performance.now();
  const results = await peek.checkMany(emails, { concurrency: 20 });
  const ms = performance.now() - start;
  if (results.length !== emails.length) throw new Error('missing results');
  console.log(`  ${label.padEnd(24)} ${fmt(ms).padStart(6)} ms  ${fmt(dns.queries()).padStart(6)} DNS queries`);
}
