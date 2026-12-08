import { FREE_PROVIDERS, MX_PROVIDERS, OTHER_POPULAR_DOMAINS } from '../datasets/providers.ts';
import type { MxProvider } from '../types/index.ts';

const FREE = new Map<string, string>();
for (const [name, domains] of Object.entries(FREE_PROVIDERS)) for (const d of domains) FREE.set(d, name);

/** Popular mail domains, most popular first: the reference list for typo suggestions. */
export const POPULAR_DOMAINS: readonly string[] = [...new Set([...FREE.keys(), ...OTHER_POPULAR_DOMAINS])];

/** Name of the free mailbox provider that owns `domain` (ASCII), or null for any other domain. */
export function freeProviderOf(domain: string): string | null {
  return FREE.get(domain) ?? null;
}

/** Company running the given mail hosts, from their names. Hosting says nothing about the account type. */
export function mxProviderOf(hosts: readonly string[]): MxProvider | null {
  for (const host of hosts) {
    for (const p of MX_PROVIDERS) {
      if (p.suffixes.some((s) => host === s || host.endsWith(`.${s}`))) return { name: p.name, kind: p.kind };
    }
  }
  return null;
}
