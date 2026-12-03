import { createHash } from "node:crypto";
import { computeEvidenceMerkleRoot, type VouchaAuditResult } from "@voucha/core";

export interface ParsedMemoReceipt {
  version: string;
  walletAddress: string;
  organicProfitRatio: number;
  medianCopyWindowSec: number | null;
  verdict: string;
  auditTimestamp: string;
  evidenceMerkleRoot: string;
  receiptHash: string;
}

export interface AttestationVerificationResult {
  valid: boolean;
  merkleRootMatches: boolean;
  memoMatches: boolean | null;
  expectedMerkleRoot: string;
  providedMerkleRoot: string;
  computedReceiptHash: string;
  parsedMemo: ParsedMemoReceipt | null;
  errors: string[];
}

/**
 * Encodes a compact, deterministic Solana Memo attestation string matching
 * Blueprint Section 5 (`wallet`, `organic_pnl_ratio`, `median_copy_window_sec`,
 * `verdict`, `audit_timestamp`, `evidence_merkle_root`) plus a short SHA-256 receipt hash.
 */
export function encodeVouchaMemoReceipt(audit: VouchaAuditResult): {
  memoText: string;
  receiptHash: string;
} {
  const cw = audit.median_copy_window_sec !== null ? String(audit.median_copy_window_sec) : "null";
  const body = [
    "voucha:v1",
    audit.wallet_address,
    String(audit.organic_profit_ratio),
    cw,
    audit.verdict,
    audit.audit_timestamp,
    audit.evidence_merkle_root,
  ].join("|");

  const receiptHash = createHash("sha256").update(body).digest("hex");
  return {
    memoText: `${body}|${receiptHash.slice(0, 16)}`,
    receiptHash,
  };
}

export function parseVouchaMemoReceipt(memoText: string): ParsedMemoReceipt | null {
  const parts = memoText.trim().split("|");
  if (parts.length !== 8 || parts[0] !== "voucha:v1") {
    return null;
  }
  const [version, walletAddress, orprStr, cwStr, verdict, auditTimestamp, evidenceMerkleRoot, receiptHash] =
    parts;
  const organicProfitRatio = Number(orprStr);
  const medianCopyWindowSec = cwStr === "null" ? null : Number(cwStr);
  if (!Number.isFinite(organicProfitRatio)) {
    return null;
  }
  if (medianCopyWindowSec !== null && !Number.isFinite(medianCopyWindowSec)) {
    return null;
  }
  return {
    version,
    walletAddress,
    organicProfitRatio,
    medianCopyWindowSec,
    verdict,
    auditTimestamp,
    evidenceMerkleRoot,
    receiptHash,
  };
}

/**
 * Recomputes the deterministic SHA-256 Evidence Merkle Root from a `VouchaAuditResult`
 * and optionally verifies it against a Solana Memo attestation receipt string.
 */
export function verifyAuditEvidence(
  audit: VouchaAuditResult,
  memoText?: string,
): AttestationVerificationResult {
  const errors: string[] = [];

  const sortedBreakdowns = [...audit.token_breakdowns].sort((a, b) =>
    a.token_mint.localeCompare(b.token_mint),
  );
  const leaves: unknown[] = [
    ...audit.citations.map((c) => ({ endpoint: c.endpoint, sha256: c.sha256 })),
    ...sortedBreakdowns,
    {
      wallet_address: audit.wallet_address,
      organic_profit_ratio: audit.organic_profit_ratio,
      median_copy_window_sec: audit.median_copy_window_sec,
      verdict: audit.verdict,
    },
  ];

  const expectedMerkleRoot = computeEvidenceMerkleRoot(leaves);
  const merkleRootMatches = expectedMerkleRoot === audit.evidence_merkle_root;
  if (!merkleRootMatches) {
    errors.push(
      `Evidence Merkle root mismatch: expected ${expectedMerkleRoot}, got ${audit.evidence_merkle_root}.`,
    );
  }

  const encoded = encodeVouchaMemoReceipt(audit);
  let memoMatches: boolean | null = null;
  let parsedMemo: ParsedMemoReceipt | null = null;

  if (memoText !== undefined) {
    parsedMemo = parseVouchaMemoReceipt(memoText);
    if (!parsedMemo) {
      memoMatches = false;
      errors.push("Invalid Voucha Memo receipt format.");
    } else {
      const exactMatch = memoText.trim() === encoded.memoText;
      memoMatches = exactMatch;
      if (!exactMatch) {
        errors.push("Solana Memo receipt does not match the audit payload.");
      }
    }
  }

  return {
    valid: merkleRootMatches && (memoMatches === null || memoMatches),
    merkleRootMatches,
    memoMatches,
    expectedMerkleRoot,
    providedMerkleRoot: audit.evidence_merkle_root,
    computedReceiptHash: encoded.receiptHash,
    parsedMemo,
    errors,
  };
}
