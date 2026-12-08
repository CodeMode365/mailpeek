import { domainToASCII } from 'node:url';

/** Lower-cases a domain and converts IDN labels to punycode. Returns '' when the domain is invalid. */
export function toAsciiDomain(domain: string): string {
  return domainToASCII(domain);
}

/** `a.b.example.com` → `['a.b.example.com', 'b.example.com', 'example.com']`. Never yields a bare TLD. */
export function domainAndParents(domain: string): string[] {
  const out = [domain];
  let d = domain;
  while (d.split('.').length > 2) {
    d = d.slice(d.indexOf('.') + 1);
    out.push(d);
  }
  return out;
}

/** Normalized set of domains from user input; invalid entries are dropped. */
export function domainSet(domains: Iterable<string> | undefined): Set<string> {
  const out = new Set<string>();
  for (const d of domains ?? []) {
    const ascii = typeof d === 'string' ? toAsciiDomain(d.trim()) : '';
    if (ascii) out.add(ascii);
  }
  return out;
}
