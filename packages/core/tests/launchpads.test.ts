import { describe, expect, it } from "vitest";
import {
  INDEXED_SOLANA_LAUNCHPADS,
  getLaunchpadMeta,
  isIndexedSolanaLaunchpad,
} from "../src/launchpads.js";

describe("Indexed Solana Launchpad Registry", () => {
  it("contains all 20 live-verified CoinGecko Solana launchpad dex_ids", () => {
    expect(INDEXED_SOLANA_LAUNCHPADS).toHaveLength(20);
    const tier1 = INDEXED_SOLANA_LAUNCHPADS.filter((lp) => lp.tier === "tier1_meme");
    const niche = INDEXED_SOLANA_LAUNCHPADS.filter((lp) => lp.tier === "creator_agent_niche");
    expect(tier1).toHaveLength(10);
    expect(niche).toHaveLength(10);
  });

  it("matches indexed launchpads case-insensitively and excludes unindexed curves", () => {
    expect(isIndexedSolanaLaunchpad("pump-fun")).toBe(true);
    expect(isIndexedSolanaLaunchpad("METEORA-DBC")).toBe(true);
    expect(isIndexedSolanaLaunchpad("letsbonk-fun")).toBe(true);
    expect(isIndexedSolanaLaunchpad("fomopad")).toBe(false);
    expect(isIndexedSolanaLaunchpad(null)).toBe(false);
    expect(getLaunchpadMeta("bags-fm")?.name).toBe("Bags.fm");
  });
});
