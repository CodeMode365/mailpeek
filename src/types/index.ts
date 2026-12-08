import type { Dns } from '../dns/resolver.ts';

/** Verdict for an address or mailbox. */
export type Status = 'valid' | 'invalid' | 'unknown' | 'risky';

/** How far a verdict can be trusted. `none` means there is no evidence either way. */
export type Confidence = 'none' | 'low' | 'medium' | 'high';

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'DNS_TIMEOUT'
  | 'DNS_SERVFAIL'
  | 'DNS_REFUSED'
  | 'DNS_ERROR'
  | 'CONNECTION_REFUSED'
  | 'CONNECTION_TIMEOUT'
  | 'CONNECTION_ERROR'
  | 'ADDRESS_NOT_ALLOWED'
  | 'SMTP_TIMEOUT'
  | 'SMTP_ERROR'
  | 'SMTP_SKIPPED'
  | 'TLS_ERROR'
  | 'HTTP_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'BATCH_TOO_LARGE'
  | 'INTERNAL_ERROR';

/** Structured error attached to a result. Checks never throw. */
export interface CheckError {
  code: ErrorCode;
  message: string;
}

export type SyntaxReason =
  | 'not_a_string'
  | 'empty'
  | 'too_long'
  | 'missing_at'
  | 'local_part_too_long'
  | 'invalid_local_part'
  | 'invalid_domain';

export type SyntaxResult =
  | {
      valid: true;
      /** Trimmed address with the domain lower-cased and converted to ASCII (punycode). */
      normalized: string;
      local: string;
      /** ASCII (punycode) domain. */
      domain: string;
    }
  | { valid: false; normalized: null; local: null; domain: null; reason: SyntaxReason };

export interface MxRecord {
  exchange: string;
  priority: number;
}

export interface MxResult {
  domain: string | null;
  /** `false` = NXDOMAIN, `null` = lookup failed (inconclusive). */
  exists: boolean | null;
  /** MX records sorted by priority, lowest first. */
  records: MxRecord[];
  /** RFC 7505 null MX: the domain states that it accepts no mail. */
  nullMx: boolean;
  error?: CheckError;
}

export type MxProviderKind = 'mailbox' | 'gateway' | 'forwarding' | 'transactional';

/** Company that runs a domain's mail servers, recognized from MX host names. Says nothing about the account type. */
export interface MxProvider {
  name: string;
  /** `gateway` = a filtering service in front of the real mailbox host; such hosts often accept any recipient. */
  kind: MxProviderKind;
}

export interface DomainResult {
  domain: string | null;
  /** `false` = NXDOMAIN, `null` = DNS failed (inconclusive). */
  exists: boolean | null;
  /** MX hosts sorted by priority. */
  mxRecords: string[];
  /** MX records with their priorities, lowest first. */
  mx: MxRecord[];
  /** `null` when DNS failures make the answer inconclusive. */
  hasMailServer: boolean | null;
  nullMx: boolean;
  /** No MX records, so mail goes to the domain's own A/AAAA address (RFC 5321 §5.1). */
  implicitMx: boolean;
  /** Mail provider recognized from the MX hosts. */
  provider: MxProvider | null;
  a: string[];
  aaaa: string[];
  error?: CheckError;
}

export interface ServerResult {
  /** Valid mail host names in the order a sender would try them. */
  hosts: string[];
  /** First host that resolved (and, with TCP checks, accepted a connection). */
  host: string | null;
  address: string | null;
  /** At least one mail host resolves to an IP address. */
  resolvable: boolean | null;
  /** A TCP connection to port 25 succeeded. `null` = not tested. Never proof that a mailbox exists. */
  reachable: boolean | null;
  error?: CheckError;
}

export type MailboxReason =
  | 'accepted'
  | 'catch_all'
  | 'catch_all_unknown'
  | 'mailbox_full'
  | 'mailbox_not_found'
  | 'invalid_syntax'
  | 'domain_not_found'
  | 'no_mail_server'
  | 'greylisted'
  | 'temporary_failure'
  | 'blocked'
  | 'smtp_error'
  | 'connection_failed'
  | 'timeout'
  | 'address_not_allowed'
  | 'dns_error'
  | 'not_checked'
  | 'internal_error';

export interface SmtpReply {
  code: number;
  /** RFC 3463 enhanced status code, e.g. `5.1.1`. */
  enhancedCode: string | null;
  message: string;
}

export interface MailboxResult {
  status: Status;
  confidence: Confidence;
  reason: MailboxReason;
  /** `true` if the server also accepted a random address on the domain. */
  catchAll: boolean | null;
  /** Mail host that answered the SMTP session. */
  host: string | null;
  /** The SMTP reply the verdict is based on. */
  reply: SmtpReply | null;
  error?: CheckError;
}

export interface DomainSuggestion {
  /** Suggested ASCII domain. */
  domain: string;
  /** The address with the suggested domain; `null` when a bare domain was checked. Never applied for you. */
  email: string | null;
  /** Edit distance between the checked and the suggested domain. */
  distance: number;
  /** 0–1, from the edit distance relative to the domain length. */
  similarity: number;
  confidence: Confidence;
}

export interface SuggestionResult {
  domain: string | null;
  suggestions: DomainSuggestion[];
}

export interface RoleResult {
  /** The local part names a function (support@, sales@…) rather than a person. Says nothing about deliverability. */
  roleBased: boolean;
  role: string | null;
}

export interface DisposableResult {
  domain: string | null;
  disposable: boolean;
  /** The listed domain that matched: the domain itself or one of its parents. */
  matched: string | null;
  source: 'dataset' | 'custom' | null;
}

/** Offline signals about the address itself. */
export interface AddressAnalysis {
  /** `null` when the disposable check is disabled. */
  disposable: boolean | null;
  /** The domain belongs to a free mailbox provider (from the domain, not from MX records). */
  free: boolean;
  freeProvider: string | null;
  roleBased: boolean;
  role: string | null;
  suggestions: DomainSuggestion[];
}

export interface GravatarProfile {
  /** SHA-256 of the trimmed, lower-cased address. */
  hash: string;
  profileUrl: string | null;
  avatarUrl: string | null;
  /** Self-reported by the profile owner. */
  displayName: string | null;
  location: string | null;
  jobTitle: string | null;
  company: string | null;
  description: string | null;
}

export interface PublicProfile {
  /** Provider that reported the profile. */
  source: string;
  /** e.g. `github`, `mastodon`, `website`. */
  service: string;
  url: string;
  label?: string;
  name?: string;
  organization?: string;
  /** The provider verified that the owner of the address controls this profile. */
  verified: boolean;
  confidence: Confidence;
}

export interface SourceInfo {
  provider: string;
  status: 'found' | 'not_found' | 'error';
  /** Where the data came from, for attribution. */
  url?: string;
  /** Confidence that the data belongs to the queried address. */
  confidence: Confidence;
  error?: CheckError;
}

export interface IntelligenceResult {
  gravatar: GravatarProfile | null;
  publicProfiles: PublicProfile[];
  sources: SourceInfo[];
}

export interface ProviderContext {
  fetch: typeof fetch;
  timeout: number;
  /** Aborts when `timeout` elapses. */
  signal: AbortSignal;
}

export interface ProviderResult {
  status: 'found' | 'not_found';
  url?: string;
  /** Confidence that the data belongs to the address. Defaults to `low`. */
  confidence?: Confidence;
  gravatar?: GravatarProfile;
  profiles?: PublicProfile[];
}

/** A public data source. Throw a MailPeekError to report a structured failure. */
export interface IntelligenceProvider {
  name: string;
  lookup(email: string, context: ProviderContext): Promise<ProviderResult>;
}

/** Combined verdict. `likely_deliverable` needs SMTP evidence; it is never a guarantee. */
export type Verdict = 'likely_deliverable' | 'risky' | 'undeliverable' | 'unknown';

/** `unknown` = tried but inconclusive; `not_checked` = not run. Neither counts as a failure. */
export type CheckStatus = 'passed' | 'failed' | 'warning' | 'unknown' | 'not_checked';

export interface Checks {
  syntax: CheckStatus;
  domain: CheckStatus;
  mx: CheckStatus;
  disposable: CheckStatus;
  roleBased: CheckStatus;
  typo: CheckStatus;
  smtp: CheckStatus;
}

/** One scoring rule that applied. See the README for the full rule table. */
export interface ScoreReason {
  code: string;
  points: number;
  message: string;
}

/** Compact mailbox summary with a fixed score per status. Prefer `verdict`, `score` and `checks`. */
export interface OverallResult {
  status: Status;
  /** Fixed per status: valid 90, risky 50, invalid 0, unknown null. */
  score: number | null;
  reason: MailboxReason;
}

export interface CheckResult {
  email: string;
  verdict: Verdict;
  /** 0–100 from documented rules; not a probability. `null` when `scoring: false`. */
  score: number | null;
  checks: Checks;
  /** Rules that produced the score. Empty when `scoring: false`. */
  reasons: ScoreReason[];
  syntax: SyntaxResult;
  domain: DomainResult;
  server: ServerResult;
  mailbox: MailboxResult;
  analysis: AddressAnalysis;
  intelligence: IntelligenceResult;
  overall: OverallResult;
}

export interface ProviderInfo {
  domain: string | null;
  /** From the domain itself: a free mailbox provider such as gmail.com. */
  free: boolean;
  freeProvider: string | null;
  /** From the MX hosts: who runs the mail servers. A business domain on Google or Microsoft is not a free account. */
  mxProvider: MxProvider | null;
  mx: MxRecord[];
  mxCount: number;
  implicitMx: boolean;
  nullMx: boolean;
  hasMailServer: boolean | null;
  error?: CheckError;
}

/** Domain-level checks only; no mailbox is contacted. */
export interface DomainVerification {
  domain: string | null;
  valid: boolean;
  /** The domain has a usable mail configuration. `null` = DNS was inconclusive. */
  acceptsMail: boolean | null;
  dns: DomainResult;
  server: ServerResult;
  disposable: boolean | null;
  free: boolean;
  freeProvider: string | null;
  suggestions: DomainSuggestion[];
  error?: CheckError;
}

export interface CacheStats {
  entries: number;
  maxEntries: number;
  /** Answers served from the cache. */
  hits: number;
  /** Queries sent to the resolver. */
  misses: number;
  /** Lookups that joined an identical query already in flight. */
  deduplicated: number;
  evictions: number;
}

export interface CacheOptions {
  /** Most cached DNS answers. Default 1000. */
  maxEntries?: number;
  /** Longest time in ms to keep a positive answer (record TTLs are used when shorter). Default 300000. */
  ttl?: number;
  /** Time in ms to keep NXDOMAIN and NODATA answers. Default 60000. Failures are never cached. */
  negativeTtl?: number;
}

export interface DisposableOptions {
  /** Use the bundled dataset. Default true. */
  bundled?: boolean;
  /** Extra disposable domains. */
  domains?: Iterable<string>;
  /** Domains never reported as disposable. */
  allow?: Iterable<string>;
}

export interface CheckOptions {
  /** Aborting rejects with the signal's reason and closes open SMTP connections. */
  signal?: AbortSignal;
}

export interface BatchOptions extends CheckOptions {
  /** Addresses checked at once. Default: `maxConcurrency`. */
  concurrency?: number;
  /** Called after each address completes. */
  onProgress?: (completed: number, total: number) => void;
}

/** Subset of `node:dns/promises` Resolver that MailPeek uses. */
export interface DnsResolver {
  resolveMx(hostname: string): Promise<MxRecord[]>;
  resolve4(hostname: string, options?: { ttl: boolean }): Promise<string[] | Array<{ address: string; ttl: number }>>;
  resolve6(hostname: string, options?: { ttl: boolean }): Promise<string[] | Array<{ address: string; ttl: number }>>;
}

export interface MailPeekOptions {
  /** Timeout in ms for each TCP connect, SMTP reply, TLS handshake and HTTP request. Default 5000. */
  timeout?: number;
  /** Timeout in ms for each DNS query. Default 3000. */
  dnsTimeout?: number;
  /** DNS servers, e.g. `['1.1.1.1', '[2606:4700:4700::1111]:53']`. Default: the system's. */
  dnsServers?: string[];
  /** DNS cache settings, or `false` to disable caching (identical in-flight queries are still shared). */
  cache?: false | CacheOptions;
  /** Let `check()` and `checkServer()` open a TCP connection to the mail server. Default false. */
  enableTCP?: boolean;
  /** Let `check()` run the SMTP mailbox probe. Default false. */
  enableSMTP?: boolean;
  /** Let `check()` query public intelligence providers. Default false. */
  enableIntelligence?: boolean;
  /** Disposable-domain detection settings, or `false` to disable it. */
  disposable?: false | DisposableOptions;
  /** Extra local parts treated as role-based, e.g. `['dispatch']`. */
  rolePrefixes?: Iterable<string>;
  /** Compute `score` and `reasons`. Default true. */
  scoring?: boolean;
  /** Most addresses `checkMany()` checks at once. Default 5. */
  maxConcurrency?: number;
  /** Largest batch `checkMany()` accepts. Default 10000. */
  maxBatchSize?: number;
  /** Name sent in EHLO/HELO: use a FQDN with matching reverse DNS. Default `os.hostname()` (`localhost` if that is not a valid name). */
  heloName?: string;
  /** Reverse-path for MAIL FROM. Default `''`, the null sender (`MAIL FROM:<>`). */
  mailFrom?: string;
  /** Upgrade SMTP sessions with STARTTLS when offered (certificates are not verified). Default true. */
  starttls?: boolean;
  /** Probe a random address once per domain to detect catch-all servers. Default true. */
  detectCatchAll?: boolean;
  /** Most simultaneous SMTP sessions per mail host. Default 2. */
  maxSmtpConnectionsPerHost?: number;
  /** Allow TCP/SMTP connections to private, loopback and reserved addresses. Default false. */
  allowPrivateNetworks?: boolean;
  /** Extra CIDR ranges or addresses never connected to, e.g. `['203.0.113.0/24']`. */
  blockedNetworks?: string[];
  /** SMTP port. Default 25. Change it only for testing. */
  smtpPort?: number;
  /** Intelligence providers. Default `[gravatar()]`, loaded on first use. */
  providers?: IntelligenceProvider[];
  /** DNS resolver. Default: a `node:dns/promises` Resolver. Cannot be combined with `dnsServers`. */
  resolver?: DnsResolver;
  /** fetch used by providers. Default: global fetch. */
  fetch?: typeof fetch;
}

/** @internal Resolved options. */
export interface Config {
  timeout: number;
  dnsTimeout: number;
  enableTCP: boolean;
  enableSMTP: boolean;
  enableIntelligence: boolean;
  maxConcurrency: number;
  maxBatchSize: number;
  heloName: string;
  mailFrom: string;
  starttls: boolean;
  detectCatchAll: boolean;
  maxSmtpConnectionsPerHost: number;
  smtpPort: number;
  scoring: boolean;
  /** Size of the SMTP catch-all and backoff caches. */
  cacheSize: number;
  disposable: { bundled: boolean; domains: ReadonlySet<string>; allow: ReadonlySet<string> } | null;
  roles: ReadonlySet<string>;
  isAllowed: (address: string) => boolean;
  providers: IntelligenceProvider[] | undefined;
  dns: Dns;
  fetch: typeof fetch;
}
