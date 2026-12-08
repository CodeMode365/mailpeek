import { Resolver } from 'node:dns/promises';
import { hostname } from 'node:os';
import { checkDomain } from './core/domain.ts';
import { checkServer, lookupMx } from './core/mx.ts';
import { validate } from './core/validator.ts';
import type {
  CheckError,
  CheckResult,
  Config,
  DomainResult,
  IntelligenceProvider,
  IntelligenceResult,
  MailboxReason,
  MailboxResult,
  MailPeekOptions,
  MxResult,
  ServerResult,
  SourceInfo,
  Status,
  SyntaxResult,
} from './types/index.ts';
import { toCheckError } from './utils/errors.ts';
import { mailHosts } from './utils/normalize.ts';
import { mapLimit, withTimeout } from './utils/timeout.ts';

export { validate } from './core/validator.ts';
export { MailPeekError } from './utils/errors.ts';
export type * from './types/index.ts';

const SCORE: Record<Status, number | null> = { valid: 90, risky: 50, invalid: 0, unknown: null };

function resolveConfig(o: MailPeekOptions): Config {
  const num = (value: number | undefined, fallback: number, name: string): number => {
    const n = value ?? fallback;
    if (!Number.isFinite(n) || n < 1) throw new TypeError(`mailpeek: "${name}" must be a number >= 1`);
    return n;
  };
  const heloName = o.heloName ?? (hostname() || 'localhost');
  if (!/^[A-Za-z0-9.-]+$/.test(heloName)) throw new TypeError('mailpeek: "heloName" must be a hostname');
  const mailFrom = o.mailFrom ?? '';
  if (mailFrom && !validate(mailFrom).valid) throw new TypeError('mailpeek: "mailFrom" must be an email address or ""');
  const dnsTimeout = num(o.dnsTimeout, 3000, 'dnsTimeout');
  const fetchImpl = o.fetch ?? ((input, init) => globalThis.fetch(input, init));
  return {
    timeout: num(o.timeout, 5000, 'timeout'),
    dnsTimeout,
    enableTCP: o.enableTCP === true,
    enableSMTP: o.enableSMTP === true,
    enableIntelligence: o.enableIntelligence === true,
    maxConcurrency: Math.floor(num(o.maxConcurrency, 5, 'maxConcurrency')),
    heloName,
    mailFrom,
    smtpPort: num(o.smtpPort, 25, 'smtpPort'),
    providers: o.providers,
    resolver: o.resolver ?? new Resolver({ timeout: dnsTimeout, tries: 1 }),
    fetch: fetchImpl,
  };
}

const invalidInput = (s: SyntaxResult): CheckError => ({
  code: 'INVALID_INPUT',
  message: `Invalid email address (${s.valid ? 'valid' : s.reason})`,
});

const emptyDomain = (error?: CheckError): DomainResult => ({
  domain: null,
  exists: null,
  mxRecords: [],
  hasMailServer: null,
  nullMx: false,
  implicitMx: false,
  a: [],
  aaaa: [],
  ...(error && { error }),
});

const emptyServer = (error?: CheckError): ServerResult => ({
  hosts: [],
  host: null,
  address: null,
  resolvable: null,
  reachable: null,
  ...(error && { error }),
});

const emptyIntel = (): IntelligenceResult => ({ gravatar: null, publicProfiles: [], sources: [] });

function verdict(status: Status, confidence: MailboxResult['confidence'], reason: MailboxReason, error?: CheckError): MailboxResult {
  return { status, confidence, reason, catchAll: null, host: null, reply: null, ...(error && { error }) };
}

/** Verdict reached before SMTP (syntax and DNS), or null when SMTP is needed. */
function precheck(s: SyntaxResult, d: DomainResult | null): MailboxResult | null {
  if (!s.valid) return verdict('invalid', 'high', 'invalid_syntax');
  if (!d) return null;
  if (d.exists === false) return verdict('invalid', 'high', 'domain_not_found');
  if (d.hasMailServer === false) return verdict('invalid', 'high', 'no_mail_server');
  if (d.hasMailServer === null) return verdict('unknown', 'none', 'dns_error', d.error);
  return null;
}

export class MailPeek {
  readonly #cfg: Config;

  constructor(options: MailPeekOptions = {}) {
    this.#cfg = resolveConfig(options);
  }

  /** Syntax check only. Synchronous; no network access. */
  validate(email: unknown): SyntaxResult {
    return validate(email);
  }

  /** MX records of the address's domain. */
  async checkMX(email: unknown): Promise<MxResult> {
    const s = validate(email);
    if (!s.valid) return { domain: null, exists: null, records: [], nullMx: false, error: invalidInput(s) };
    return lookupMx(s.domain, this.#cfg);
  }

  /** Domain existence, MX, A and AAAA records. */
  async checkDomain(email: unknown): Promise<DomainResult> {
    const s = validate(email);
    return s.valid ? checkDomain(s.domain, this.#cfg) : emptyDomain(invalidInput(s));
  }

  /** Resolves the mail hosts; connects to port 25 only when `enableTCP` is set. */
  async checkServer(email: unknown): Promise<ServerResult> {
    const s = validate(email);
    if (!s.valid) return emptyServer(invalidInput(s));
    return checkServer(await checkDomain(s.domain, this.#cfg), this.#cfg, this.#cfg.enableTCP);
  }

  /** SMTP mailbox probe (runs whether or not `enableSMTP` is set). Never sends a message. */
  async checkMailbox(email: unknown): Promise<MailboxResult> {
    const s = validate(email);
    if (!s.valid) return precheck(s, null) as MailboxResult;
    const d = await checkDomain(s.domain, this.#cfg);
    return precheck(s, d) ?? this.#smtp(s.normalized, s.domain, d);
  }

  /** Queries the configured intelligence providers (default: Gravatar). Never throws. */
  async getPublicInfo(email: unknown): Promise<IntelligenceResult> {
    const s = validate(email);
    const out = emptyIntel();
    if (!s.valid) return out;
    const cfg = this.#cfg;
    let providers: IntelligenceProvider[];
    try {
      providers = cfg.providers ?? [(await import('./intelligence/gravatar.ts')).gravatar()];
    } catch (e) {
      out.sources.push({ provider: 'gravatar', status: 'error', confidence: 'none', error: toCheckError(e, 'PROVIDER_ERROR') });
      return out;
    }
    const seen = new Set<string>();
    const results = await Promise.all(
      providers.map(async (p): Promise<SourceInfo> => {
        try {
          const context = { fetch: cfg.fetch, timeout: cfg.timeout, signal: AbortSignal.timeout(cfg.timeout) };
          const r = await withTimeout(Promise.resolve().then(() => p.lookup(s.normalized, context)), cfg.timeout, 'TIMEOUT');
          if (r.status !== 'found') return { provider: p.name, status: 'not_found', confidence: 'none', ...(r.url && { url: r.url }) };
          if (r.gravatar && !out.gravatar) out.gravatar = r.gravatar;
          for (const profile of r.profiles ?? []) {
            if (seen.has(profile.url)) continue;
            seen.add(profile.url);
            out.publicProfiles.push(profile);
          }
          return { provider: p.name, status: 'found', confidence: r.confidence ?? 'low', ...(r.url && { url: r.url }) };
        } catch (e) {
          return { provider: p.name, status: 'error', confidence: 'none', error: toCheckError(e, 'PROVIDER_ERROR') };
        }
      }),
    );
    out.sources.push(...results);
    return out;
  }

  /** Runs every enabled check. Never throws. */
  async check(email: unknown): Promise<CheckResult> {
    const cfg = this.#cfg;
    const syntax = validate(email);
    const result = (
      mailbox: MailboxResult,
      domain = emptyDomain(),
      server = emptyServer(),
      intelligence = emptyIntel(),
    ): CheckResult => ({
      email: typeof email === 'string' ? email : '',
      syntax,
      domain,
      server,
      mailbox,
      intelligence,
      overall: { status: mailbox.status, score: SCORE[mailbox.status], reason: mailbox.reason },
    });
    try {
      if (!syntax.valid) return result(precheck(syntax, null) as MailboxResult);
      const intelligence = cfg.enableIntelligence ? this.getPublicInfo(syntax.normalized) : Promise.resolve(emptyIntel());
      const domain = await checkDomain(syntax.domain, cfg);
      // With SMTP enabled the session itself shows whether the server is reachable.
      const server = await checkServer(domain, cfg, cfg.enableTCP && !cfg.enableSMTP);
      let mailbox = precheck(syntax, domain);
      if (!mailbox && cfg.enableSMTP) {
        mailbox = await this.#smtp(syntax.normalized, syntax.domain, domain);
        if (mailbox.host) server.reachable = true;
        else if (mailbox.reason === 'connection_failed' || mailbox.reason === 'timeout') server.reachable = false;
      }
      return result(mailbox ?? verdict('unknown', 'none', 'not_checked'), domain, server, await intelligence);
    } catch (e) {
      return result(verdict('unknown', 'none', 'internal_error', toCheckError(e, 'INTERNAL_ERROR')));
    }
  }

  /** Checks many addresses, at most `maxConcurrency` at a time. Results keep input order. */
  checkMany(emails: Iterable<unknown>): Promise<CheckResult[]> {
    return mapLimit(Array.from(emails), this.#cfg.maxConcurrency, (e) => this.check(e));
  }

  async #smtp(email: string, domain: string, d: DomainResult): Promise<MailboxResult> {
    try {
      const { verifyMailbox } = await import('./core/smtp.ts');
      return await verifyMailbox(email, domain, mailHosts(d), this.#cfg);
    } catch (e) {
      return verdict('unknown', 'none', 'internal_error', toCheckError(e, 'INTERNAL_ERROR'));
    }
  }
}
