// End-to-end DNS tests: Node's own resolver (c-ares) talking to a local UDP DNS server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MailPeek } from '../src/index.ts';
import { dnsServer } from './helpers.ts';

let dns: Awaited<ReturnType<typeof dnsServer>>;

before(async () => {
  dns = await dnsServer({
    'example.com': {
      MX: [
        { type: 'MX', ttl: 300, priority: 20, exchange: 'mx2.example.com' },
        { type: 'MX', ttl: 300, priority: 10, exchange: 'mx1.example.com' },
      ],
      A: [{ type: 'A', ttl: 300, address: '192.0.2.10' }],
    },
    'mx1.example.com': { A: [{ type: 'A', ttl: 300, address: '192.0.2.1' }] },
    'implicit.example': { A: [{ type: 'A', ttl: 300, address: '192.0.2.20' }] },
    'empty.example': {},
    'nullmx.example': { MX: [{ type: 'MX', ttl: 300, priority: 0, exchange: '' }] },
    'servfail.example': { MX: 'SERVFAIL', A: 'SERVFAIL', AAAA: 'SERVFAIL' },
    'refused.example': { MX: 'REFUSED', A: 'REFUSED', AAAA: 'REFUSED' },
    'dropped.example': { MX: 'DROP', A: 'DROP', AAAA: 'DROP' },
    'short.example': { A: [{ type: 'A', ttl: 1, address: '192.0.2.30' }] },
  });
});
after(() => dns.close());

const peek = () => new MailPeek({ dnsServers: [dns.server], dnsTimeout: 300 });

test('MX records over the wire: sorted by priority, provider-neutral', async () => {
  const d = await peek().checkDomain('a@example.com');
  assert.equal(d.exists, true);
  assert.deepEqual(d.mx, [
    { exchange: 'mx1.example.com', priority: 10 },
    { exchange: 'mx2.example.com', priority: 20 },
  ]);
  assert.deepEqual(d.a, ['192.0.2.10']);
  const s = await peek().checkServer('a@example.com');
  assert.equal(s.host, 'mx1.example.com');
  assert.equal(s.address, '192.0.2.1');
});

test('NXDOMAIN: the domain does not exist', async () => {
  const d = await peek().checkDomain('a@missing.example');
  assert.equal(d.exists, false);
  assert.equal(d.hasMailServer, false);
  assert.equal(d.error, undefined);
});

test('NODATA for MX with an A record: implicit MX', async () => {
  const d = await peek().checkDomain('a@implicit.example');
  assert.equal(d.exists, true);
  assert.equal(d.implicitMx, true);
  assert.equal(d.hasMailServer, true);
  const empty = await peek().checkDomain('a@empty.example');
  assert.equal(empty.exists, true);
  assert.equal(empty.hasMailServer, false);
});

test('null MX (RFC 7505) over the wire', async () => {
  const d = await peek().checkDomain('a@nullmx.example');
  assert.equal(d.nullMx, true);
  assert.equal(d.hasMailServer, false);
});

test('SERVFAIL and REFUSED are inconclusive, never "does not exist"', async () => {
  const servfail = await peek().checkDomain('a@servfail.example');
  assert.equal(servfail.exists, null);
  assert.equal(servfail.hasMailServer, null);
  assert.equal(servfail.error?.code, 'DNS_SERVFAIL');
  const refused = await peek().checkDomain('a@refused.example');
  assert.equal(refused.exists, null);
  assert.equal(refused.error?.code, 'DNS_REFUSED');
  const r = await peek().check('a@servfail.example');
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.checks.domain, 'unknown');
});

test('unanswered queries time out as inconclusive', async () => {
  const start = Date.now();
  const d = await peek().checkDomain('a@dropped.example');
  assert.ok(Date.now() - start < 2000, `took ${Date.now() - start}ms`);
  assert.equal(d.exists, null);
  assert.equal(d.error?.code, 'DNS_TIMEOUT');
});

test('record TTLs reach the cache', async (t) => {
  const p = peek();
  await p.checkDomain('a@short.example');
  const sent = () => dns.queries.filter((q) => q === 'A:short.example').length;
  const first = sent();
  await p.checkDomain('a@short.example');
  assert.equal(sent(), first, 'cached within the 1 s TTL');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 1000 });
  await p.checkDomain('a@short.example');
  assert.equal(sent(), first + 1, 're-queried after the TTL');
});

test('dnsServers and resolver are exclusive; bad servers are rejected', () => {
  const resolver = { resolveMx: async () => [], resolve4: async () => [], resolve6: async () => [] };
  assert.throws(() => new MailPeek({ resolver, dnsServers: ['1.1.1.1'] }), TypeError);
  assert.throws(() => new MailPeek({ dnsServers: ['not a server'] }), /dnsServers/);
});
