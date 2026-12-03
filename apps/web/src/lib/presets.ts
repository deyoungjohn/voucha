export interface ShowcasePreset {
  id: "staged" | "sniper" | "organic";
  label: string;
  tagline: string;
  walletAddress: string;
}

export const SHOWCASE_PRESETS: readonly ShowcasePreset[] = [
  {
    id: "staged",
    label: "Staged Whale (+$1.12M)",
    tagline: "Transfer-seeded dev handoff + anomalous swaps + 4.2s window",
    walletAddress: "DEhkPX1111111111111111111111111111111116QKJ",
  },
  {
    id: "sniper",
    label: "3.2s MEV Sniper (+$84.2K)",
    tagline: "100% organic DEX profit, but uncopyable 3.2s hold window",
    walletAddress: "Sn1pEr2222222222222222222222222222222229Mev",
  },
  {
    id: "organic",
    label: "Verified Organic (+$42.8K)",
    tagline: "97.8% organic profit across Meteora DBC & Bags.fm, 48.5s window",
    walletAddress: "0rgTrd3333333333333333333333333333333337Vch",
  },
] as const;
