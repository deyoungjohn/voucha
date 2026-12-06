import { describe, expect, it } from "vitest";
import { reconcileScreenshotClaim } from "../src/screenshot-claim.js";
import type { VouchaAuditResult } from "../src/types/verdict.js";

function makeAudit(overrides: Partial<VouchaAuditResult> = {}): VouchaAuditResult {
  return {
    agent: "voucha-v1",
    wallet_address: "DEhkPX1111111111111111111111111111111116QKJ",
    network: "solana",
    audit_timestamp: "2026-12-06T12:00:00Z",
    launchpads_detected: ["pump-fun"],
    headline_realized_pnl_usd: 50000,
    organic_realized_pnl_usd: 50000,
    organic_profit_ratio: 1,
    anomalous_volume_ratio: 0,
    median_copy_window_sec: 45,
    required_min_copy_window_sec: 15,
    verdict: "VERIFIED_COPYABLE",
    copy_trade_gate: "ALLOW",
    flags: [],
    token_breakdowns: [
      {
        token_mint: "MintAlpha",
        symbol: "ALPHA",
        name: "Alpha",
        launchpad: "pump-fun",
        headline_realized_pnl_usd: 50000,
        transfer_seeded_pnl_usd: 0,
        anomalous_wash_pnl_usd: 0,
        organic_realized_pnl_usd: 50000,
        bought_token_amount: 1000,
        sold_token_amount: 1000,
        unfunded_token_amount: 0,
        curve_pda_excluded_amount: 0,
        unfunded_sell_pct: 0,
        copy_window_sec: 45,
        developer_address: null,
        dev_handoff_detected: false,
      },
    ],
    oldest_sol_funding: null,
    api_calls_made: 6,
    citations: [],
    evidence_merkle_root: `0x${"aa".repeat(32)}`,
    solana_attestation_sig: null,
    ...overrides,
  };
}

describe("Screenshot-to-Audit Claim Reconciler (Upgrade 1)", () => {
  it("emits CLAIM_VERIFIED when screenshot matches organic PnL within ±10%", () => {
    const res = reconcileScreenshotClaim(
      {
        platform_detected: "Axiom",
        token_symbol: "$ALPHA",
        claimed_pnl_usd: 48500,
        extraction_confidence: 0.96,
      },
      makeAudit(),
    );
    expect(res.claim_verdict).toBe("CLAIM_VERIFIED");
    expect(res.matched_token_symbol).toBe("ALPHA");
  });

  it("emits CLAIM_EXAGGERATED when screenshot overstates organic realized PnL by >25%", () => {
    const res = reconcileScreenshotClaim(
      {
        platform_detected: "Photon",
        token_symbol: "ALPHA",
        claimed_pnl_usd: 120000,
        extraction_confidence: 0.94,
      },
      makeAudit(),
    );
    expect(res.claim_verdict).toBe("CLAIM_EXAGGERATED");
    expect(res.overstatement_pct).toBe(140);
  });

  it("emits TRANSFER_SEEDED_CAP when token profit is transfer-seeded or dev-handed", () => {
    const stagedAudit = makeAudit({
      verdict: "STAGED_PNL_REFUSE",
      copy_trade_gate: "BLOCK",
      organic_realized_pnl_usd: 1000,
      organic_profit_ratio: 0.02,
      token_breakdowns: [
        {
          token_mint: "MintBait",
          symbol: "BAIT",
          name: "Bait",
          launchpad: "pump-fun",
          headline_realized_pnl_usd: 50000,
          transfer_seeded_pnl_usd: 49000,
          anomalous_wash_pnl_usd: 0,
          organic_realized_pnl_usd: 1000,
          bought_token_amount: 20,
          sold_token_amount: 1000,
          unfunded_token_amount: 980,
          curve_pda_excluded_amount: 0,
          unfunded_sell_pct: 98,
          copy_window_sec: 4.2,
          developer_address: "DevWallet",
          dev_handoff_detected: true,
        },
      ],
    });
    const res = reconcileScreenshotClaim(
      {
        platform_detected: "BullX",
        token_symbol: "$BAIT",
        claimed_pnl_usd: 50000,
        extraction_confidence: 0.95,
      },
      stagedAudit,
    );
    expect(res.claim_verdict).toBe("TRANSFER_SEEDED_CAP");
  });

  it("emits FABRICATED_SCREENSHOT when token does not exist in wallet history", () => {
    const res = reconcileScreenshotClaim(
      {
        platform_detected: "Trojan",
        token_symbol: "$FAKECOIN",
        claimed_pnl_usd: 85000,
        extraction_confidence: 0.91,
      },
      makeAudit(),
    );
    expect(res.claim_verdict).toBe("FABRICATED_SCREENSHOT");
    expect(res.matched_token_mint).toBeNull();
  });
});
