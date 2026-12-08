import { domainToASCII } from 'node:url';

/** Lower-cases a domain and converts IDN labels to punycode. Returns '' when the domain is invalid. */
export function toAsciiDomain(domain: string): string {
  return domainToASCII(domain);
}

/** Mail hosts for a domain: its MX hosts, or the domain itself when it has none (implicit MX). */
export function mailHosts(d: { domain: string | null; mxRecords: string[]; implicitMx: boolean }): string[] {
  return d.implicitMx && d.domain ? [d.domain] : d.mxRecords;
}
