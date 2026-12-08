import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyAnalysis, mailboxResult } from '../src/core/result.ts';
import { scoreResult, type ScoreInput } from '../src/core/score.ts';
import { validate } from '../src/index.ts';
import type { AddressAnalysis, DomainResult, MailboxResult, ServerResult } from '../src/index.ts';

const healthy: DomainResult = {
  domain: 'example.com',
  exists: true,
  mxRecords: ['mx.example.com'],
  mx: [{ exchange: 'mx.example.com', priority: 10 }],
  hasMailServer: true,
  nullMx: false,
  implicitMx: false,
  provider: null,
  a: [],
  aaaa: [],
};
const resolved: ServerResult = { hosts: ['mx.example.com'], host: 'mx.example.com', address: '192.0.2.1', resolvable: true, reachable: null };
const notChecked = mailboxResult('unknown', 'none', 'not_checked');

function score(over: {
  email?: string;
  domain?: Partial<DomainResult>;
  server?: Partial<ServerResult>;
  mailbox?: MailboxResult;
  analysis?: Partial<AddressAnalysis>;
  smtpRan?: boolean;
}) {
  const input: ScoreInput = {
    syntax: validate(over.email ?? 'jane@example.com'),
    domain: { ...healthy, ...over.domain },
    server: { ...resolved, ...over.server },
    mailbox: over.mailbox ?? notChecked,
    analysis: { ...emptyAnalysis(), disposable: false, ...over.analysis },
    smtpRan: over.smtpRan ?? over.mailbox !== undefined,
  };
  return scoreResult(input);
}
const codes = (r: ReturnType<typeof scoreResult>) => r.reasons.map((x) => `${x.code}:${x.points}`);
const typo = (confidence: 'high' | 'medium') => [{ domain: 'gmail.com', email: null, distance: 1, similarity: 0.89, confidence }];

test('healthy domain, SMTP not run: 50 and unknown, never deliverable', () => {
  const r = score({});
  assert.equal(r.score, 50);
  assert.equal(r.verdict, 'unknown');
  assert.deepEqual(codes(r), ['syntax_valid:10', 'domain_exists:10', 'mx_found:20', 'mail_host_resolves:10', 'not_disposable:0', 'smtp_not_checked:0']);
  assert.equal(r.checks.smtp, 'not_checked');
});

test('SMTP acceptance on a non-catch-all server: 90 and likely deliverable', () => {
  const r = score({ mailbox: mailboxResult('valid', 'medium', 'accepted') });
  assert.equal(r.score, 90);
  assert.equal(r.verdict, 'likely_deliverable');
  assert.equal(r.checks.smtp, 'passed');
});

test('weaker SMTP evidence is risky', () => {
  const cases: Array<[MailboxResult, number, string]> = [
    [mailboxResult('risky', 'low', 'catch_all_unknown'), 70, 'smtp_accepted_unverified:20'],
    [mailboxResult('risky', 'low', 'catch_all'), 60, 'smtp_catch_all:10'],
    [mailboxResult('risky', 'low', 'mailbox_full'), 60, 'smtp_mailbox_full:10'],
  ];
  for (const [mailbox, expected, code] of cases) {
    const r = score({ mailbox });
    assert.equal(r.score, expected, mailbox.reason);
    assert.equal(r.verdict, 'risky', mailbox.reason);
    assert.equal(r.checks.smtp, 'warning', mailbox.reason);
    assert.ok(codes(r).includes(code), mailbox.reason);
  }
});

test('inconclusive SMTP adds nothing and takes nothing away', () => {
  for (const reason of ['greylisted', 'temporary_failure', 'blocked', 'timeout', 'connection_failed', 'address_not_allowed'] as const) {
    const r = score({ mailbox: mailboxResult('unknown', 'none', reason) });
    assert.equal(r.score, 50, reason);
    assert.equal(r.verdict, 'unknown', reason);
    assert.equal(r.checks.smtp, 'unknown', reason);
  }
});

test('definite failures force 0 and undeliverable', () => {
  const cases = [
    { name: 'syntax', r: score({ email: 'nope@' }), check: 'syntax' as const },
    { name: 'NXDOMAIN', r: score({ domain: { exists: false, hasMailServer: false, mx: [], mxRecords: [] } }), check: 'domain' as const },
    { name: 'null MX', r: score({ domain: { nullMx: true, hasMailServer: false, mx: [], mxRecords: [] } }), check: 'mx' as const },
    { name: 'no mail server', r: score({ domain: { hasMailServer: false, mx: [], mxRecords: [] } }), check: 'mx' as const },
    {
      name: 'recipient rejected',
      r: score({ mailbox: mailboxResult('invalid', 'high', 'mailbox_not_found', { reply: { code: 550, enhancedCode: '5.1.1', message: 'no' } }) }),
      check: 'smtp' as const,
    },
  ];
  for (const { name, r, check } of cases) {
    assert.equal(r.score, 0, name);
    assert.equal(r.verdict, 'undeliverable', name);
    assert.equal(r.checks[check], 'failed', name);
  }
  const rejected = cases[4]?.r;
  assert.equal(rejected?.reasons.at(-1)?.message, 'Mail server rejected the recipient: 550 5.1.1');
});

test('unknown DNS is not a failure', () => {
  const r = score({ domain: { exists: null, hasMailServer: null, mx: [], mxRecords: [], error: { code: 'DNS_TIMEOUT', message: 't' } } });
  assert.equal(r.score, 10);
  assert.equal(r.verdict, 'unknown');
  assert.equal(r.checks.domain, 'unknown');
  assert.equal(r.checks.mx, 'unknown');
  assert.deepEqual(codes(r).slice(0, 3), ['syntax_valid:10', 'domain_unknown:0', 'mx_unknown:0']);
  assert.match(r.reasons[1]?.message ?? '', /DNS_TIMEOUT/);
});

test('implicit MX and unresolvable mail hosts are warnings', () => {
  const implicit = score({ domain: { implicitMx: true, mx: [], mxRecords: [] } });
  assert.equal(implicit.score, 40);
  assert.equal(implicit.checks.mx, 'warning');
  const unresolved = score({ server: { resolvable: false, host: null, address: null } });
  assert.equal(unresolved.score, 40);
  assert.equal(unresolved.checks.mx, 'warning');
  assert.ok(codes(unresolved).includes('mail_host_unresolved:0'));
});

test('risk signals subtract; the score never goes below 0', () => {
  assert.equal(score({ analysis: { roleBased: true, role: 'info' } }).score, 40);
  assert.equal(score({ analysis: { roleBased: true, role: 'info' } }).verdict, 'unknown');
  assert.equal(score({ analysis: { suggestions: typo('medium') } }).score, 40);
  const highTypo = score({ analysis: { suggestions: typo('high') } });
  assert.equal(highTypo.score, 30);
  assert.equal(highTypo.verdict, 'risky');
  const all = score({ analysis: { disposable: true, roleBased: true, role: 'info', suggestions: typo('high') } });
  assert.equal(all.score, 0);
  assert.equal(all.verdict, 'risky', 'risky, not undeliverable: nothing definite failed');
  const free = score({ analysis: { free: true, freeProvider: 'Gmail' } });
  assert.equal(free.score, 50);
  assert.ok(codes(free).includes('free_provider:0'));
  const disabled = score({ analysis: { disposable: null } });
  assert.equal(disabled.checks.disposable, 'not_checked');
  assert.ok(codes(disabled).includes('disposable_not_checked:0'));
});

test('the score is the sum of the listed reasons', () => {
  const inputs = [
    score({}),
    score({ mailbox: mailboxResult('valid', 'medium', 'accepted'), analysis: { roleBased: true, role: 'sales' } }),
    score({ domain: { implicitMx: true }, analysis: { suggestions: typo('medium') } }),
  ];
  for (const r of inputs) {
    assert.equal(r.score, Math.max(0, Math.min(100, r.reasons.reduce((s, x) => s + x.points, 0))));
  }
});
