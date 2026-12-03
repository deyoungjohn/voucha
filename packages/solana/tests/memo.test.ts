import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type { VouchaAuditResult } from "@voucha/core";
import {
  SOLANA_MEMO_PROGRAM_ID,
  buildUnsignedMemoTransaction,
  encodeSolanaMemoReceipt,
  extractMemoFromSerializedTransaction,
  parseSolanaMemoReceipt,
} from "../src/memo.js";

const MOCK_BLOCKHASH = "11111111111111111111111111111111";

function makeAudit(overrides: Partial<VouchaAuditResult> = {}): VouchaAuditResult {
  return {
    agent: "voucha-v1",
    wallet_address: "DEhkPX1111111111111111111111111111111116QKJ",
    network: "solana",
    audit_timestamp: "2026-12-03T12:00:00Z",
    launchpads_detected: ["pump-fun", "meteora-dbc"],
    headline_realized_pnl_usd: 1120450,
    organic_realized_pnl_usd: 4320.15,
    organic_profit_ratio: 0.0039,
    anomalous_volume_ratio: 0.35,
    median_copy_window_sec: 4.2,
    required_min_copy_window_sec: 15,
    verdict: "STAGED_PNL_REFUSE",
    copy_trade_gate: "BLOCK",
    flags: [],
    token_breakdowns: [],
    oldest_sol_funding: null,
    api_calls_made: 7,
    citations: [],
    evidence_merkle_root: `0x${"9f".repeat(32)}`,
    solana_attestation_sig: null,
    ...overrides,
  };
}

describe("Solana Memo Attestations", () => {
  it("encodes and parses deterministic voucha:v1 memo receipts", () => {
    const audit = makeAudit();
    const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);
    expect(receiptHash).toMatch(/^[a-f0-9]{64}$/);
    expect(memoText.startsWith("voucha:v1|")).toBe(true);

    const parsed = parseSolanaMemoReceipt(memoText);
    expect(parsed).not.toBeNull();
    expect(parsed?.walletAddress).toBe(audit.wallet_address);
    expect(parsed?.organicProfitRatio).toBe(0.0039);
    expect(parsed?.medianCopyWindowSec).toBe(4.2);
    expect(parsed?.verdict).toBe("STAGED_PNL_REFUSE");
    expect(parsed?.evidenceMerkleRoot).toBe(audit.evidence_merkle_root);
  });

  it("builds a valid unsigned Solana Memo transaction that round-trips via base64", () => {
    const ephemeralPayer = Keypair.generate();
    const audit = makeAudit();
    const { transaction, serializedBase64, memoText } = buildUnsignedMemoTransaction({
      audit,
      feePayer: ephemeralPayer.publicKey,
      recentBlockhash: MOCK_BLOCKHASH,
    });

    expect(transaction.instructions).toHaveLength(1);
    expect(transaction.instructions[0].programId.equals(SOLANA_MEMO_PROGRAM_ID)).toBe(true);
    expect(serializedBase64.length).toBeGreaterThan(50);

    const extracted = extractMemoFromSerializedTransaction(serializedBase64);
    expect(extracted).toBe(memoText);
  });
});
