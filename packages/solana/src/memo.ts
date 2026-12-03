import { createHash } from "node:crypto";
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import type { VouchaAuditResult } from "@voucha/core";

export const SOLANA_MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
);

export interface EncodedMemoReceipt {
  memoText: string;
  receiptHash: string;
}

export interface ParsedSolanaMemoReceipt {
  version: string;
  walletAddress: string;
  organicProfitRatio: number;
  medianCopyWindowSec: number | null;
  verdict: string;
  auditTimestamp: string;
  evidenceMerkleRoot: string;
  receiptHashPrefix: string;
}

/**
 * Encodes a compact, deterministic Solana Memo attestation payload matching
 * Blueprint Section 5 & Phase 3 `@voucha/mcp` verifier:
 * `voucha:v1|<wallet>|<orpr>|<cw>|<verdict>|<audit_timestamp>|<evidence_merkle_root>|<hash16>`
 */
export function encodeSolanaMemoReceipt(audit: VouchaAuditResult): EncodedMemoReceipt {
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

export function parseSolanaMemoReceipt(memoText: string): ParsedSolanaMemoReceipt | null {
  const parts = memoText.trim().split("|");
  if (parts.length !== 8 || parts[0] !== "voucha:v1") {
    return null;
  }
  const [
    version,
    walletAddress,
    orprStr,
    cwStr,
    verdict,
    auditTimestamp,
    evidenceMerkleRoot,
    receiptHashPrefix,
  ] = parts;

  const organicProfitRatio = Number(orprStr);
  const medianCopyWindowSec = cwStr === "null" ? null : Number(cwStr);
  if (!Number.isFinite(organicProfitRatio)) return null;
  if (medianCopyWindowSec !== null && !Number.isFinite(medianCopyWindowSec)) return null;

  return {
    version,
    walletAddress,
    organicProfitRatio,
    medianCopyWindowSec,
    verdict,
    auditTimestamp,
    evidenceMerkleRoot,
    receiptHashPrefix,
  };
}

/**
 * Builds a Solana Memo Program instruction embedding the deterministic Voucha verdict receipt.
 */
export function buildMemoAttestationInstruction(
  audit: VouchaAuditResult,
  signer: PublicKey,
): {
  instruction: TransactionInstruction;
  memoText: string;
  receiptHash: string;
} {
  const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);
  const instruction = new TransactionInstruction({
    programId: SOLANA_MEMO_PROGRAM_ID,
    keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
    data: Buffer.from(memoText, "utf8"),
  });
  return { instruction, memoText, receiptHash };
}

/**
 * Builds an unsigned, base64-serialized Solana Memo attestation transaction
 * suitable for browser wallet adapters or Solana Actions/Blinks POST responses.
 */
export function buildUnsignedMemoTransaction(params: {
  audit: VouchaAuditResult;
  feePayer: PublicKey | string;
  recentBlockhash: string;
}): {
  transaction: Transaction;
  serializedBase64: string;
  memoText: string;
  receiptHash: string;
} {
  const payerPubkey =
    typeof params.feePayer === "string" ? new PublicKey(params.feePayer) : params.feePayer;
  const { instruction, memoText, receiptHash } = buildMemoAttestationInstruction(
    params.audit,
    payerPubkey,
  );

  const transaction = new Transaction({
    feePayer: payerPubkey,
    recentBlockhash: params.recentBlockhash,
  }).add(instruction);

  const serializedBase64 = transaction
    .serialize({ requireAllSignatures: false, verifySignatures: false })
    .toString("base64");

  return { transaction, serializedBase64, memoText, receiptHash };
}

/**
 * Signs and broadcasts a Voucha Memo attestation transaction to Solana (devnet/mainnet-beta).
 */
export async function anchorAuditOnSolana(params: {
  audit: VouchaAuditResult;
  connection: Connection;
  payer: Keypair;
}): Promise<{
  signature: string;
  memoText: string;
  receiptHash: string;
}> {
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  const { transaction, memoText, receiptHash } = buildUnsignedMemoTransaction({
    audit: params.audit,
    feePayer: params.payer.publicKey,
    recentBlockhash: blockhash,
  });

  const signature = await sendAndConfirmTransaction(params.connection, transaction, [params.payer], {
    commitment: "confirmed",
  });

  return { signature, memoText, receiptHash };
}

/**
 * Extracts a Voucha Memo string from a raw base64 Solana transaction (for verification & testing).
 */
export function extractMemoFromSerializedTransaction(serializedBase64: string): string | null {
  const tx = Transaction.from(Buffer.from(serializedBase64, "base64"));
  const memoIx = tx.instructions.find((ix) => ix.programId.equals(SOLANA_MEMO_PROGRAM_ID));
  if (!memoIx) return null;
  return memoIx.data.toString("utf8");
}

/**
 * Verifies an onchain Solana Memo transaction signature against an expected `VouchaAuditResult`.
 */
export async function verifyOnchainMemoAttestation(params: {
  connection: Connection;
  signature: string;
  expectedAudit: VouchaAuditResult;
}): Promise<{
  verified: boolean;
  onchainMemo: string | null;
  expectedMemo: string;
  error?: string;
}> {
  const { memoText: expectedMemo } = encodeSolanaMemoReceipt(params.expectedAudit);
  const parsedTx = await params.connection.getParsedTransaction(params.signature, {
    maxSupportedTransactionVersion: 0,
    commitment: "confirmed",
  });

  if (!parsedTx) {
    return {
      verified: false,
      onchainMemo: null,
      expectedMemo,
      error: `Transaction ${params.signature} not found onchain.`,
    };
  }

  for (const ix of parsedTx.transaction.message.instructions) {
    if ("parsed" in ix && ix.program === "spl-memo" && typeof ix.parsed === "string") {
      const onchainMemo = ix.parsed;
      return {
        verified: onchainMemo.trim() === expectedMemo,
        onchainMemo,
        expectedMemo,
        error:
          onchainMemo.trim() === expectedMemo
            ? undefined
            : "Onchain Memo text does not match expected audit receipt.",
      };
    }
  }

  return {
    verified: false,
    onchainMemo: null,
    expectedMemo,
    error: "No SPL Memo instruction found in transaction.",
  };
}
