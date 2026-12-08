import type { Confidence, DomainSuggestion } from '../types/index.ts';
import { POPULAR_DOMAINS } from './providers.ts';

// TLDs that do not exist but are common slips. Safe to correct on any domain.
const FAKE_TLDS: Readonly<Record<string, string>> = {
  con: 'com', cmo: 'com', ocm: 'com', cpm: 'com', vom: 'com', xom: 'com', comm: 'com', coom: 'com',
  nte: 'net', ner: 'net', nett: 'net', ogr: 'org', orgg: 'org', rog: 'org',
};
// Real ccTLDs that are frequent slips for .com. Corrected only towards a popular provider.
const NEAR_TLDS: Readonly<Record<string, string>> = { co: 'com', cm: 'com', om: 'com' };

const MAX_DISTANCE = 2;
const MAX_SUGGESTIONS = 3;

interface Candidate {
  domain: string;
  name: string;
  /** Position in the popularity list: breaks ties between equally close candidates. */
  rank: number;
}

// Popular domains grouped by everything after the first label ('com', 'co.uk'…).
const BY_SUFFIX = new Map<string, Candidate[]>();
POPULAR_DOMAINS.forEach((domain, rank) => {
  const dot = domain.indexOf('.');
  const suffix = domain.slice(dot + 1);
  const group = BY_SUFFIX.get(suffix) ?? [];
  group.push({ domain, name: domain.slice(0, dot), rank });
  BY_SUFFIX.set(suffix, group);
});
const POPULAR_SET: ReadonlySet<string> = new Set(POPULAR_DOMAINS);

// Three reusable rows (two back for transpositions); grown when a longer string comes along.
let rows = [new Int32Array(64), new Int32Array(64), new Int32Array(64)] as const;

/** Optimal string alignment distance (Levenshtein plus adjacent swaps). Returns `max + 1` once it exceeds `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  if (rows[0].length <= n) rows = [new Int32Array(n + 1), new Int32Array(n + 1), new Int32Array(n + 1)];
  let [before, prev, row] = rows;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const ai = a.charCodeAt(i - 1);
    const aPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    row[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      let v = Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + (ai === bj ? 0 : 1));
      if (j > 1 && ai === b.charCodeAt(j - 2) && aPrev === bj) v = Math.min(v, (before[j - 2] as number) + 1);
      row[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const spare = before;
    before = prev;
    prev = row;
    row = spare;
  }
  return prev[n] as number;
}

function fixTld(suffix: string, map: Readonly<Record<string, string>>): string | null {
  const dot = suffix.lastIndexOf('.');
  const fixed = map[suffix.slice(dot + 1)];
  return fixed ? suffix.slice(0, dot + 1) + fixed : null;
}

/**
 * Likely corrections for a mistyped ASCII domain, best first; empty when it looks fine.
 * Compares the first label against popular mail domains with the same suffix (or a mistyped
 * TLD). Suggestions are information only: the address is never rewritten.
 */
export function suggestDomains(domain: string, local: string | null): DomainSuggestion[] {
  const dot = domain.indexOf('.');
  if (dot < 1 || POPULAR_SET.has(domain)) return [];
  const name = domain.slice(0, dot);
  const suffix = domain.slice(dot + 1);
  const fake = fixTld(suffix, FAKE_TLDS);
  const near = fixTld(suffix, NEAR_TLDS);

  const found: Array<{ domain: string; distance: number; rank: number }> = [];
  const compare = (group: string | null, tld: number): void => {
    for (const p of (group && BY_SUFFIX.get(group)) || []) {
      if (Math.abs(name.length - p.name.length) > MAX_DISTANCE - tld) continue;
      const d = editDistance(name, p.name, MAX_DISTANCE - tld);
      // Short names need an exact match on everything else, or almost any short domain would match.
      const close = d === 0 ? tld === 1 : d === 1 ? name.length >= 4 : d === 2 && name.length >= 7;
      if (close && d + tld <= MAX_DISTANCE) found.push({ domain: p.domain, distance: d + tld, rank: p.rank });
    }
  };
  compare(suffix, 0);
  if (fake !== suffix) compare(fake, 1);
  if (near !== suffix && near !== fake) compare(near, 1);
  if (!found.length && fake) found.push({ domain: `${name}.${fake}`, distance: 1, rank: 0 });

  return found
    .sort((x, y) => x.distance - y.distance || x.rank - y.rank)
    .slice(0, MAX_SUGGESTIONS)
    .map((s) => {
      const popular = POPULAR_SET.has(s.domain);
      const confidence: Confidence = s.distance === 1 && popular ? 'high' : 'medium';
      return {
        domain: s.domain,
        email: local ? `${local}@${s.domain}` : null,
        distance: s.distance,
        similarity: Math.round((1 - s.distance / Math.max(domain.length, s.domain.length)) * 100) / 100,
        confidence,
      };
    });
}
