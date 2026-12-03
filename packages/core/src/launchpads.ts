/**
 * Verified CoinGecko-indexed Solana launchpad DEX IDs.
 * Live-verified against `/networks/solana/dexes` on 2026-12-03 (20/20 active).
 */

export type LaunchpadTier = "tier1_meme" | "creator_agent_niche";

export interface IndexedLaunchpad {
  dexId: string;
  name: string;
  tier: LaunchpadTier;
}

export const INDEXED_SOLANA_LAUNCHPADS: readonly IndexedLaunchpad[] = [
  // Tier-1 Meme Launchpads (10 IDs)
  { dexId: "pump-fun", name: "Pump.fun", tier: "tier1_meme" },
  { dexId: "pumpswap", name: "PumpSwap", tier: "tier1_meme" },
  { dexId: "letsbonk-fun", name: "letsbonk.fun", tier: "tier1_meme" },
  { dexId: "raydium-launchlab", name: "Raydium LaunchLab", tier: "tier1_meme" },
  { dexId: "meteora-dbc", name: "Meteora DBC", tier: "tier1_meme" },
  { dexId: "boop-fun", name: "Boop.fun", tier: "tier1_meme" },
  { dexId: "bags-fm", name: "Bags.fm", tier: "tier1_meme" },
  { dexId: "moonshot", name: "Moonshot", tier: "tier1_meme" },
  { dexId: "moonit", name: "Moonit", tier: "tier1_meme" },
  { dexId: "heaven", name: "Heaven", tier: "tier1_meme" },

  // Creator, Agent & Niche Launchpads (10 IDs)
  { dexId: "daos-fun", name: "Daos.fun", tier: "creator_agent_niche" },
  { dexId: "virtuals-solana", name: "Virtuals Solana", tier: "creator_agent_niche" },
  { dexId: "clanker-solana", name: "Clanker Solana", tier: "creator_agent_niche" },
  { dexId: "stonkfun", name: "StonkFun", tier: "creator_agent_niche" },
  { dexId: "memefun", name: "Meme.fun", tier: "creator_agent_niche" },
  { dexId: "wavebreak", name: "Wavebreak", tier: "creator_agent_niche" },
  { dexId: "token-mill", name: "Token Mill", tier: "creator_agent_niche" },
  { dexId: "printr-v2", name: "Printr V2", tier: "creator_agent_niche" },
  { dexId: "easya-kickstart", name: "EasyA Kickstart", tier: "creator_agent_niche" },
  { dexId: "zora", name: "Zora", tier: "creator_agent_niche" },
] as const;

const LAUNCHPAD_MAP = new Map<string, IndexedLaunchpad>(
  INDEXED_SOLANA_LAUNCHPADS.map((lp) => [lp.dexId.toLowerCase(), lp]),
);

export function isIndexedSolanaLaunchpad(dexId: string | null | undefined): boolean {
  if (!dexId) return false;
  return LAUNCHPAD_MAP.has(dexId.toLowerCase());
}

export function getLaunchpadMeta(dexId: string | null | undefined): IndexedLaunchpad | undefined {
  if (!dexId) return undefined;
  return LAUNCHPAD_MAP.get(dexId.toLowerCase());
}

/**
 * Known Solana bonding-curve & launchpad AMM program IDs.
 * Inbound SPL transfers originating from PDAs/vaults owned by these programs
 * represent pre-graduation curve buys or pool mechanics—not peer transfer-seeded supply.
 */
export const KNOWN_BONDING_CURVE_PROGRAMS: Readonly<Record<string, string>> = {
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "pump-fun",
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: "pumpswap",
  LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj: "raydium-launchlab",
  dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN: "meteora-dbc",
  MoonCVVNZFSYkqNXP6bxHLPL6QQJiMagDL3qcqUQTrG: "moonshot",
  boop8hVGQGqehUK2iVEMEnMrL5RbjywRzHKBmBE7ry4: "boop-fun",
  HEAVENoP2qxoeuF8Dj2oT1GHEnu49U5mJYkdeC8BAX2o: "heaven",
};

export const SOLANA_SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const SPL_TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
