import type {
  AddressAnalysis,
  Checks,
  DomainResult,
  MailboxResult,
  ScoreReason,
  ServerResult,
  SyntaxResult,
  Verdict,
} from '../types/index.ts';

export interface ScoreInput {
  syntax: SyntaxResult;
  domain: DomainResult;
  server: ServerResult;
  mailbox: MailboxResult;
  analysis: AddressAnalysis;
  smtpRan: boolean;
}

export interface ScoreOutput {
  score: number;
  verdict: Verdict;
  checks: Checks;
  reasons: ScoreReason[];
}

/**
 * Rule-based score. Every rule is listed in the README; the number is a sum of points, not a
 * probability. Domain health is worth at most 50, mailbox evidence at most 40, and risk signals
 * subtract. Unknown or unchecked results add nothing but never subtract; only definite
 * failures (bad syntax, NXDOMAIN, no mail server, recipient rejected) force a score of 0.
 */
export function scoreResult({ syntax, domain: d, server, mailbox: m, analysis: a, smtpRan }: ScoreInput): ScoreOutput {
  const reasons: ScoreReason[] = [];
  const add = (code: string, points: number, message: string): void => {
    reasons.push({ code, points, message });
  };
  const checks: Checks = {
    syntax: 'not_checked',
    domain: 'not_checked',
    mx: 'not_checked',
    disposable: 'not_checked',
    roleBased: 'not_checked',
    typo: 'not_checked',
    smtp: 'not_checked',
  };
  let failed = false;

  // Syntax
  if (!syntax.valid) {
    checks.syntax = 'failed';
    add('invalid_syntax', 0, `Invalid email syntax (${syntax.reason})`);
    return { score: 0, verdict: 'undeliverable', checks, reasons };
  }
  checks.syntax = 'passed';
  add('syntax_valid', 10, 'Valid email syntax');

  // Domain health
  if (d.exists === true) {
    checks.domain = 'passed';
    add('domain_exists', 10, 'Domain exists in DNS');
  } else if (d.exists === false) {
    checks.domain = 'failed';
    failed = true;
    add('domain_not_found', 0, 'Domain does not exist (NXDOMAIN)');
  } else {
    checks.domain = 'unknown';
    add('domain_unknown', 0, `DNS lookup was inconclusive${d.error ? ` (${d.error.code})` : ''}`);
  }
  if (!failed) {
    if (d.nullMx) {
      checks.mx = 'failed';
      failed = true;
      add('null_mx', 0, 'Domain publishes a null MX record: it accepts no mail');
    } else if (d.hasMailServer === false) {
      checks.mx = 'failed';
      failed = true;
      add('no_mail_server', 0, 'Domain has no MX, A or AAAA records');
    } else if (d.hasMailServer === null) {
      checks.mx = 'unknown';
      add('mx_unknown', 0, 'MX lookup was inconclusive');
    } else {
      if (d.implicitMx) {
        checks.mx = 'warning';
        add('implicit_mx', 10, 'No MX records; mail falls back to the domain address (RFC 5321)');
      } else {
        checks.mx = 'passed';
        add('mx_found', 20, `Domain has ${d.mx.length} MX record${d.mx.length === 1 ? '' : 's'}`);
      }
      if (server.resolvable) {
        add('mail_host_resolves', 10, 'Mail host resolves to an IP address');
      } else if (server.resolvable === false) {
        checks.mx = 'warning';
        add('mail_host_unresolved', 0, 'No mail host resolves to an IP address');
      }
    }
  }

  // Address signals
  if (a.disposable === null) {
    add('disposable_not_checked', 0, 'Disposable-domain check disabled');
  } else if (a.disposable) {
    checks.disposable = 'failed';
    add('disposable', -40, 'Domain is a disposable (temporary) email provider');
  } else {
    checks.disposable = 'passed';
    add('not_disposable', 0, 'Domain is not in the disposable-domain lists');
  }
  checks.roleBased = a.roleBased ? 'warning' : 'passed';
  if (a.roleBased) add('role_based', -10, `Role-based address (${a.role}@)`);
  const typo = a.suggestions[0];
  checks.typo = typo ? 'warning' : 'passed';
  if (typo) add('typo_suspected', typo.confidence === 'high' ? -20 : -10, `Domain may be a typo of ${typo.domain}`);
  if (a.free) add('free_provider', 0, `Free email provider (${a.freeProvider})`);

  // Mailbox evidence
  if (!smtpRan) {
    if (!failed) add('smtp_not_checked', 0, 'SMTP not checked: mailbox existence unknown');
  } else if (m.status === 'invalid') {
    checks.smtp = 'failed';
    failed = true;
    add('smtp_rejected', 0, m.reason === 'no_mail_server' ? 'No mail host resolves' : `Mail server rejected the recipient${code(m)}`);
  } else if (m.reason === 'accepted') {
    checks.smtp = 'passed';
    add('smtp_accepted', 40, 'Mail server accepted the recipient and rejected a random address');
  } else if (m.reason === 'catch_all_unknown') {
    checks.smtp = 'warning';
    add('smtp_accepted_unverified', 20, 'Mail server accepted the recipient; catch-all status unknown');
  } else if (m.reason === 'catch_all') {
    checks.smtp = 'warning';
    add('smtp_catch_all', 10, 'Mail server accepts any address (catch-all)');
  } else if (m.reason === 'mailbox_full') {
    checks.smtp = 'warning';
    add('smtp_mailbox_full', 10, 'Mailbox exists but is full');
  } else {
    checks.smtp = 'unknown';
    add('smtp_inconclusive', 0, `SMTP check was inconclusive (${m.reason}${code(m)})`);
  }

  const total = reasons.reduce((sum, r) => sum + r.points, 0);
  const verdict: Verdict = failed
    ? 'undeliverable'
    : a.disposable || typo || m.status === 'risky'
      ? 'risky'
      : m.status === 'valid'
        ? 'likely_deliverable'
        : 'unknown';
  return { score: failed ? 0 : Math.max(0, Math.min(100, total)), verdict, checks, reasons };
}

const code = (m: MailboxResult): string =>
  m.reply ? `: ${m.reply.code}${m.reply.enhancedCode ? ` ${m.reply.enhancedCode}` : ''}` : '';
