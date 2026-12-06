import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type { VouchaAuditResult } from "@voucha/core";
import {
  VOUCHA_VERDICT_ACCOUNT_SIZE,
  auditToVerdictAccountData,
  decodeFlagsBitmask,
  deriveVouchaVerdictPda,
  deserializeVerdictAccount,
  isVouchaCopyable,
  serializeVerdictAccount,
} from "../src/pda-verdict.js";

function makeAudit(wallet: string, verdict: VouchaAuditResult["verdict"]): VouchaAuditResult {
  const verified = verdict === "VERIFIED_COPYABLE";
  return {
    agent: "voucha-v1",
    wallet_address: wallet,
    network: "solana",
    audit_timestamp: "2026-12-06T12:00:00Z",
    launchpads_detected: ["pump-fun"],
    headline_realized_pnl_usd: 100000,
    organic_realized_pnl_usd: verified ? 96000 : 1200,
    organic_profit_ratio: verified ? 0.96 : 0.012,
    anomalous_volume_ratio: 0,
    median_copy_window_sec: verified ? 48 : 3.2,
    required_min_copy_window_sec: 15,
    verdict,
    copy_trade_gate: verified ? "ALLOW" : "BLOCK",
    flags: verified
      ? []
      : [
          {
            code: "DEV_HANDOFF",
            token_mint: "Mint1",
            token_symbol: "BAIT",
            developer_address: "Dev1",
            inbound_amount: 100000,
          },
          {
            code: "UNCOPYABLE_SNIPER",
            median_copy_window_sec: 3.2,
            required_min_sec: 15,
            sample_positions: 2,
          },
        ],
    token_breakdowns: [],
    oldest_sol_funding: null,
    api_calls_made: 6,
    citations: [],
    evidence_merkle_root: `0x${"ab".repeat(32)}`,
    solana_attestation_sig: null,
  };
}

describe("Composable Solana PDA Verdict SDK (Upgrade 3)", () => {
  it("derives deterministic PDA and round-trips 117-byte binary VouchaVerdictAccount", () => {
    const wallet = Keypair.generate().publicKey;
    const authority = Keypair.generate().publicKey;

    const [pda1, bump1] = deriveVouchaVerdictPda(wallet);
    const [pda2, bump2] = deriveVouchaVerdictPda(wallet.toBase58());
    expect(pda1.equals(pda2)).toBe(true);
    expect(bump1).toBe(bump2);

    const audit = makeAudit(wallet.toBase58(), "STAGED_PNL_REFUSE");
    const struct = auditToVerdictAccountData({ audit, authority, ttlSecs: 86400 });
    const raw = serializeVerdictAccount(struct);
    expect(raw.length).toBe(VOUCHA_VERDICT_ACCOUNT_SIZE);

    const decoded = deserializeVerdictAccount(raw);
    expect(decoded.auditedWallet.equals(wallet)).toBe(true);
    expect(decoded.authority.equals(authority)).toBe(true);
    expect(decoded.verdict).toBe(0);
    expect(decoded.orprBps).toBe(120);
    expect(decoded.medianCopyWindowSec).toBe(3);
    expect(decodeFlagsBitmask(decoded.flagsBitmask)).toEqual([
      "DEV_HANDOFF",
      "UNCOPYABLE_SNIPER",
    ]);
  });

  it("enforces fail-closed isVouchaCopyable() with TTL expiry", () => {
    const wallet = Keypair.generate().publicKey;
    const authority = Keypair.generate().publicKey;
    const verified = auditToVerdictAccountData({
      audit: makeAudit(wallet.toBase58(), "VERIFIED_COPYABLE"),
      authority,
      ttlSecs: 3600,
    });
    const auditTs = Number(verified.auditedAt);

    expect(isVouchaCopyable(verified, auditTs + 600)).toBe(true);
    expect(isVouchaCopyable(verified, auditTs + 3601)).toBe(false); // expired!

    const refused = auditToVerdictAccountData({
      audit: makeAudit(wallet.toBase58(), "STAGED_PNL_REFUSE"),
      authority,
    });
    expect(isVouchaCopyable(refused, auditTs + 10)).toBe(false);
    expect(isVouchaCopyable(null, auditTs + 10)).toBe(false);
  });
});
