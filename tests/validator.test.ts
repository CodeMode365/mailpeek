import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainFrom } from '../src/core/validate.ts';
import { checkDisposable, MailPeek, suggestDomainCorrection, validate, validateEmail } from '../src/index.ts';
import { isDisposableDomain } from '../src/intelligence/disposable.ts';

test('accepts standard addresses', () => {
  for (const email of [
    'hello@example.com',
    'first.last@example.co.uk',
    'user+tag@sub.example.org',
    "o'brien@example.ie",
    'x@example.io',
    '1234567890@example.com',
    '_under_score@example.com',
    'a!#$%&*+/=?^`{|}~-b@example.com',
    'user@xn--bcher-kva.de',
    'user@example.xn--p1ai',
  ]) {
    const r = validate(email);
    assert.equal(r.valid, true, email);
  }
});

test('normalizes: trims, lower-cases the domain, keeps local case', () => {
  const r = validate('  John.Doe@EXAMPLE.COM \n');
  assert.deepEqual(r, { valid: true, normalized: 'John.Doe@example.com', local: 'John.Doe', domain: 'example.com' });
});

test('converts internationalized domains to punycode', () => {
  const r = validate('kontakt@Bücher.de');
  assert.equal(r.valid, true);
  assert.equal(r.domain, 'xn--bcher-kva.de');
  assert.equal(r.normalized, 'kontakt@xn--bcher-kva.de');
  assert.equal(validate('info@münchen.рф').domain, 'xn--mnchen-3ya.xn--p1ai');
});

test('rejects malformed addresses with a reason', () => {
  const cases: Array<[unknown, string]> = [
    [undefined, 'not_a_string'],
    [42, 'not_a_string'],
    [null, 'not_a_string'],
    ['', 'empty'],
    ['   ', 'empty'],
    ['plainaddress', 'missing_at'],
    ['@example.com', 'invalid_local_part'],
    ['user@', 'invalid_domain'],
    ['a@b@example.com', 'invalid_local_part'],
    ['.user@example.com', 'invalid_local_part'],
    ['user.@example.com', 'invalid_local_part'],
    ['us..er@example.com', 'invalid_local_part'],
    ['us er@example.com', 'invalid_local_part'],
    ['"quoted"@example.com', 'invalid_local_part'],
    ['jöhn@example.com', 'invalid_local_part'],
    ['John <john@example.com>', 'invalid_local_part'],
    ['user@localhost', 'invalid_domain'],
    ['user@example', 'invalid_domain'],
    ['user@example.c', 'invalid_domain'],
    ['user@example.123', 'invalid_domain'],
    ['user@1.2.3.4', 'invalid_domain'],
    ['user@[1.2.3.4]', 'invalid_domain'],
    ['user@-example.com', 'invalid_domain'],
    ['user@example-.com', 'invalid_domain'],
    ['user@exa_mple.com', 'invalid_domain'],
    ['user@example..com', 'invalid_domain'],
    ['user@example.com.', 'invalid_domain'],
    ['user@exa mple.com', 'invalid_domain'],
    [`${'a'.repeat(65)}@example.com`, 'local_part_too_long'],
    [`user@${'a'.repeat(64)}.com`, 'invalid_domain'],
    [`${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.com`, 'too_long'],
    ['a'.repeat(5000), 'too_long'],
  ];
  for (const [input, reason] of cases) {
    const r = validate(input);
    assert.equal(r.valid, false, String(input));
    assert.equal(r.valid ? null : r.reason, reason, String(input));
  }
});

// The WHATWG URL host parser behind domainToASCII() stops at URL delimiters and percent-decodes,
// so these used to come back valid and rewritten (e.g. 'jane@evil.com/path' -> 'jane@evil.com').
const URL_SHAPED_DOMAINS = [
  'evil.com/path',
  'gmail.com?x=1',
  'gmail.com#frag',
  'gmail.com\\x',
  '%67mail.com',
  'gm\tail.com',
  'gm\nail.com',
  'gmail.com:25',
  '[gmail.com]',
  'gmail.com\u007f',
];

test('rejects URL-shaped domains instead of rewriting them', () => {
  for (const domain of URL_SHAPED_DOMAINS) {
    const input = `jane@${domain}`;
    assert.deepEqual(
      validate(input),
      { valid: false, normalized: null, local: null, domain: null, reason: 'invalid_domain' },
      JSON.stringify(input),
    );
    assert.equal(validateEmail(input).valid, false, JSON.stringify(input));
  }
});

test('domainFrom: URL-shaped domains are invalid, with or without a local part', () => {
  for (const domain of URL_SHAPED_DOMAINS) {
    assert.equal(domainFrom(`jane@${domain}`).domain, null, JSON.stringify(`jane@${domain}`));
    assert.equal(domainFrom(domain).domain, null, JSON.stringify(domain));
  }
});

test('checkDisposable and isDisposableDomain: URL-shaped domains never match the dataset', async () => {
  const none = { domain: null, disposable: false, matched: null, source: null };
  for (const input of ['jane@mailinator.com/x', 'jane@mailinator.com?x', 'mailinator.com#x', 'jane@%6dailinator.com']) {
    assert.deepEqual(await checkDisposable(input), none, JSON.stringify(input));
  }
  for (const domain of ['mailinator.com/x', 'mailinator.com?x', 'mailinator.com\\x', '%6dailinator.com']) {
    assert.equal(isDisposableDomain(domain), false, JSON.stringify(domain));
  }
});

test('suggestDomainCorrection: no suggestion for URL-shaped domains', () => {
  for (const input of ['jane@gmial.com/x', 'jane@gmial.com?x=1', 'jane@gmial.com#x', 'jane@gmial.com\\x', 'jane@%67mial.com']) {
    assert.deepEqual(suggestDomainCorrection(input), { domain: null, suggestions: [] }, JSON.stringify(input));
  }
});

test('stays fast on hostile input', () => {
  const start = performance.now();
  validate(`${'a.'.repeat(31)}a!@example.com`);
  validate(`${'a'.repeat(1000)}@${'b.'.repeat(400)}com`);
  assert.ok(performance.now() - start < 50);
});

test('MailPeek#validate matches validate()', () => {
  assert.deepEqual(new MailPeek().validate('a@example.com'), validate('a@example.com'));
});

test('constructor rejects bad options', () => {
  assert.throws(() => new MailPeek({ timeout: 0 }), TypeError);
  assert.throws(() => new MailPeek({ maxConcurrency: Number.NaN }), TypeError);
  assert.throws(() => new MailPeek({ heloName: 'bad\r\nMAIL FROM:<x>' }), TypeError);
  assert.throws(() => new MailPeek({ mailFrom: 'x>\r\nRCPT TO:<y@example.com' }), TypeError);
});
