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
  | 'SMTP_TIMEOUT'
  | 'SMTP_ERROR'
  | 'HTTP_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'PROVIDER_ERROR'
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

export interface DomainResult {
  domain: string | null;
  /** `false` = NXDOMAIN, `null` = DNS failed (inconclusive). */
  exists: boolean | null;
  /** MX hosts sorted by priority. */
  mxRecords: string[];
  /** `null` when DNS failures make the answer inconclusive. */
  hasMailServer: boolean | null;
  nullMx: boolean;
  /** No MX records, so mail goes to the domain's own A/AAAA address (RFC 5321 §5.1). */
  implicitMx: boolean;
  a: string[];
  aaaa: string[];
  error?: CheckError;
}

export interface ServerResult {
  /** Mail hosts in the order a sender would try them. */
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

export interface OverallResult {
  status: Status;
  /** Fixed per status: valid 90, risky 50, invalid 0, unknown null. */
  score: number | null;
  reason: MailboxReason;
}

export interface CheckResult {
  email: string;
  syntax: SyntaxResult;
  domain: DomainResult;
  server: ServerResult;
  mailbox: MailboxResult;
  intelligence: IntelligenceResult;
  overall: OverallResult;
}

/** Subset of `node:dns/promises` Resolver that MailPeek uses. */
export interface DnsResolver {
  resolveMx(hostname: string): Promise<MxRecord[]>;
  resolve4(hostname: string): Promise<string[]>;
  resolve6(hostname: string): Promise<string[]>;
}

export interface MailPeekOptions {
  /** Timeout in ms for each TCP connect, SMTP reply and HTTP request. Default 5000. */
  timeout?: number;
  /** Timeout in ms for each DNS query. Default 3000. */
  dnsTimeout?: number;
  /** Let `check()` and `checkServer()` open a TCP connection to the mail server. Default false. */
  enableTCP?: boolean;
  /** Let `check()` run the SMTP mailbox probe. Default false. */
  enableSMTP?: boolean;
  /** Let `check()` query public intelligence providers. Default false. */
  enableIntelligence?: boolean;
  /** Most addresses `checkMany()` checks at once. Default 5. */
  maxConcurrency?: number;
  /** Name sent in EHLO/HELO: use a FQDN with matching reverse DNS. Default `os.hostname()`. */
  heloName?: string;
  /** Reverse-path for MAIL FROM. Default `''`, the null sender (`MAIL FROM:<>`). */
  mailFrom?: string;
  /** SMTP port. Default 25. Change it only for testing. */
  smtpPort?: number;
  /** Intelligence providers. Default `[gravatar()]`, loaded on first use. */
  providers?: IntelligenceProvider[];
  /** DNS resolver. Default: a `node:dns/promises` Resolver using the system's DNS servers. */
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
  heloName: string;
  mailFrom: string;
  smtpPort: number;
  providers: IntelligenceProvider[] | undefined;
  resolver: DnsResolver;
  fetch: typeof fetch;
}
