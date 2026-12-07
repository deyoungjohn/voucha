export interface ShowcasePreset {
  id: string;
  label: string;
  tagline: string;
  walletAddress: string;
}

/**
 * Curated real Solana mainnet wallets live-audited across organic, mixed, and staged PnL profiles.
 */
export const SHOWCASE_PRESETS: readonly ShowcasePreset[] = [
  {
    id: "naruza",
    label: "Naruza · Safe to Copy (86.8%)",
    tagline: "Real Solana trader · $285.9K organic PnL, 47m median hold",
    walletAddress: "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk",
  },
  {
    id: "toxic-weast",
    label: "Toxic weast · Safe to Copy (80.9%)",
    tagline: "Real Solana trader · $158.9K organic PnL, 62.5s median hold",
    walletAddress: "DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k",
  },
  {
    id: "cupsey",
    label: "Cupsey · Mixed KOL (46.4%)",
    tagline: "High-volume Solana KOL · $2.83M claimed vs $1.42M real organic",
    walletAddress: "suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK",
  },
  {
    id: "orangie",
    label: "Orangie · Mixed KOL (73.2%)",
    tagline: "High-volume Solana KOL · $559K claimed vs $409K real organic",
    walletAddress: "HmBmSYwYEgEZuBUYuDs9xofyqBAkw4ywugB1d7R7sTGh",
  },
  {
    id: "cented",
    label: "Cented · Mixed KOL (41.5%)",
    tagline: "Solana KOL · $1.70M claimed vs $705.8K real organic",
    walletAddress: "XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7",
  },
  {
    id: "cented-fn",
    label: "Cented FN · Wash / Staged (64.9%)",
    tagline: "High-volume trader · $3.29M claimed with wash-loop activity",
    walletAddress: "CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o",
  },
  {
    id: "oracle-dev",
    label: "Oracle Dev · Staged PnL (5.5%)",
    tagline: "Transfer-seeded wallet · $8.9K claimed vs $492 real organic",
    walletAddress: "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H",
  },
  {
    id: "1m-whale",
    label: "+1M Whale · Staged PnL (35.1%)",
    tagline: "Large transfer-seeded wallet · $2.34M claimed vs $819K real",
    walletAddress: "ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk",
  },
  {
    id: "the-doc",
    label: "The Doc · Wash / Staged (64.7%)",
    tagline: "Active trader · $1.25M claimed vs $809K real organic",
    walletAddress: "DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt",
  },
  {
    id: "big-bags-bobby",
    label: "big bags bobby · Fast Trader (16.5s)",
    tagline: "Fast hold window (16.5s) · $1.76M claimed vs $1.32M real",
    walletAddress: "8oQoMhfBQnRZjg7TDboxTvBCc85qV5yS5aC5g7qcvRgs",
  },
] as const;
