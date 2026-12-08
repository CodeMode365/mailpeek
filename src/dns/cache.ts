/** Small LRU map whose entries expire. Expired entries are dropped when read or evicted. */
export class TtlCache<V> {
  readonly maxEntries: number;
  readonly #map = new Map<string, { value: V; expires: number }>();
  #evictions = 0;

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get size(): number {
    return this.#map.size;
  }

  get evictions(): number {
    return this.#evictions;
  }

  get(key: string): V | undefined {
    const entry = this.#map.get(key);
    if (!entry) return undefined;
    this.#map.delete(key);
    if (entry.expires <= Date.now()) return undefined;
    this.#map.set(key, entry); // most recently used goes last
    return entry.value;
  }

  /** Stores `value` for `ttl` ms. A ttl of 0 or less stores nothing. */
  set(key: string, value: V, ttl: number): void {
    this.#map.delete(key);
    if (!(ttl > 0)) return;
    this.#map.set(key, { value, expires: Date.now() + ttl });
    for (const oldest of this.#map.keys()) {
      if (this.#map.size <= this.maxEntries) break;
      this.#map.delete(oldest);
      this.#evictions++;
    }
  }

  clear(): void {
    this.#map.clear();
    this.#evictions = 0;
  }
}
