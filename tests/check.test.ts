import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MailPeek, MailPeekError, verifyBatch, verifyEmail } from '../src/index.ts';
import { forbiddenFetch, localZone, mockResolver, smtpServer } from './helpers.ts';

const zone = {
  'example.com': { mx: [{ exchange: 'mail.example.com', priority: 10 }], a: ['192.0.2.1'] },
  'mail.example.com': { a: ['192.0.2.25'] },
  'example.org': { mx: [{ exchange: 'mx.example.org', priority: 5 }] },
  'mx.example.org': { a: ['192.0.2.26'] },
  'servfail.example': { mx: 'ESERVFAIL' as const, a: 'ESERVFAIL' as const, aaaa: 'ESERVFAIL' as const },
};

test('check() with defaults: DNS only, honest unknown verdict', async () => {
  const { resolver } = mockResolver(zone);
  const r = await new MailPeek({ resolver, fetch: forbiddenFetch }).check('jane@example.com');
  assert.deepEqual(r, {
    email: 'jane@example.com',
    verdict: 'unknown',
    score: 50,
    checks: {
      syntax: 'passed',
      domain: 'passed',
      mx: 'passed',
      disposable: 'passed',
      roleBased: 'passed',
      typo: 'passed',
      smtp: 'not_checked',
    },
    reasons: [
      { code: 'syntax_valid', points: 10, message: 'Valid email syntax' },
      { code: 'domain_exists', points: 10, message: 'Domain exists in DNS' },
      { code: 'mx_found', points: 20, message: 'Domain has 1 MX record' },
      { code: 'mail_host_resolves', points: 10, message: 'Mail host resolves to an IP address' },
      { code: 'not_disposable', points: 0, message: 'Domain is not in the disposable-domain lists' },
      { code: 'smtp_not_checked', points: 0, message: 'SMTP not checked: mailbox existence unknown' },
    ],
    syntax: { valid: true, normalized: 'jane@example.com', local: 'jane', domain: 'example.com' },
    domain: {
      domain: 'example.com',
      exists: true,
      mxRecords: ['mail.example.com'],
      mx: [{ exchange: 'mail.example.com', priority: 10 }],
      hasMailServer: true,
      nullMx: false,
      implicitMx: false,
      provider: null,
      a: ['192.0.2.1'],
      aaaa: [],
    },
    server: {
      hosts: ['mail.example.com'],
      host: 'mail.example.com',
      address: '192.0.2.25',
      resolvable: true,
      reachable: null,
    },
    mailbox: { status: 'unknown', confidence: 'none', reason: 'not_checked', catchAll: null, host: null, reply: null },
    analysis: { disposable: false, free: false, freeProvider: null, roleBased: false, role: null, suggestions: [] },
    intelligence: { gravatar: null, publicProfiles: [], sources: [] },
    overall: { status: 'unknown', score: null, reason: 'not_checked' },
  });
});

test('check() on invalid syntax skips the network', async () => {
  const { resolver, queries } = mockResolver(zone);
  const r = await new MailPeek({ resolver, fetch: forbiddenFetch, enableSMTP: true, enableIntelligence: true }).check('nope@');
  assert.equal(queries.length, 0);
  assert.equal(r.syntax.valid, false);
  assert.equal(r.verdict, 'undeliverable');
  assert.equal(r.score, 0);
  assert.deepEqual(r.overall, { status: 'invalid', score: 0, reason: 'invalid_syntax' });
});

test('check() never throws, even when the resolver misbehaves', async () => {
  const peek = new MailPeek({
    resolver: {
      resolveMx: () => {
        throw new Error('boom');
      },
      resolve4: () => Promise.reject('not an error object'),
      resolve6: async () => [],
    },
  });
  const r = await peek.check('a@example.com');
  assert.equal(r.overall.status, 'unknown');
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.domain.error?.code, 'DNS_ERROR');
});

test('checkMany: order, concurrency limit, independent failures', async () => {
  const mock = mockResolver(zone, { delay: 20 });
  const peek = new MailPeek({ resolver: mock.resolver, maxConcurrency: 2 });
  const inputs = ['hello@example.com', 'admin@example.org', 'bad address', 42, 'x@servfail.example', 'y@missing.example', 'z@example.com'];
  const results = await peek.checkMany(inputs);
  assert.equal(results.length, inputs.length);
  assert.deepEqual(
    results.map((r) => [r.email, r.overall.status, r.overall.reason]),
    [
      ['hello@example.com', 'unknown', 'not_checked'],
      ['admin@example.org', 'unknown', 'not_checked'],
      ['bad address', 'invalid', 'invalid_syntax'],
      ['', 'invalid', 'invalid_syntax'],
      ['x@servfail.example', 'unknown', 'dns_error'],
      ['y@missing.example', 'invalid', 'domain_not_found'],
      ['z@example.com', 'unknown', 'not_checked'],
    ],
  );
  // Each check runs at most 3 DNS queries at once (MX, A, AAAA), so 2 checks => at most 6.
  assert.ok(mock.maxActive() <= 6, `max in-flight queries ${mock.maxActive()}`);
  assert.ok(mock.maxActive() > 3, 'checks ran in parallel');
});

test('checkMany accepts any iterable and empty input', async () => {
  const { resolver } = mockResolver(zone);
  const peek = new MailPeek({ resolver });
  assert.deepEqual(await peek.checkMany([]), []);
  const r = await peek.checkMany(new Set(['hello@example.com']));
  assert.equal(r[0]?.domain.exists, true);
});

test('batch: one DNS lookup per domain, shared across the batch', async () => {
  const mock = mockResolver(zone, { delay: 5 });
  const emails = Array.from({ length: 200 }, (_, i) => `user${i}@${i % 2 ? 'example.com' : 'example.org'}`);
  const results = await verifyBatch(emails, { resolver: mock.resolver, concurrency: 20 });
  assert.equal(results.length, 200);
  assert.ok(results.every((r) => r.domain.hasMailServer === true));
  const mxQueries = mock.queries.filter((q) => q.startsWith('mx:'));
  assert.deepEqual(mxQueries.sort(), ['mx:example.com', 'mx:example.org']);
});

test('batch: progress callback and stable order', async () => {
  const { resolver } = mockResolver(zone, { delay: 2 });
  const seen: Array<[number, number]> = [];
  const emails = ['a@example.com', 'b@example.org', 'nope', 'c@example.com'];
  const results = await new MailPeek({ resolver }).checkMany(emails, {
    concurrency: 3,
    onProgress: (done, total) => seen.push([done, total]),
  });
  assert.deepEqual(seen, [[1, 4], [2, 4], [3, 4], [4, 4]]);
  assert.deepEqual(results.map((r) => r.email), ['a@example.com', 'b@example.org', 'nope', 'c@example.com']);
});

test('batch: cancellation rejects at once and stops scheduling', async () => {
  const mock = mockResolver({ 'slow.example': { mx: 'HANG', a: 'HANG', aaaa: 'HANG' } });
  const controller = new AbortController();
  const emails = Array.from({ length: 50 }, (_, i) => `u${i}@slow.example`);
  const run = new MailPeek({ resolver: mock.resolver, dnsTimeout: 10_000 }).checkMany(emails, {
    concurrency: 2,
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 20);
  const start = Date.now();
  await assert.rejects(run, { name: 'AbortError' });
  assert.ok(Date.now() - start < 1000, 'did not wait for DNS timeouts');
  // In-flight lookups are shared, so the two running checks sent one query of each type.
  assert.ok(mock.queries.length <= 3, `queries sent: ${mock.queries.length}`);
  await assert.rejects(new MailPeek({ resolver: mock.resolver }).checkMany(emails, { signal: controller.signal }), {
    name: 'AbortError',
  });
});

test('batch: cancellation closes open SMTP sessions', async () => {
  const smtp = await smtpServer({ delay: 300 });
  try {
    const { resolver } = mockResolver(localZone());
    const controller = new AbortController();
    const peek = new MailPeek({ resolver, smtpPort: smtp.port, enableSMTP: true, allowPrivateNetworks: true });
    const run = peek.checkMany(['a@example.test', 'b@example.test'], { signal: controller.signal });
    setTimeout(() => controller.abort(new Error('stop')), 100);
    await assert.rejects(run, /stop/);
    // The server sees the connection close; no further commands are sent.
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(!smtp.commands.some((c) => c.startsWith('RCPT')));
  } finally {
    await smtp.close();
  }
});

test('batch: size limit is enforced before any work', async () => {
  const { resolver, queries } = mockResolver(zone);
  const peek = new MailPeek({ resolver, maxBatchSize: 3 });
  await assert.rejects(peek.checkMany(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']), (e: unknown) => {
    assert.ok(e instanceof MailPeekError);
    assert.equal(e.code, 'BATCH_TOO_LARGE');
    return true;
  });
  assert.equal(queries.length, 0);
  await assert.rejects(peek.checkMany([], { concurrency: 0 }), TypeError);
});

test('verifyEmail is a one-call shortcut', async () => {
  const { resolver } = mockResolver(zone);
  const r = await verifyEmail('support@example.com', { resolver });
  assert.equal(r.analysis.roleBased, true);
  assert.equal(r.checks.roleBased, 'warning');
  await assert.rejects(verifyEmail('a@example.com', { timeout: -1 }), TypeError);
});

test('scoring: false drops the score but keeps the verdict and checks', async () => {
  const { resolver } = mockResolver(zone);
  const r = await new MailPeek({ resolver, scoring: false }).check('hello@example.com');
  assert.equal(r.score, null);
  assert.deepEqual(r.reasons, []);
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.checks.mx, 'passed');
});
