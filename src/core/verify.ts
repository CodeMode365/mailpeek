import { Resolver } from 'node:dns/promises';
import { hostname } from 'node:os';
import { runBatch } from '../batch/processor.ts';
import { checkDomain } from '../dns/domain.ts';
import { checkServer, lookupMx, mailHosts } from '../dns/mx.ts';
import { Dns } from '../dns/resolver.ts';
import { freeProviderOf } from '../intelligence/providers.ts';
import { roleOf, roleSet } from '../intelligence/roles.ts';
import { suggestDomains } from '../intelligence/suggestions.ts';
import type { SmtpState } from '../smtp/client.ts';
import type {
  AddressAnalysis,
  BatchOptions,
  CacheStats,
  CheckError,
  CheckOptions,
  CheckResult,
  Config,
  DisposableResult,
  DomainResult,
  DomainVerification,
  IntelligenceProvider,
  IntelligenceResult,
  MailboxResult,
  MailPeekOptions,
  MxResult,
  ProviderInfo,
  ServerResult,
  SourceInfo,
  SyntaxResult,
} from '../types/index.ts';
import { toCheckError } from '../utils/errors.ts';
import { addressPolicy } from '../utils/network.ts';
import { domainAndParents, domainSet } from '../utils/normalize.ts';
import { withTimeout } from '../utils/timeout.ts';
import { buildResult, emptyDomain, emptyIntel, emptyServer, mailboxResult, precheck } from './result.ts';
import { domainFrom, validate } from './validate.ts';

/** Loads a lazy chunk once. A failed load is retried on the next call. */
function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let module: Promise<T> | undefined;
  return () =>
    (module ??= load().catch((e: unknown) => {
      module = undefined;
      throw e;
    }));
}
const loadDisposable = lazy(() => import('../intelligence/disposable.ts'));
const loadSmtp = lazy(() => import('../smtp/client.ts'));
const loadGravatar = lazy(() => import('../intelligence/gravatar.ts'));

function resolveConfig(o: MailPeekOptions): Config {
  const num = (value: number | undefined, fallback: number, name: string, min = 1): number => {
    const n = value ?? fallback;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min) {
      throw new TypeError(`mailpeek: "${name}" must be a number >= ${min}`);
    }
    return n;
  };
  const HOST = /^[A-Za-z0-9.-]+$/;
  // Only a name the caller passed is an error; an unusual machine name falls back to localhost.
  if (o.heloName !== undefined && !HOST.test(o.heloName)) throw new TypeError('mailpeek: "heloName" must be a hostname');
  const heloName = o.heloName ?? (HOST.test(hostname()) ? hostname() : 'localhost');
  const mailFrom = o.mailFrom ?? '';
  if (mailFrom && !validate(mailFrom).valid) throw new TypeError('mailpeek: "mailFrom" must be an email address or ""');
  const dnsTimeout = num(o.dnsTimeout, 3000, 'dnsTimeout');

  if (o.resolver && o.dnsServers) throw new TypeError('mailpeek: pass "resolver" or "dnsServers", not both');
  let resolver = o.resolver;
  if (!resolver) {
    const r = new Resolver({ timeout: dnsTimeout, tries: 1 });
    if (o.dnsServers) {
      try {
        r.setServers(o.dnsServers);
      } catch (e) {
        throw new TypeError(`mailpeek: invalid "dnsServers": ${(e as Error).message}`);
      }
    }
    resolver = r;
  }
  const cache = o.cache === false ? null : o.cache ?? {};
  const cacheConfig = cache && {
    maxEntries: Math.floor(num(cache.maxEntries, 1000, 'cache.maxEntries')),
    ttl: num(cache.ttl, 300_000, 'cache.ttl'),
    negativeTtl: num(cache.negativeTtl, 60_000, 'cache.negativeTtl', 0),
  };
  const disposable = o.disposable === false ? null : o.disposable ?? {};

  return {
    timeout: num(o.timeout, 5000, 'timeout'),
    dnsTimeout,
    enableTCP: o.enableTCP === true,
    enableSMTP: o.enableSMTP === true,
    enableIntelligence: o.enableIntelligence === true,
    maxConcurrency: Math.floor(num(o.maxConcurrency, 5, 'maxConcurrency')),
    maxBatchSize: Math.floor(num(o.maxBatchSize, 10_000, 'maxBatchSize')),
    heloName,
    mailFrom,
    starttls: o.starttls !== false,
    detectCatchAll: o.detectCatchAll !== false,
    maxSmtpConnectionsPerHost: Math.floor(num(o.maxSmtpConnectionsPerHost, 2, 'maxSmtpConnectionsPerHost')),
    smtpPort: num(o.smtpPort, 25, 'smtpPort'),
    scoring: o.scoring !== false,
    cacheSize: cacheConfig?.maxEntries ?? 1000,
    disposable: disposable && {
      bundled: disposable.bundled !== false,
      domains: domainSet(disposable.domains),
      allow: domainSet(disposable.allow),
    },
    roles: roleSet(o.rolePrefixes),
    isAllowed: addressPolicy(o.allowPrivateNetworks === true, o.blockedNetworks),
    providers: o.providers,
    dns: new Dns(resolver, dnsTimeout, cacheConfig),
    fetch: o.fetch ?? ((input, init) => globalThis.fetch(input, init)),
  };
}

const invalidInput = (s: SyntaxResult | null): CheckError => ({
  code: 'INVALID_INPUT',
  message: s && !s.valid ? `Invalid email address (${s.reason})` : 'Invalid domain',
});

export class MailPeek {
  readonly #cfg: Config;
  #smtpState: SmtpState | undefined;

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

  /** Domain existence, MX, A and AAAA records, and the MX provider. */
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
  async checkMailbox(email: unknown, options: CheckOptions = {}): Promise<MailboxResult> {
    options.signal?.throwIfAborted();
    const s = validate(email);
    if (!s.valid) return precheck(s, null) as MailboxResult;
    const d = await checkDomain(s.domain, this.#cfg);
    return precheck(s, d) ?? this.#smtp(s.normalized, s.domain, d, options.signal);
  }

  /** Whether the address's domain (or a parent domain) is disposable. Accepts an address or a domain. */
  async checkDisposable(input: unknown): Promise<DisposableResult> {
    const { domain } = domainFrom(input);
    if (!domain) return { domain: null, disposable: false, matched: null, source: null };
    return (await this.#disposable(domain)) ?? { domain, disposable: false, matched: null, source: null };
  }

  /** Free-provider and MX-provider details for a domain (or an address). */
  async getProviderInfo(input: unknown): Promise<ProviderInfo> {
    const { domain } = domainFrom(input);
    const freeProvider = domain ? freeProviderOf(domain) : null;
    const base = { domain, free: freeProvider !== null, freeProvider };
    if (!domain) {
      return { ...base, mxProvider: null, mx: [], mxCount: 0, implicitMx: false, nullMx: false, hasMailServer: null, error: invalidInput(null) };
    }
    const d = await checkDomain(domain, this.#cfg);
    return {
      ...base,
      mxProvider: d.provider,
      mx: d.mx,
      mxCount: d.mx.length,
      implicitMx: d.implicitMx,
      nullMx: d.nullMx,
      hasMailServer: d.hasMailServer,
      ...(d.error && { error: d.error }),
    };
  }

  /** Domain-level verification: DNS, mail hosts, disposable and provider signals. No mailbox is contacted. */
  async verifyDomain(input: unknown): Promise<DomainVerification> {
    const { domain } = domainFrom(input);
    if (!domain) {
      const error = invalidInput(null);
      return {
        domain: null,
        valid: false,
        acceptsMail: null,
        dns: emptyDomain(error),
        server: emptyServer(),
        disposable: null,
        free: false,
        freeProvider: null,
        suggestions: [],
        error,
      };
    }
    const [dns, disposable] = await Promise.all([checkDomain(domain, this.#cfg), this.#disposable(domain)]);
    const server = await checkServer(dns, this.#cfg, this.#cfg.enableTCP);
    const freeProvider = freeProviderOf(domain);
    return {
      domain,
      valid: true,
      acceptsMail: dns.hasMailServer,
      dns,
      server,
      disposable: disposable ? disposable.disposable : null,
      free: freeProvider !== null,
      freeProvider,
      suggestions: suggestDomains(domain, null),
    };
  }

  /** Queries the configured intelligence providers (default: Gravatar). Never throws. */
  async getPublicInfo(email: unknown): Promise<IntelligenceResult> {
    const s = validate(email);
    const out = emptyIntel();
    if (!s.valid) return out;
    const cfg = this.#cfg;
    let providers: IntelligenceProvider[];
    try {
      providers = cfg.providers ?? [(await loadGravatar()).gravatar()];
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

  /** Runs every enabled check. Never throws, except with the signal's reason when aborted. */
  async check(email: unknown, options: CheckOptions = {}): Promise<CheckResult> {
    const { signal } = options;
    signal?.throwIfAborted();
    const cfg = this.#cfg;
    const syntax = validate(email);
    const base = { email: typeof email === 'string' ? email : '', syntax };
    try {
      if (!syntax.valid) return buildResult({ ...base, mailbox: precheck(syntax, null) as MailboxResult, smtpRan: false }, cfg.scoring);
      const intelligence = cfg.enableIntelligence ? this.getPublicInfo(syntax.normalized) : null;
      const [domain, disposable] = await Promise.all([checkDomain(syntax.domain, cfg), this.#disposable(syntax.domain)]);
      signal?.throwIfAborted();
      const analysis = analyze(syntax.local, syntax.domain, disposable, cfg.roles);
      // With SMTP enabled the session itself shows whether the server is reachable.
      const server = await checkServer(domain, cfg, cfg.enableTCP && !cfg.enableSMTP);
      let mailbox = precheck(syntax, domain);
      const smtpRan = !mailbox && cfg.enableSMTP;
      if (smtpRan) {
        mailbox = await this.#smtp(syntax.normalized, syntax.domain, domain, signal);
        if (mailbox.host) server.reachable = true;
        else if (mailbox.reason === 'connection_failed' || mailbox.reason === 'timeout') server.reachable = false;
      }
      return buildResult(
        {
          ...base,
          domain,
          server,
          mailbox: mailbox ?? mailboxResult('unknown', 'none', 'not_checked'),
          analysis,
          intelligence: intelligence ? await intelligence : emptyIntel(),
          smtpRan,
        },
        cfg.scoring,
      );
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      const mailbox = mailboxResult('unknown', 'none', 'internal_error', { error: toCheckError(e, 'INTERNAL_ERROR') });
      return buildResult({ ...base, mailbox, smtpRan: false }, cfg.scoring);
    }
  }

  /**
   * Checks many addresses with one shared DNS cache, so each domain is looked up once.
   * At most `concurrency` addresses run at once; results keep input order; one failing
   * address never affects the others.
   */
  async checkMany(emails: Iterable<unknown>, options: BatchOptions = {}): Promise<CheckResult[]> {
    const concurrency = options.concurrency ?? this.#cfg.maxConcurrency;
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new TypeError('mailpeek: "concurrency" must be an integer >= 1');
    const { signal, onProgress } = options;
    return runBatch(emails, { concurrency, maxBatchSize: this.#cfg.maxBatchSize, onProgress, signal }, (email) =>
      this.check(email, { signal }),
    );
  }

  /** Empties the DNS cache and the SMTP catch-all and backoff caches. */
  clearCache(): void {
    this.#cfg.dns.clear();
    this.#smtpState?.clear();
  }

  getCacheStats(): CacheStats {
    return this.#cfg.dns.stats();
  }

  async #disposable(domain: string): Promise<DisposableResult | null> {
    const opt = this.#cfg.disposable;
    if (!opt) return null;
    const dataset = opt.bundled ? (await loadDisposable()).DISPOSABLE_SET : null;
    for (const candidate of domainAndParents(domain)) {
      if (opt.allow.has(candidate)) break;
      const source = opt.domains.has(candidate) ? 'custom' : dataset?.has(candidate) ? 'dataset' : null;
      if (source) return { domain, disposable: true, matched: candidate, source };
    }
    return { domain, disposable: false, matched: null, source: null };
  }

  async #smtp(email: string, domain: string, d: DomainResult, signal?: AbortSignal): Promise<MailboxResult> {
    try {
      const smtp = await loadSmtp();
      this.#smtpState ??= smtp.createSmtpState(this.#cfg);
      return await smtp.verifyMailbox(email, domain, mailHosts(d), this.#cfg, this.#smtpState, signal);
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      return mailboxResult('unknown', 'none', 'internal_error', { error: toCheckError(e, 'INTERNAL_ERROR') });
    }
  }
}

function analyze(local: string, domain: string, disposable: DisposableResult | null, roles: ReadonlySet<string>): AddressAnalysis {
  const role = roleOf(local, roles);
  const freeProvider = freeProviderOf(domain);
  return {
    disposable: disposable ? disposable.disposable : null,
    free: freeProvider !== null,
    freeProvider,
    roleBased: role.roleBased,
    role: role.role,
    suggestions: suggestDomains(domain, local),
  };
}
