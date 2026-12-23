import { domainToASCII } from 'node:url';

// Forbidden domain code points (WHATWG URL): C0 controls, space, # % / : < > ? @ [ \ ] ^ | DEL.
// domainToASCII() follows the URL host parser, which stops at URL delimiters and percent-decodes,
// so 'evil.com/path' and '%67mail.com' would come back as 'evil.com' and 'gmail.com'. Reject them
// up front: a domain is never rewritten into a different one. Same set as the docs demo's url shim.
const FORBIDDEN = /[\u0000-\u0020#%/:<>?@[\\\]^|\u007f]/;

/** Lower-cases a domain and converts IDN labels to punycode. Returns '' when the domain is invalid. */
export function toAsciiDomain(domain: string): string {
  return FORBIDDEN.test(domain) ? '' : domainToASCII(domain);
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
