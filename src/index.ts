import { domainFrom, validate } from './core/validate.ts';
import { MailPeek } from './core/verify.ts';
import { roleOf, roleSet } from './intelligence/roles.ts';
import { suggestDomains } from './intelligence/suggestions.ts';
import type {
  BatchOptions,
  CheckOptions,
  CheckResult,
  DisposableOptions,
  DisposableResult,
  DomainVerification,
  MailPeekOptions,
  ProviderInfo,
  RoleResult,
  SuggestionResult,
} from './types/index.ts';

export { validate, validate as validateEmail } from './core/validate.ts';
export { MailPeek } from './core/verify.ts';
export { MailPeekError } from './utils/errors.ts';
export type * from './types/index.ts';

// One-off helpers. Each call uses a fresh MailPeek (and DNS cache): for repeated calls,
// create one MailPeek instance and reuse it.

/** Full check of one address with the given options. */
export async function verifyEmail(email: unknown, options: MailPeekOptions & CheckOptions = {}): Promise<CheckResult> {
  return new MailPeek(options).check(email, options);
}

/** Domain-level checks only (DNS, mail hosts, disposable, provider, typos). Accepts a domain or an address. */
export async function verifyDomain(domain: unknown, options: MailPeekOptions = {}): Promise<DomainVerification> {
  return new MailPeek(options).verifyDomain(domain);
}

/** Checks many addresses with a shared DNS cache, bounded concurrency, progress and cancellation. */
export async function verifyBatch(emails: Iterable<unknown>, options: MailPeekOptions & BatchOptions = {}): Promise<CheckResult[]> {
  return new MailPeek(options).checkMany(emails, options);
}

/** Disposable-domain check for an address or a domain. Offline; loads the bundled dataset on first use. */
export async function checkDisposable(email: unknown, options: { disposable?: DisposableOptions } = {}): Promise<DisposableResult> {
  return new MailPeek({ disposable: options.disposable ?? {} }).checkDisposable(email);
}

/** Whether the address looks role-based (support@, sales@…). Says nothing about deliverability. Offline. */
export function checkRoleBased(email: unknown, options: { rolePrefixes?: Iterable<string> } = {}): RoleResult {
  const s = validate(email);
  return s.valid ? roleOf(s.local, roleSet(options.rolePrefixes)) : { roleBased: false, role: null };
}

/** Possible corrections for a mistyped domain, best first. Never rewrites the address. Offline. */
export function suggestDomainCorrection(email: unknown): SuggestionResult {
  const { domain, local } = domainFrom(email);
  return { domain, suggestions: domain ? suggestDomains(domain, local) : [] };
}

/** Free-provider and MX-provider details for a domain or an address. */
export async function getProviderInfo(domain: unknown, options: MailPeekOptions = {}): Promise<ProviderInfo> {
  return new MailPeek(options).getProviderInfo(domain);
}
