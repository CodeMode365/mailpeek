// Browser stand-in for `node:url`'s domainToASCII, built on the WHATWG URL host parser that
// Node also follows: lower-cases and converts IDN labels to punycode; '' for invalid input.

// Characters that can never appear in a domain, or that would make the URL parser read
// something other than a host (a path, a port, credentials).
const FORBIDDEN = /[\u0000-\u0020#%/:<>?@[\\\]^|\u007f]/;

export function domainToASCII(domain: string): string {
  if (typeof domain !== 'string' || !domain || FORBIDDEN.test(domain)) return '';
  try {
    return new URL(`http://${domain}/`).hostname;
  } catch {
    return ''; // the URL parser rejects the domain: invalid
  }
}
