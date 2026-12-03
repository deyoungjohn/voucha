/**
 * Lightweight TTL cache abstraction (in-memory default, Redis-ready interface)
 * to keep repeated Blink/wallet lookups fast and within CoinGecko's 500 RPM / 500K budget.
 */

export interface CacheAdapter {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSec?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

export interface MemoryTtlCacheOptions {
  defaultTtlSec?: number;
  maxEntries?: number;
  now?: () => number;
}

export class MemoryTtlCache implements CacheAdapter {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly defaultTtlSec: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  public hits = 0;
  public misses = 0;

  constructor(options: MemoryTtlCacheOptions = {}) {
    this.defaultTtlSec = options.defaultTtlSec ?? 300; // 5 minutes per blueprint
    this.maxEntries = options.maxEntries ?? 1000;
    this.now = options.now ?? (() => Date.now());
  }

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (this.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh recency for simple LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSec?: number): Promise<void> {
    const effectiveTtl = ttlSec ?? this.defaultTtlSec;
    if (effectiveTtl <= 0) {
      this.store.delete(key);
      return;
    }

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      expiresAtMs: this.now() + effectiveTtl * 1000,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }
}
