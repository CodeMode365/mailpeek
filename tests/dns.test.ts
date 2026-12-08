import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { MailPeek } from '../src/index.ts';
import { closedPort, localZone, mockResolver, smtpServer } from './helpers.ts';

const zone = mockResolver({
  'example.com': {
    mx: [
      { exchange: 'mx2.example.com', priority: 20 },
      { exchange: 'MX1.Example.com.', priority: 10 },
    ],
    a: ['192.0.2.10'],
    aaaa: ['2001:db8::10'],
  },
  'mx1.example.com': { a: ['192.0.2.1'] },
  'mx2.example.com': { a: ['192.0.2.2'] },
  'nomx.example': { a: ['192.0.2.20'] },
  'nomail.example': {},
  'nullmx.example': { mx: [{ exchange: '', priority: 0 }], a: ['192.0.2.30'] },
  'servfail.example': { mx: 'ESERVFAIL', a: 'ESERVFAIL', aaaa: 'ESERVFAIL' },
  'slow.example': { mx: 'HANG', a: 'HANG', aaaa: 'HANG' },
  'mxslow.example': { mx: 'HANG', a: ['192.0.2.40'] },
  'brokenmx.example': { mx: [{ exchange: 'gone.example', priority: 10 }] },
  'flaky.example': { a: 'ESERVFAIL' },
});
const peek = new MailPeek({ resolver: zone.resolver, dnsTimeout: 50 });

test('valid MX records are sorted by priority and normalized', async () => {
  const mx = await peek.checkMX('hello@example.com');
  assert.deepEqual(mx, {
    domain: 'example.com',
    exists: true,
    nullMx: false,
    records: [
      { exchange: 'mx1.example.com', priority: 10 },
      { exchange: 'mx2.example.com', priority: 20 },
    ],
  });
  const d = await peek.checkDomain('hello@example.com');
  assert.equal(d.exists, true);
  assert.equal(d.hasMailServer, true);
  assert.deepEqual(d.mxRecords, ['mx1.example.com', 'mx2.example.com']);
  assert.deepEqual(d.a, ['192.0.2.10']);
  assert.deepEqual(d.aaaa, ['2001:db8::10']);
  assert.equal(d.error, undefined);
});

test('nonexistent domain (NXDOMAIN)', async () => {
  const d = await peek.checkDomain('user@missing.example');
  assert.equal(d.exists, false);
  assert.equal(d.hasMailServer, false);
  assert.equal(d.error, undefined);
  const mx = await peek.checkMX('user@missing.example');
  assert.equal(mx.exists, false);
  const r = await peek.check('user@missing.example');
  assert.deepEqual(r.overall, { status: 'invalid', score: 0, reason: 'domain_not_found' });
});

test('domain without MX falls back to its A record (implicit MX)', async () => {
  const d = await peek.checkDomain('user@nomx.example');
  assert.equal(d.exists, true);
  assert.deepEqual(d.mxRecords, []);
  assert.equal(d.implicitMx, true);
  assert.equal(d.hasMailServer, true);
  const s = await peek.checkServer('user@nomx.example');
  assert.deepEqual(s.hosts, ['nomx.example']);
  assert.equal(s.resolvable, true);
  assert.equal(s.reachable, null);
});

test('domain without MX or address records has no mail server', async () => {
  const d = await peek.checkDomain('user@nomail.example');
  assert.equal(d.exists, true);
  assert.equal(d.hasMailServer, false);
  const r = await peek.check('user@nomail.example');
  assert.equal(r.overall.status, 'invalid');
  assert.equal(r.overall.reason, 'no_mail_server');
});

test('null MX (RFC 7505) means no mail', async () => {
  const d = await peek.checkDomain('user@nullmx.example');
  assert.equal(d.nullMx, true);
  assert.equal(d.hasMailServer, false);
  assert.equal(d.implicitMx, false);
  assert.equal((await peek.check('user@nullmx.example')).overall.status, 'invalid');
});

test('SERVFAIL is inconclusive, not negative', async () => {
  const d = await peek.checkDomain('user@servfail.example');
  assert.equal(d.exists, null);
  assert.equal(d.hasMailServer, null);
  assert.equal(d.error?.code, 'DNS_SERVFAIL');
  const r = await peek.check('user@servfail.example');
  assert.deepEqual(r.overall, { status: 'unknown', score: null, reason: 'dns_error' });
});

test('DNS timeouts are inconclusive', async () => {
  const start = Date.now();
  const d = await peek.checkDomain('user@slow.example');
  assert.ok(Date.now() - start < 1000);
  assert.equal(d.exists, null);
  assert.equal(d.hasMailServer, null);
  assert.equal(d.error?.code, 'DNS_TIMEOUT');
  // A answers but MX times out: the domain exists, its mail setup is unknown.
  const partial = await peek.checkDomain('user@mxslow.example');
  assert.equal(partial.exists, true);
  assert.equal(partial.hasMailServer, null);
  assert.equal(partial.error?.code, 'DNS_TIMEOUT');
});

test('failed A lookup without MX is inconclusive', async () => {
  const d = await peek.checkDomain('user@flaky.example');
  assert.equal(d.hasMailServer, null);
  assert.equal(d.error?.code, 'DNS_SERVFAIL');
});

test('MX host that does not resolve', async () => {
  const s = await peek.checkServer('user@brokenmx.example');
  assert.deepEqual(s.hosts, ['gone.example']);
  assert.equal(s.resolvable, false);
  assert.equal(s.reachable, false);
});

test('invalid input never reaches DNS', async () => {
  const before = zone.queries.length;
  const d = await peek.checkDomain('not an email');
  assert.equal(d.error?.code, 'INVALID_INPUT');
  assert.equal((await peek.checkMX(null)).error?.code, 'INVALID_INPUT');
  assert.equal((await peek.checkServer('x@')).error?.code, 'INVALID_INPUT');
  assert.equal(zone.queries.length, before);
});

test('server check resolves hosts without connecting by default', async () => {
  const s = await peek.checkServer('hello@example.com');
  assert.deepEqual(s, {
    hosts: ['mx1.example.com', 'mx2.example.com'],
    host: 'mx1.example.com',
    address: '192.0.2.1',
    resolvable: true,
    reachable: null,
  });
});

test('TCP check: reachable server', async () => {
  const smtp = await smtpServer();
  after(() => smtp.close());
  const { resolver } = mockResolver(localZone());
  const tcp = new MailPeek({ resolver, enableTCP: true, smtpPort: smtp.port, timeout: 1000, allowPrivateNetworks: true });
  const s = await tcp.checkServer('user@example.test');
  assert.equal(s.reachable, true);
  assert.equal(s.address, '127.0.0.1');
});

test('TCP check: unreachable server (connection refused)', async () => {
  const { resolver } = mockResolver(localZone());
  const tcp = new MailPeek({ resolver, enableTCP: true, smtpPort: await closedPort(), timeout: 1000, allowPrivateNetworks: true });
  const s = await tcp.checkServer('user@example.test');
  assert.equal(s.resolvable, true);
  assert.equal(s.reachable, false);
  assert.equal(s.error?.code, 'CONNECTION_REFUSED');
  // Reachability alone never makes an address valid.
  const r = await tcp.check('user@example.test');
  assert.equal(r.server.reachable, false);
  assert.equal(r.overall.status, 'unknown');
});
