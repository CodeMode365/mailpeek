import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkDisposable,
  checkRoleBased,
  getProviderInfo,
  MailPeek,
  suggestDomainCorrection,
  verifyDomain,
} from '../src/index.ts';
import { DISPOSABLE_SET, DISPOSABLE_SOURCE, isDisposableDomain } from '../src/intelligence/disposable.ts';
import { editDistance } from '../src/intelligence/suggestions.ts';
import { forbiddenFetch, mockResolver } from './helpers.ts';

const zone = {
  'acme.com': { mx: [{ exchange: 'aspmx.l.google.com', priority: 1 }, { exchange: 'alt1.aspmx.l.google.com', priority: 5 }] },
  'aspmx.l.google.com': { a: ['192.0.2.50'] },
  'gmail.com': { mx: [{ exchange: 'gmail-smtp-in.l.google.com', priority: 5 }] },
  'gmail-smtp-in.l.google.com': { a: ['192.0.2.51'] },
  'tiny.example': { a: ['192.0.2.52'] },
  'mailinator.com': { mx: [{ exchange: 'mail.mailinator.com', priority: 10 }] },
  'mail.mailinator.com': { a: ['192.0.2.53'] },
  'gmial.com': { a: ['192.0.2.54'] },
};
const peek = (options = {}) => new MailPeek({ resolver: mockResolver(zone).resolver, fetch: forbiddenFetch, ...options });

// --- Disposable domains

test('bundled dataset: source, license and size are recorded', () => {
  assert.equal(DISPOSABLE_SOURCE.license, 'CC0-1.0');
  assert.match(DISPOSABLE_SOURCE.commit, /^[0-9a-f]{40}$/);
  assert.equal(DISPOSABLE_SET.size, DISPOSABLE_SOURCE.count);
  assert.ok(DISPOSABLE_SET.size > 1000);
  for (const free of ['gmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'proton.me']) {
    assert.equal(DISPOSABLE_SET.has(free), false, `${free} is not disposable`);
  }
});

test('isDisposableDomain: dataset, parent domains, IDN and junk input', () => {
  assert.equal(isDisposableDomain('mailinator.com'), true);
  assert.equal(isDisposableDomain(' Inbox.MAILINATOR.com '), true);
  assert.equal(isDisposableDomain('example.com'), false);
  assert.equal(isDisposableDomain(''), false);
  assert.equal(isDisposableDomain(42 as unknown as string), false);
});

test('checkDisposable: dataset match, subdomain, address or domain input', async () => {
  assert.deepEqual(await checkDisposable('jane@mailinator.com'), {
    domain: 'mailinator.com',
    disposable: true,
    matched: 'mailinator.com',
    source: 'dataset',
  });
  assert.deepEqual(await checkDisposable('x.mailinator.com'), {
    domain: 'x.mailinator.com',
    disposable: true,
    matched: 'mailinator.com',
    source: 'dataset',
  });
  assert.deepEqual(await checkDisposable('jane@example.com'), { domain: 'example.com', disposable: false, matched: null, source: null });
  assert.deepEqual(await checkDisposable('not an address'), { domain: null, disposable: false, matched: null, source: null });
});

test('custom disposable lists and allowlist', async () => {
  const opts = { disposable: { domains: ['Burner.Example'], allow: ['mailinator.com'] } };
  assert.equal((await checkDisposable('a@burner.example', opts)).source, 'custom');
  assert.equal((await checkDisposable('a@sub.burner.example', opts)).matched, 'burner.example');
  assert.equal((await checkDisposable('a@mailinator.com', opts)).disposable, false, 'allowlist wins over the dataset');
  const customOnly = { disposable: { bundled: false, domains: ['burner.example'] } };
  assert.equal((await checkDisposable('a@mailinator.com', customOnly)).disposable, false);
  assert.equal((await checkDisposable('a@burner.example', customOnly)).disposable, true);
});

test('check(): disposable lowers the score and makes the verdict risky; can be disabled', async () => {
  const r = await peek().check('jane@mailinator.com');
  assert.equal(r.analysis.disposable, true);
  assert.equal(r.checks.disposable, 'failed');
  assert.equal(r.verdict, 'risky');
  assert.ok(r.reasons.some((x) => x.code === 'disposable' && x.points === -40));
  const off = await peek({ disposable: false }).check('jane@mailinator.com');
  assert.equal(off.analysis.disposable, null);
  assert.equal(off.checks.disposable, 'not_checked');
  assert.equal(off.verdict, 'unknown');
});

// --- Free providers and MX providers

test('free provider comes from the domain, never from MX hosting', async () => {
  const gmail = await getProviderInfo('jane@gmail.com', { resolver: mockResolver(zone).resolver });
  assert.equal(gmail.free, true);
  assert.equal(gmail.freeProvider, 'Gmail');
  assert.deepEqual(gmail.mxProvider, { name: 'Google', kind: 'mailbox' });

  const business = await getProviderInfo('acme.com', { resolver: mockResolver(zone).resolver });
  assert.deepEqual(business, {
    domain: 'acme.com',
    free: false,
    freeProvider: null,
    mxProvider: { name: 'Google', kind: 'mailbox' },
    mx: [
      { exchange: 'aspmx.l.google.com', priority: 1 },
      { exchange: 'alt1.aspmx.l.google.com', priority: 5 },
    ],
    mxCount: 2,
    implicitMx: false,
    nullMx: false,
    hasMailServer: true,
  });

  const implicit = await getProviderInfo('tiny.example', { resolver: mockResolver(zone).resolver });
  assert.equal(implicit.implicitMx, true);
  assert.equal(implicit.mxCount, 0);
  assert.equal(implicit.mxProvider, null);

  const invalid = await getProviderInfo('@@', { resolver: mockResolver(zone).resolver });
  assert.equal(invalid.domain, null);
  assert.equal(invalid.error?.code, 'INVALID_INPUT');
});

test('check(): free provider is information only', async () => {
  const r = await peek().check('jane@gmail.com');
  assert.equal(r.analysis.free, true);
  assert.equal(r.analysis.freeProvider, 'Gmail');
  const reason = r.reasons.find((x) => x.code === 'free_provider');
  assert.equal(reason?.points, 0);
  assert.equal(r.domain.provider?.name, 'Google');
});

// --- Role-based addresses

test('role-based addresses, +tags and custom prefixes', () => {
  assert.deepEqual(checkRoleBased('support@acme.com'), { roleBased: true, role: 'support' });
  assert.deepEqual(checkRoleBased('Support+Tickets@acme.com'), { roleBased: true, role: 'support' });
  assert.deepEqual(checkRoleBased('jane@acme.com'), { roleBased: false, role: null });
  assert.deepEqual(checkRoleBased('desk@acme.com', { rolePrefixes: ['Desk'] }), { roleBased: true, role: 'desk' });
  assert.deepEqual(checkRoleBased('nope'), { roleBased: false, role: null });
});

test('check(): role-based is a warning, not a failure', async () => {
  const r = await peek({ rolePrefixes: ['desk'] }).check('desk@acme.com');
  assert.equal(r.analysis.roleBased, true);
  assert.equal(r.checks.roleBased, 'warning');
  assert.equal(r.verdict, 'unknown');
  assert.ok(r.reasons.some((x) => x.code === 'role_based' && x.points === -10));
});

// --- Typo suggestions

test('editDistance counts swaps as one edit and stops early', () => {
  assert.equal(editDistance('gmial', 'gmail', 2), 1);
  assert.equal(editDistance('gmail', 'gmail', 2), 0);
  assert.equal(editDistance('abc', 'xyz', 2), 3);
  assert.equal(editDistance('a', 'abcdef', 2), 3);
});

test('suggestions for common slips', () => {
  const cases: Array<[string, string]> = [
    ['jane@gmial.com', 'gmail.com'],
    ['jane@gmal.com', 'gmail.com'],
    ['jane@gamil.com', 'gmail.com'],
    ['jane@gmail.con', 'gmail.com'],
    ['jane@gmail.co', 'gmail.com'],
    ['jane@yaho.com', 'yahoo.com'],
    ['jane@outlok.com', 'outlook.com'],
    ['jane@hotmial.com', 'hotmail.com'],
    ['jane@hotmial.co.uk', 'hotmail.co.uk'],
    ['jane@iclod.com', 'icloud.com'],
  ];
  for (const [input, expected] of cases) {
    const top = suggestDomainCorrection(input).suggestions[0];
    assert.equal(top?.domain, expected, input);
    assert.equal(top?.confidence, 'high', input);
    assert.equal(top?.email, `jane@${expected}`, input);
    assert.ok(top && top.similarity > 0.8 && top.similarity < 1, input);
  }
  const fakeTld = suggestDomainCorrection('jane@acme.con').suggestions;
  assert.deepEqual(fakeTld, [{ domain: 'acme.com', email: 'jane@acme.com', distance: 1, similarity: 0.88, confidence: 'medium' }]);
});

test('no suggestions for correct or unrelated domains', () => {
  for (const domain of ['gmail.com', 'hotmail.co.jp', 'hotmail.co.uk', 'gmx.de', 'acme.com', 'acme.co', 'ibm.com', 'me.com', 'g.com']) {
    assert.deepEqual(suggestDomainCorrection(`jane@${domain}`).suggestions, [], domain);
  }
  assert.deepEqual(suggestDomainCorrection('gmial.com'), {
    domain: 'gmial.com',
    suggestions: [{ domain: 'gmail.com', email: null, distance: 1, similarity: 0.89, confidence: 'high' }],
  });
  assert.deepEqual(suggestDomainCorrection(null), { domain: null, suggestions: [] });
  assert.equal(suggestDomainCorrection('a b@gmial.com').suggestions[0]?.email, null, 'no address built from an invalid local part');
});

test('check(): a suspected typo is reported, never applied', async () => {
  const r = await peek().check('jane@gmial.com');
  assert.equal(r.email, 'jane@gmial.com');
  assert.equal(r.syntax.normalized, 'jane@gmial.com');
  assert.equal(r.domain.domain, 'gmial.com');
  assert.equal(r.analysis.suggestions[0]?.email, 'jane@gmail.com');
  assert.equal(r.checks.typo, 'warning');
  assert.equal(r.verdict, 'risky');
  assert.ok(r.reasons.some((x) => x.code === 'typo_suspected' && x.points === -20));
});

// --- Domain verification

test('verifyDomain: DNS, mail hosts and signals without contacting a mailbox', async () => {
  const resolver = mockResolver(zone).resolver;
  const acme = await verifyDomain('acme.com', { resolver });
  assert.equal(acme.domain, 'acme.com');
  assert.equal(acme.valid, true);
  assert.equal(acme.acceptsMail, true);
  assert.equal(acme.dns.provider?.name, 'Google');
  assert.equal(acme.server.host, 'aspmx.l.google.com');
  assert.equal(acme.server.reachable, null, 'no connection without enableTCP');
  assert.equal(acme.disposable, false);
  assert.equal(acme.free, false);

  const fromAddress = await verifyDomain('jane@mailinator.com', { resolver });
  assert.equal(fromAddress.domain, 'mailinator.com');
  assert.equal(fromAddress.disposable, true);

  const missing = await verifyDomain('missing.example', { resolver });
  assert.equal(missing.acceptsMail, false);
  assert.equal(missing.dns.exists, false);

  const typo = await verifyDomain('gmial.com', { resolver });
  assert.equal(typo.suggestions[0]?.domain, 'gmail.com');

  const off = await verifyDomain('acme.com', { resolver, disposable: false });
  assert.equal(off.disposable, null);

  const invalid = await verifyDomain('not a domain', { resolver });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.error?.code, 'INVALID_INPUT');
});
