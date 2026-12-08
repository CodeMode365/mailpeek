import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MailPeek } from '../src/index.ts';
import { forbiddenFetch, mockResolver } from './helpers.ts';

const zone = {
  'example.com': { mx: [{ exchange: 'mail.example.com', priority: 10 }], a: ['192.0.2.1'] },
  'mail.example.com': { a: ['192.0.2.25'] },
  'example.org': { mx: [{ exchange: 'mx.example.org', priority: 5 }] },
  'mx.example.org': { a: ['192.0.2.26'] },
  'servfail.example': { mx: 'ESERVFAIL' as const, a: 'ESERVFAIL' as const, aaaa: 'ESERVFAIL' as const },
};

test('check() with defaults: DNS only, honest unknown verdict', async () => {
  const { resolver } = mockResolver(zone);
  const r = await new MailPeek({ resolver, fetch: forbiddenFetch }).check('hello@example.com');
  assert.deepEqual(r, {
    email: 'hello@example.com',
    syntax: { valid: true, normalized: 'hello@example.com', local: 'hello', domain: 'example.com' },
    domain: {
      domain: 'example.com',
      exists: true,
      mxRecords: ['mail.example.com'],
      hasMailServer: true,
      nullMx: false,
      implicitMx: false,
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
    intelligence: { gravatar: null, publicProfiles: [], sources: [] },
    overall: { status: 'unknown', score: null, reason: 'not_checked' },
  });
});

test('check() on invalid syntax skips the network', async () => {
  const { resolver, queries } = mockResolver(zone);
  const r = await new MailPeek({ resolver, fetch: forbiddenFetch, enableSMTP: true, enableIntelligence: true }).check('nope@');
  assert.equal(queries.length, 0);
  assert.equal(r.syntax.valid, false);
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
