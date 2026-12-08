import type { CacheStats, CheckError, DnsResolver, MxRecord } from '../types/index.ts';
import { DNS_CODES, toCheckError } from '../utils/errors.ts';
import { withTimeout } from '../utils/timeout.ts';
import { TtlCache } from './cache.ts';

/** A DNS answer sorted into: records, NXDOMAIN, NODATA, or a failure that proves nothing. */
export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'nxdomain' | 'nodata' }
  | { ok: false; kind: 'error'; error: CheckError };

export interface DnsCacheConfig {
  maxEntries: number;
  ttl: number;
  negativeTtl: number;
}

type Raw<T> = { value: T; ttl?: number };
type AddressAnswer = string[] | Array<{ address: string; ttl: number }>;

/**
 * DNS client with per-query timeouts, a TTL-aware LRU cache and in-flight deduplication.
 * Positive answers live for the record TTL when the resolver reports one (A/AAAA), capped at
 * `ttl`; MX answers carry no TTL in node:dns, so they use `ttl`. NXDOMAIN and NODATA live for
 * `negativeTtl`. Failures (timeout, SERVFAIL, REFUSED…) are never cached.
 */
export class Dns {
  readonly #resolver: DnsResolver;
  readonly #timeout: number;
  readonly #config: DnsCacheConfig | null;
  readonly #cache: TtlCache<Outcome<unknown>> | null;
  readonly #inflight = new Map<string, Promise<Outcome<unknown>>>();
  #hits = 0;
  #misses = 0;
  #deduplicated = 0;

  constructor(resolver: DnsResolver, timeout: number, cache: DnsCacheConfig | null) {
    this.#resolver = resolver;
    this.#timeout = timeout;
    this.#config = cache;
    this.#cache = cache ? new TtlCache(cache.maxEntries) : null;
  }

  mx(domain: string): Promise<Outcome<MxRecord[]>> {
    return this.#lookup(`mx:${domain}`, async () => ({ value: await this.#resolver.resolveMx(domain) }));
  }

  addresses(host: string, family: 4 | 6): Promise<Outcome<string[]>> {
    return this.#lookup(`a${family}:${host}`, async () => {
      const answer: AddressAnswer =
        family === 4 ? await this.#resolver.resolve4(host, { ttl: true }) : await this.#resolver.resolve6(host, { ttl: true });
      const value: string[] = [];
      let ttl: number | undefined;
      for (const record of answer) {
        if (typeof record === 'string') value.push(record);
        else {
          value.push(record.address);
          ttl = Math.min(ttl ?? Number.POSITIVE_INFINITY, record.ttl);
        }
      }
      return ttl === undefined ? { value } : { value, ttl };
    });
  }

  stats(): CacheStats {
    return {
      entries: this.#cache?.size ?? 0,
      maxEntries: this.#config?.maxEntries ?? 0,
      hits: this.#hits,
      misses: this.#misses,
      deduplicated: this.#deduplicated,
      evictions: this.#cache?.evictions ?? 0,
    };
  }

  clear(): void {
    this.#cache?.clear();
    this.#hits = this.#misses = this.#deduplicated = 0;
  }

  #lookup<T>(rawKey: string, run: () => Promise<Raw<T>>): Promise<Outcome<T>> {
    const key = rawKey.toLowerCase();
    const cached = this.#cache?.get(key);
    if (cached) {
      this.#hits++;
      return Promise.resolve(cached as Outcome<T>);
    }
    const pending = this.#inflight.get(key);
    if (pending) {
      this.#deduplicated++;
      return pending as Promise<Outcome<T>>;
    }
    this.#misses++;
    const promise = this.#query(run).then(({ outcome, ttl }) => {
      this.#inflight.delete(key);
      if (this.#cache && this.#config) this.#cache.set(key, outcome, this.#ttlFor(outcome, ttl));
      return outcome;
    });
    this.#inflight.set(key, promise);
    return promise;
  }

  async #query<T>(run: () => Promise<Raw<T>>): Promise<{ outcome: Outcome<T>; ttl?: number }> {
    try {
      const { value, ttl } = await withTimeout(Promise.resolve().then(run), this.#timeout, 'DNS_TIMEOUT');
      return ttl === undefined ? { outcome: { ok: true, value } } : { outcome: { ok: true, value }, ttl };
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      if (code === 'ENOTFOUND') return { outcome: { ok: false, kind: 'nxdomain' } };
      if (code === 'ENODATA') return { outcome: { ok: false, kind: 'nodata' } };
      return { outcome: { ok: false, kind: 'error', error: toCheckError(e, 'DNS_ERROR', DNS_CODES) } };
    }
  }

  #ttlFor(outcome: Outcome<unknown>, recordTtl: number | undefined): number {
    const config = this.#config as DnsCacheConfig;
    if (outcome.ok) return recordTtl === undefined ? config.ttl : Math.min(recordTtl * 1000, config.ttl);
    return outcome.kind === 'error' ? 0 : config.negativeTtl;
  }
}
