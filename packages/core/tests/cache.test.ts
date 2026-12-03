import { describe, expect, it } from "vitest";
import { MemoryTtlCache } from "../src/cache.js";

describe("MemoryTtlCache", () => {
  it("stores values, expires entries after TTL, and tracks hit/miss stats", async () => {
    let now = 1_000_000;
    const cache = new MemoryTtlCache({ defaultTtlSec: 300, now: () => now });

    expect(await cache.get("missing")).toBeUndefined();
    expect(cache.misses).toBe(1);

    await cache.set("wallet:1", { ok: true });
    expect(await cache.get("wallet:1")).toEqual({ ok: true });
    expect(cache.hits).toBe(1);

    // Advance past 5-minute TTL
    now += 300_001;
    expect(await cache.get("wallet:1")).toBeUndefined();
    expect(cache.misses).toBe(2);
    expect(cache.size()).toBe(0);
  });

  it("evicts least-recently-used entry when maxEntries is reached", async () => {
    const cache = new MemoryTtlCache({ defaultTtlSec: 60, maxEntries: 2 });
    await cache.set("a", 1);
    await cache.set("b", 2);
    // Touch "a" so "b" becomes LRU
    expect(await cache.get("a")).toBe(1);
    await cache.set("c", 3);

    expect(await cache.get("a")).toBe(1);
    expect(await cache.get("b")).toBeUndefined();
    expect(await cache.get("c")).toBe(3);
  });
});
