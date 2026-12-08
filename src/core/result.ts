import type {
  AddressAnalysis,
  CheckError,
  CheckResult,
  Confidence,
  DomainResult,
  IntelligenceResult,
  MailboxReason,
  MailboxResult,
  ServerResult,
  Status,
  SyntaxResult,
} from '../types/index.ts';
import { scoreResult } from './score.ts';

/** `overall.score`: a fixed value per mailbox status. */
const OVERALL_SCORE: Record<Status, number | null> = { valid: 90, risky: 50, invalid: 0, unknown: null };

export const emptyDomain = (error?: CheckError): DomainResult => ({
  domain: null,
  exists: null,
  mxRecords: [],
  mx: [],
  hasMailServer: null,
  nullMx: false,
  implicitMx: false,
  provider: null,
  a: [],
  aaaa: [],
  ...(error && { error }),
});

export const emptyServer = (error?: CheckError): ServerResult => ({
  hosts: [],
  host: null,
  address: null,
  resolvable: null,
  reachable: null,
  ...(error && { error }),
});

export const emptyIntel = (): IntelligenceResult => ({ gravatar: null, publicProfiles: [], sources: [] });

export const emptyAnalysis = (): AddressAnalysis => ({
  disposable: null,
  free: false,
  freeProvider: null,
  roleBased: false,
  role: null,
  suggestions: [],
});

export function mailboxResult(
  status: Status,
  confidence: Confidence,
  reason: MailboxReason,
  extra?: Partial<MailboxResult>,
): MailboxResult {
  return { status, confidence, reason, catchAll: null, host: null, reply: null, ...extra };
}

/** Mailbox verdict reached before SMTP (syntax and DNS), or null when SMTP would be needed. */
export function precheck(s: SyntaxResult, d: DomainResult | null): MailboxResult | null {
  if (!s.valid) return mailboxResult('invalid', 'high', 'invalid_syntax');
  if (!d) return null;
  if (d.exists === false) return mailboxResult('invalid', 'high', 'domain_not_found');
  if (d.hasMailServer === false) return mailboxResult('invalid', 'high', 'no_mail_server');
  if (d.hasMailServer === null) return mailboxResult('unknown', 'none', 'dns_error', d.error && { error: d.error });
  return null;
}

export interface ResultParts {
  email: string;
  syntax: SyntaxResult;
  mailbox: MailboxResult;
  /** True only if an SMTP session was attempted. */
  smtpRan: boolean;
  domain?: DomainResult;
  server?: ServerResult;
  analysis?: AddressAnalysis;
  intelligence?: IntelligenceResult;
}

export function buildResult(p: ResultParts, scoring: boolean): CheckResult {
  const domain = p.domain ?? emptyDomain();
  const server = p.server ?? emptyServer();
  const analysis = p.analysis ?? emptyAnalysis();
  const s = scoreResult({ syntax: p.syntax, domain, server, mailbox: p.mailbox, analysis, smtpRan: p.smtpRan });
  return {
    email: p.email,
    verdict: s.verdict,
    score: scoring ? s.score : null,
    checks: s.checks,
    reasons: scoring ? s.reasons : [],
    syntax: p.syntax,
    domain,
    server,
    mailbox: p.mailbox,
    analysis,
    intelligence: p.intelligence ?? emptyIntel(),
    overall: { status: p.mailbox.status, score: OVERALL_SCORE[p.mailbox.status], reason: p.mailbox.reason },
  };
}
