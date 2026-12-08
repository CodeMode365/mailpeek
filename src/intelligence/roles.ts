import { ROLE_PREFIXES } from '../datasets/roles.ts';
import type { RoleResult } from '../types/index.ts';

const ROLES: ReadonlySet<string> = new Set(ROLE_PREFIXES);

/** Whether a local part names a function (support, sales…). `+tags` are ignored. */
export function roleOf(local: string, extra?: ReadonlySet<string>): RoleResult {
  const base = local.toLowerCase().split('+', 1)[0] as string;
  const role = ROLES.has(base) || extra?.has(base) ? base : null;
  return { roleBased: role !== null, role };
}

/** Lower-cased set of extra role prefixes from user input. */
export function roleSet(prefixes: Iterable<string> | undefined): Set<string> {
  const out = new Set<string>();
  for (const p of prefixes ?? []) if (typeof p === 'string' && p.trim()) out.add(p.trim().toLowerCase());
  return out;
}
