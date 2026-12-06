import type { VouchaAuditResult } from "./types/verdict.js";

export type DetectedTradingPlatform =
  | "Axiom"
  | "Photon"
  | "BullX"
  | "Trojan"
  | "GMGN"
  | "fomo.family"
  | "Unknown";

export interface ExtractedScreenshotClaim {
  platform_detected: DetectedTradingPlatform;
  token_symbol: string;
  token_mint_if_visible?: string | null;
  claimed_pnl_usd: number;
  claimed_roi_pct?: number | null;
  claimed_bought_usd?: number | null;
  claimed_sold_usd?: number | null;
  wallet_or_handle_if_visible?: string | null;
  extraction_confidence: number;
}

export type ScreenshotClaimVerdict =
  | "CLAIM_VERIFIED"
  | "CLAIM_EXAGGERATED"
  | "TRANSFER_SEEDED_CAP"
  | "FABRICATED_SCREENSHOT";

export interface ScreenshotReconciliationResult {
  claim_verdict: ScreenshotClaimVerdict;
  claimed_pnl_usd: number;
  matched_token_symbol: string | null;
  matched_token_mint: string | null;
  onchain_headline_pnl_usd: number;
  onchain_organic_pnl_usd: number;
  delta_usd: number;
  overstatement_pct: number | null;
  explanation: string;
}

function normalizeSymbol(sym: string): string {
  return sym.replace(/^\$/, "").trim().toUpperCase();
}

function round(val: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

/**
 * Cross-reconciles an extracted PnL screenshot claim against a deterministic
 * `VouchaAuditResult` from CoinGecko's Solana wallet suite.
 *
 * Emits one of four Claim Verdicts per Upgrade 1:
 * - `CLAIM_VERIFIED`: Claimed PnL matches CoinGecko organic realized PnL within ±10%.
 * - `CLAIM_EXAGGERATED`: Wallet traded organically, but screenshot overstates realized PnL by >25%.
 * - `TRANSFER_SEEDED_CAP`: Profit exists onchain, but supply was transfer-seeded, dev-handed, or wash-traded.
 * - `FABRICATED_SCREENSHOT`: No matching token position or trades exist for that wallet.
 */
export function reconcileScreenshotClaim(
  claim: ExtractedScreenshotClaim,
  audit: VouchaAuditResult,
): ScreenshotReconciliationResult {
  const targetMint = claim.token_mint_if_visible?.trim() || null;
  const targetSym = normalizeSymbol(claim.token_symbol);

  // Match specific token breakdown if present; otherwise evaluate portfolio-wide when symbol is empty/ALL
  const matchedToken =
    (targetMint
      ? audit.token_breakdowns.find((t) => t.token_mint === targetMint)
      : undefined) ??
    (targetSym && targetSym !== "ALL" && targetSym !== "PORTFOLIO"
      ? audit.token_breakdowns.find((t) => normalizeSymbol(t.symbol) === targetSym)
      : undefined);

  const isPortfolioClaim = !targetSym || targetSym === "ALL" || targetSym === "PORTFOLIO";

  if (!matchedToken && !isPortfolioClaim) {
    return {
      claim_verdict: "FABRICATED_SCREENSHOT",
      claimed_pnl_usd: round(claim.claimed_pnl_usd),
      matched_token_symbol: null,
      matched_token_mint: null,
      onchain_headline_pnl_usd: 0,
      onchain_organic_pnl_usd: 0,
      delta_usd: round(claim.claimed_pnl_usd),
      overstatement_pct: null,
      explanation: `No realized position for $${targetSym} exists in CoinGecko's Solana history for wallet ${audit.wallet_address.slice(0, 8)}...`,
    };
  }

  if (isPortfolioClaim && audit.token_breakdowns.length === 0 && audit.headline_realized_pnl_usd <= 0) {
    return {
      claim_verdict: "FABRICATED_SCREENSHOT",
      claimed_pnl_usd: round(claim.claimed_pnl_usd),
      matched_token_symbol: null,
      matched_token_mint: null,
      onchain_headline_pnl_usd: 0,
      onchain_organic_pnl_usd: 0,
      delta_usd: round(claim.claimed_pnl_usd),
      overstatement_pct: null,
      explanation: "No matching Solana realized PnL exists for this wallet in CoinGecko history.",
    };
  }

  const headlinePnl = matchedToken
    ? matchedToken.headline_realized_pnl_usd
    : audit.headline_realized_pnl_usd;
  const organicPnl = matchedToken
    ? matchedToken.organic_realized_pnl_usd
    : audit.organic_realized_pnl_usd;
  const transferSeededPnl = matchedToken
    ? matchedToken.transfer_seeded_pnl_usd
    : Math.max(0, audit.headline_realized_pnl_usd - audit.organic_realized_pnl_usd);
  const anomalousWashPnl = matchedToken ? matchedToken.anomalous_wash_pnl_usd : 0;
  const hasDevHandoff = matchedToken
    ? matchedToken.dev_handoff_detected
    : audit.flags.some((f) => f.code === "DEV_HANDOFF");

  const claimed = claim.claimed_pnl_usd;
  const deltaUsd = round(claimed - organicPnl);
  const overstatementPct =
    organicPnl > 0 ? round(((claimed - organicPnl) / organicPnl) * 100, 1) : null;

  // Check if profit is staged (transfer-seeded / dev-handoff / wash loop)
  const stagedShare =
    headlinePnl > 0 ? (transferSeededPnl + anomalousWashPnl) / headlinePnl : 0;
  if (hasDevHandoff || stagedShare >= 0.4 || (!matchedToken && audit.verdict === "STAGED_PNL_REFUSE")) {
    return {
      claim_verdict: "TRANSFER_SEEDED_CAP",
      claimed_pnl_usd: round(claimed),
      matched_token_symbol: matchedToken?.symbol ?? null,
      matched_token_mint: matchedToken?.token_mint ?? null,
      onchain_headline_pnl_usd: round(headlinePnl),
      onchain_organic_pnl_usd: round(organicPnl),
      delta_usd: deltaUsd,
      overstatement_pct: overstatementPct,
      explanation: `Onchain headline PnL ($${headlinePnl.toLocaleString("en-US")}) collapses to $${organicPnl.toLocaleString("en-US")} organic after deducting transfer-seeded supply, dev handoffs, or anomalous wash swaps.`,
    };
  }

  // Check ±10% tolerance for CLAIM_VERIFIED
  const diffRatio =
    organicPnl > 0 ? Math.abs(claimed - organicPnl) / organicPnl : claimed === 0 ? 0 : 1;
  if (diffRatio <= 0.1) {
    return {
      claim_verdict: "CLAIM_VERIFIED",
      claimed_pnl_usd: round(claimed),
      matched_token_symbol: matchedToken?.symbol ?? null,
      matched_token_mint: matchedToken?.token_mint ?? null,
      onchain_headline_pnl_usd: round(headlinePnl),
      onchain_organic_pnl_usd: round(organicPnl),
      delta_usd: deltaUsd,
      overstatement_pct: overstatementPct,
      explanation: `Claimed PnL ($${round(claimed).toLocaleString("en-US")}) matches CoinGecko verified organic realized PnL ($${round(organicPnl).toLocaleString("en-US")}) within ±10%.`,
    };
  }

  // Overstates realized organic PnL by >25% (e.g., peak unrealized PnL screenshot)
  if (organicPnl > 0 && (claimed - organicPnl) / organicPnl > 0.25) {
    return {
      claim_verdict: "CLAIM_EXAGGERATED",
      claimed_pnl_usd: round(claimed),
      matched_token_symbol: matchedToken?.symbol ?? null,
      matched_token_mint: matchedToken?.token_mint ?? null,
      onchain_headline_pnl_usd: round(headlinePnl),
      onchain_organic_pnl_usd: round(organicPnl),
      delta_usd: deltaUsd,
      overstatement_pct: overstatementPct,
      explanation: `Wallet traded organically, but screenshot overstates realized profit by ${overstatementPct}% ($${round(claimed).toLocaleString("en-US")} claimed vs. $${round(organicPnl).toLocaleString("en-US")} realized).`,
    };
  }

  // Between 10% and 25% variance (or understated) -> treat as exaggerated if above, verified if conservative
  return {
    claim_verdict: claimed > organicPnl ? "CLAIM_EXAGGERATED" : "CLAIM_VERIFIED",
    claimed_pnl_usd: round(claimed),
    matched_token_symbol: matchedToken?.symbol ?? null,
    matched_token_mint: matchedToken?.token_mint ?? null,
    onchain_headline_pnl_usd: round(headlinePnl),
    onchain_organic_pnl_usd: round(organicPnl),
    delta_usd: deltaUsd,
    overstatement_pct: overstatementPct,
    explanation:
      claimed > organicPnl
        ? `Claimed PnL ($${round(claimed).toLocaleString("en-US")}) exceeds CoinGecko organic realized PnL ($${round(organicPnl).toLocaleString("en-US")}).`
        : `Claimed PnL ($${round(claimed).toLocaleString("en-US")}) is conservative relative to CoinGecko organic realized PnL ($${round(organicPnl).toLocaleString("en-US")}).`,
  };
}
