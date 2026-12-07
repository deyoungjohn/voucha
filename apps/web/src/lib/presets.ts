export type PresetBadgeTone = "green" | "yellow" | "red";

export interface ShowcasePreset {
  id: string;
  label: string;
  badge: string;
  badgeTone: PresetBadgeTone;
  tagline: string;
  walletAddress: string;
}

/**
 * Curated real Solana mainnet wallets live-audited across organic, mixed, and staged PnL profiles.
 */
export const SHOWCASE_PRESETS: readonly ShowcasePreset[] = [
  {
    id: "naruza",
    label: "Naruza",
    badge: "Safe",
    badgeTone: "green",
    tagline: "Real Solana trader · high organic share, copyable hold time",
    walletAddress: "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk",
  },
  {
    id: "toxic-weast",
    label: "Toxic weast",
    badge: "Safe",
    badgeTone: "green",
    tagline: "Real Solana trader · organic DEX profits, copyable hold time",
    walletAddress: "DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k",
  },
  {
    id: "cupsey",
    label: "Cupsey",
    badge: "Mixed",
    badgeTone: "yellow",
    tagline: "High-volume Solana KOL with mixed provenance",
    walletAddress: "suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK",
  },
  {
    id: "orangie",
    label: "Orangie",
    badge: "Mixed",
    badgeTone: "yellow",
    tagline: "High-volume Solana KOL with mixed provenance",
    walletAddress: "HmBmSYwYEgEZuBUYuDs9xofyqBAkw4ywugB1d7R7sTGh",
  },
  {
    id: "cented",
    label: "Cented",
    badge: "Mixed",
    badgeTone: "yellow",
    tagline: "Solana KOL with partial transfer-seeded supply",
    walletAddress: "XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7",
  },
  {
    id: "cented-fn",
    label: "Cented FN",
    badge: "Staged",
    badgeTone: "red",
    tagline: "High-volume trader with wash-loop & transfer flags",
    walletAddress: "CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o",
  },
  {
    id: "oracle-dev",
    label: "Oracle Dev",
    badge: "Staged",
    badgeTone: "red",
    tagline: "Transfer-seeded developer wallet",
    walletAddress: "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H",
  },
  {
    id: "1m-whale",
    label: "+1M Whale",
    badge: "Staged",
    badgeTone: "red",
    tagline: "Large transfer-seeded whale wallet",
    walletAddress: "ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk",
  },
  {
    id: "the-doc",
    label: "The Doc",
    badge: "Staged",
    badgeTone: "red",
    tagline: "Active trader with wash-loop & transfer flags",
    walletAddress: "DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt",
  },
  {
    id: "big-bags-bobby",
    label: "big bags bobby",
    badge: "Staged",
    badgeTone: "red",
    tagline: "Fast-exit trader with wash-loop flags",
    walletAddress: "8oQoMhfBQnRZjg7TDboxTvBCc85qV5yS5aC5g7qcvRgs",
  },
] as const;
