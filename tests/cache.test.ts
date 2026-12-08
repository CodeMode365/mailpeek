import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TtlCache } from '../src/dns/cache.ts';
import { MailPeek, type DnsResolver } from '../src/index.ts';
import { mockResolver } from './helpers.ts';

const zone = {
  'example.com': { mx: [{ exchange: 'mail.example.com', priority: 10 }], a: ['192.0.2.1'] },
  'example.org': { mx: [{ exchange: 'mail.example.org', priority: 10 }] },
  'example.net': { mx: [{ exchange: 'mail.example.net', priority: 10 }] },
  'mail.example.com': { a: ['192.0.2.25'] },
  'servfail.example': { mx: 'ESERVFAIL' as const, a: 'ESERVFAIL' as const, aaaa: 'ESERVFAIL' as const },
};
const count = (queries: string[], query: string) => queries.filter((q) => q === query).length;
const nodata = (name: string) => Object.assign(new Error(`ENODATA ${name}`), { code: 'ENODATA' });

test('TtlCache: entries expire after their ttl', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const cache = new TtlCache<number>(10);
  cache.set('a', 1, 1000);
  t.mock.timers.tick(999);
  assert.equal(cache.get('a'), 1);
  t.mock.timers.tick(1);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.size, 0, 'expired entry is dropped on read');
});

test('TtlCache: least recently used entry is evicted first', () => {
  const cache = new TtlCache<number>(2);
  cache.set('a', 1, 1000);
  cache.set('b', 2, 1000);
  cache.get('a'); // a is now the most recently used
  cache.set('c', 3, 1000);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.evictions, 1);
  cache.set('a', 9, 0); // ttl 0 stores nothing and drops the old value
  assert.equal(cache.get('a'), undefined);
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(cache.evictions, 0);
});

test('identical lookups in flight share one query', async () => {
  const mock = mockResolver(zone, { delay: 20 });
  const peek = new MailPeek({ resolver: mock.resolver });
  const results = await Promise.all(Array.from({ length: 10 }, () => peek.checkMX('a@example.com')));
  assert.ok(results.every((r) => r.records.length === 1));
  assert.equal(count(mock.queries, 'mx:example.com'), 1);
  assert.deepEqual(peek.getCacheStats(), { entries: 1, maxEntries: 1000, hits: 0, misses: 1, deduplicated: 9, evictions: 0 });
  await peek.checkMX('b@example.com');
  assert.equal(peek.getCacheStats().hits, 1);
  assert.equal(count(mock.queries, 'mx:example.com'), 1);
});

test('answers are reused until cache.ttl; clearCache() forgets them and resets the counters', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const mock = mockResolver(zone);
  const peek = new MailPeek({ resolver: mock.resolver, cache: { ttl: 1000 } });
  await peek.checkMX('a@example.com');
  t.mock.timers.tick(999);
  await peek.checkMX('a@example.com');
  assert.equal(count(mock.queries, 'mx:example.com'), 1);
  t.mock.timers.tick(1);
  await peek.checkMX('a@example.com');
  assert.equal(count(mock.queries, 'mx:example.com'), 2);
  peek.clearCache();
  assert.deepEqual(peek.getCacheStats(), { entries: 0, maxEntries: 1000, hits: 0, misses: 0, deduplicated: 0, evictions: 0 });
  await peek.checkMX('a@example.com');
  assert.equal(count(mock.queries, 'mx:example.com'), 3);
});

test('address records live for their own TTL, capped at cache.ttl', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const queries: string[] = [];
  const resolver: DnsResolver = {
    resolveMx: async (name) => {
      queries.push(`mx:${name}`);
      throw nodata(name);
    },
    resolve4: async (name, options) => {
      queries.push(`a:${name}`);
      assert.deepEqual(options, { ttl: true }, 'TTLs are requested');
      return [{ address: name.startsWith('short') ? '192.0.2.1' : '192.0.2.2', ttl: name.startsWith('short') ? 2 : 86_400 }];
    },
    resolve6: async (name) => {
      queries.push(`aaaa:${name}`);
      throw nodata(name);
    },
  };
  const peek = new MailPeek({ resolver, cache: { ttl: 60_000, negativeTtl: 30_000 } });
  const both = () => Promise.all([peek.checkDomain('a@short.example'), peek.checkDomain('a@long.example')]);
  const [short] = await both();
  assert.equal(short.implicitMx, true);
  assert.deepEqual(short.a, ['192.0.2.1']);
  t.mock.timers.tick(1999);
  await both();
  assert.equal(queries.length, 6, 'everything cached');
  t.mock.timers.tick(1); // 2 s: the short record's TTL
  await both();
  assert.deepEqual(queries.slice(6), ['a:short.example']);
  t.mock.timers.tick(28_000); // 30 s: negative answers (NODATA) expire
  await both();
  assert.deepEqual(queries.slice(7).sort(), ['a:short.example', 'aaaa:long.example', 'aaaa:short.example', 'mx:long.example', 'mx:short.example']);
  t.mock.timers.tick(30_000); // 60 s: the long record is capped at cache.ttl
  queries.length = 0;
  await both();
  assert.ok(queries.includes('a:long.example'));
});

test('NXDOMAIN is cached for negativeTtl; failures are never cached', async () => {
  const mock = mockResolver(zone);
  const peek = new MailPeek({ resolver: mock.resolver });
  await peek.checkDomain('a@missing.example');
  await peek.checkDomain('b@missing.example');
  assert.equal(count(mock.queries, 'mx:missing.example'), 1);
  await peek.checkDomain('a@servfail.example');
  const r = await peek.checkDomain('b@servfail.example');
  assert.equal(r.error?.code, 'DNS_SERVFAIL');
  assert.equal(count(mock.queries, 'mx:servfail.example'), 2, 'SERVFAIL is retried, not remembered');

  const noNegative = new MailPeek({ resolver: mock.resolver, cache: { negativeTtl: 0 } });
  await noNegative.checkMX('a@missing.example');
  await noNegative.checkMX('a@missing.example');
  assert.equal(count(mock.queries, 'mx:missing.example'), 3);
});

test('cache.maxEntries bounds memory', async () => {
  const mock = mockResolver(zone);
  const peek = new MailPeek({ resolver: mock.resolver, cache: { maxEntries: 2 } });
  for (const domain of ['example.com', 'example.org', 'example.net']) await peek.checkMX(`a@${domain}`);
  assert.deepEqual(peek.getCacheStats(), { entries: 2, maxEntries: 2, hits: 0, misses: 3, deduplicated: 0, evictions: 1 });
  await peek.checkMX('a@example.com'); // evicted: queried again
  assert.equal(count(mock.queries, 'mx:example.com'), 2);
});

test('cache: false queries every time but still shares in-flight lookups', async () => {
  const mock = mockResolver(zone, { delay: 10 });
  const peek = new MailPeek({ resolver: mock.resolver, cache: false });
  await peek.checkMX('a@example.com');
  await peek.checkMX('a@example.com');
  assert.equal(count(mock.queries, 'mx:example.com'), 2);
  await Promise.all([peek.checkMX('a@example.com'), peek.checkMX('b@example.com')]);
  assert.equal(count(mock.queries, 'mx:example.com'), 3);
  assert.deepEqual(peek.getCacheStats(), { entries: 0, maxEntries: 0, hits: 0, misses: 3, deduplicated: 1, evictions: 0 });
});

test('cache options are validated', () => {
  assert.throws(() => new MailPeek({ cache: { maxEntries: 0 } }), TypeError);
  assert.throws(() => new MailPeek({ cache: { ttl: -1 } }), TypeError);
  assert.throws(() => new MailPeek({ cache: { negativeTtl: -1 } }), TypeError);
  assert.doesNotThrow(() => new MailPeek({ cache: { negativeTtl: 0 } }));
});
