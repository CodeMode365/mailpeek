import type { SyntaxReason, SyntaxResult } from '../types/index.ts';
import { toAsciiDomain } from '../utils/normalize.ts';

// RFC 5321 dot-atom. No quoted local parts or non-ASCII local parts (RFC 6531).
// Dots are mandatory between groups, so the pattern cannot backtrack badly.
const LOCAL = /^[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const MAX_INPUT = 1024;

function fail(reason: SyntaxReason): SyntaxResult {
  return { valid: false, normalized: null, local: null, domain: null, reason };
}

/** A lower-case ASCII hostname with at least two labels and an alphabetic TLD. Rejects IP literals and `localhost`. */
export function isValidHostname(host: string): boolean {
  if (!host || host.length > 253) return false;
  const labels = host.split('.');
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) && TLD.test(labels[labels.length - 1] as string);
}

/** Checks address syntax. Pure and synchronous: no network access. */
export function validate(input: unknown): SyntaxResult {
  if (typeof input !== 'string') return fail('not_a_string');
  const email = input.trim();
  if (!email) return fail('empty');
  if (email.length > MAX_INPUT) return fail('too_long');
  const at = email.lastIndexOf('@');
  if (at === -1) return fail('missing_at');
  const local = email.slice(0, at);
  if (local.length > 64) return fail('local_part_too_long');
  if (!LOCAL.test(local)) return fail('invalid_local_part');
  const domain = toAsciiDomain(email.slice(at + 1));
  if (!isValidHostname(domain)) return fail('invalid_domain');
  const normalized = `${local}@${domain}`;
  if (normalized.length > 254) return fail('too_long');
  return { valid: true, normalized, local, domain };
}

/** Domain of an address, or a bare domain, as ASCII. Each part is null when missing or invalid. */
export function domainFrom(input: unknown): { domain: string | null; local: string | null } {
  if (typeof input !== 'string' || input.length > MAX_INPUT) return { domain: null, local: null };
  const s = input.trim();
  const at = s.lastIndexOf('@');
  const domain = toAsciiDomain(s.slice(at + 1));
  const local = s.slice(0, Math.max(at, 0));
  return { domain: isValidHostname(domain) ? domain : null, local: local.length <= 64 && LOCAL.test(local) ? local : null };
}
