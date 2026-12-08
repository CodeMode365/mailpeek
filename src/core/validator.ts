import type { SyntaxReason, SyntaxResult } from '../types/index.ts';
import { toAsciiDomain } from '../utils/normalize.ts';

// RFC 5321 dot-atom. No quoted local parts or non-ASCII local parts (RFC 6531).
// Dots are mandatory between groups, so the pattern cannot backtrack badly.
const LOCAL = /^[\w!#$%&'*+/=?^`{|}~-]+(?:\.[\w!#$%&'*+/=?^`{|}~-]+)*$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

function fail(reason: SyntaxReason): SyntaxResult {
  return { valid: false, normalized: null, local: null, domain: null, reason };
}

function isValidDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) && TLD.test(labels[labels.length - 1] as string);
}

/** Checks address syntax. Pure and synchronous: no network access. */
export function validate(input: unknown): SyntaxResult {
  if (typeof input !== 'string') return fail('not_a_string');
  const email = input.trim();
  if (!email) return fail('empty');
  if (email.length > 1024) return fail('too_long');
  const at = email.lastIndexOf('@');
  if (at === -1) return fail('missing_at');
  const local = email.slice(0, at);
  if (local.length > 64) return fail('local_part_too_long');
  if (!LOCAL.test(local)) return fail('invalid_local_part');
  const domain = toAsciiDomain(email.slice(at + 1));
  if (!isValidDomain(domain)) return fail('invalid_domain');
  const normalized = `${local}@${domain}`;
  if (normalized.length > 254) return fail('too_long');
  return { valid: true, normalized, local, domain };
}
