// Loaded on demand: importing this module parses the bundled disposable-domain dataset.
import { DISPOSABLE_DOMAINS, DISPOSABLE_SOURCE } from '../datasets/disposable.ts';
import { domainAndParents, toAsciiDomain } from '../utils/normalize.ts';

export { DISPOSABLE_SOURCE };

/** The bundled disposable-domain dataset. */
export const DISPOSABLE_SET: ReadonlySet<string> = new Set(DISPOSABLE_DOMAINS.split('\n'));

/** True if the domain, or one of its parent domains, is in the bundled dataset. Synchronous, no network. */
export function isDisposableDomain(domain: string): boolean {
  const ascii = typeof domain === 'string' ? toAsciiDomain(domain.trim()) : '';
  return ascii !== '' && domainAndParents(ascii).some((d) => DISPOSABLE_SET.has(d));
}
