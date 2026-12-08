import { PublicKey } from "@solana/web3.js";
import type { VouchaAuditResult, VouchaFlag, VouchaVerdictTier } from "@voucha/core";

/**
 * Default Voucha Verdict PDA Program ID (replaceable via VOUCHA_VERDICT_PROGRAM_ID env var
 * once deployed with `anchor deploy`).
 */
export const DEFAULT_VOUCHA_VERDICT_PROGRAM_ID = new PublicKey(
  "VchVd11111111111111111111111111111111111111",
);

export const VERDICT_SEED_PREFIX = "voucha_verdict";

export const VERDICT_CODE: Readonly<Record<VouchaVerdictTier, number>> = {
  STAGED_PNL_REFUSE: 0,
  MIXED_PROVENANCE: 1,
  ORGANIC_BUT_UNCOPYABLE: 2,
  VERIFIED_COPYABLE: 3,
  INSUFFICIENT_ACTIVITY: 4,
};

export const CODE_TO_VERDICT: Readonly<Record<number, VouchaVerdictTier>> = {
  0: "STAGED_PNL_REFUSE",
  1: "MIXED_PROVENANCE",
  2: "ORGANIC_BUT_UNCOPYABLE",
  3: "VERIFIED_COPYABLE",
  4: "INSUFFICIENT_ACTIVITY",
};

export const VOUCHA_FLAG_BITS = {
  TRANSFER_SEEDED: 1 << 0,
  DEV_HANDOFF: 1 << 1,
  WASH_OR_ANOMALOUS: 1 << 2,
  UNCOPYABLE_SNIPER: 1 << 3,
  SOL_FUNDING_CLUSTER: 1 << 4,
  HISTORICAL_OUTSIDE_WINDOW: 1 << 5,
  TRUNCATED_HISTORY: 1 << 6,
} as const;

export interface VouchaVerdictAccountData {
  auditedWallet: PublicKey; // 32 bytes
  authority: PublicKey; // 32 bytes
  verdict: number; // u8: 0=REFUSE, 1=MIXED, 2=UNCOPYABLE, 3=VERIFIED_COPYABLE
  orprBps: number; // u16: 0..10000
  medianCopyWindowSec: number; // u32
  flagsBitmask: number; // u16
  evidenceHash: Uint8Array; // 32 bytes
  auditedAt: bigint; // i64 unix seconds
  ttlSecs: number; // u32 (default 86400s)
}

export const VOUCHA_VERDICT_ACCOUNT_SIZE = 32 + 32 + 1 + 2 + 4 + 2 + 32 + 8 + 4; // 117 bytes

export function encodeFlagsBitmask(flags: VouchaFlag[]): number {
  let mask = 0;
  for (const flag of flags) {
    switch (flag.code) {
      case "TRANSFER_SEEDED_SUPPLY":
        mask |= VOUCHA_FLAG_BITS.TRANSFER_SEEDED;
        break;
      case "DEV_HANDOFF":
        mask |= VOUCHA_FLAG_BITS.DEV_HANDOFF;
        break;
      case "ANOMALOUS_TRADES_DETECTED":
      case "WASH_LOOP_DETECTED":
        mask |= VOUCHA_FLAG_BITS.WASH_OR_ANOMALOUS;
        break;
      case "UNCOPYABLE_SNIPER":
        mask |= VOUCHA_FLAG_BITS.UNCOPYABLE_SNIPER;
        break;
      case "HISTORICAL_PNL_OUTSIDE_WINDOW":
        mask |= VOUCHA_FLAG_BITS.HISTORICAL_OUTSIDE_WINDOW;
        break;
      case "TRUNCATED_HISTORY":
        mask |= VOUCHA_FLAG_BITS.TRUNCATED_HISTORY;
        break;
    }
  }
  return mask;
}

export function decodeFlagsBitmask(mask: number): string[] {
  const active: string[] = [];
  if (mask & VOUCHA_FLAG_BITS.TRANSFER_SEEDED) active.push("TRANSFER_SEEDED_SUPPLY");
  if (mask & VOUCHA_FLAG_BITS.DEV_HANDOFF) active.push("DEV_HANDOFF");
  if (mask & VOUCHA_FLAG_BITS.WASH_OR_ANOMALOUS) active.push("WASH_OR_ANOMALOUS");
  if (mask & VOUCHA_FLAG_BITS.UNCOPYABLE_SNIPER) active.push("UNCOPYABLE_SNIPER");
  if (mask & VOUCHA_FLAG_BITS.SOL_FUNDING_CLUSTER) active.push("SOL_FUNDING_CLUSTER");
  if (mask & VOUCHA_FLAG_BITS.HISTORICAL_OUTSIDE_WINDOW) active.push("HISTORICAL_PNL_OUTSIDE_WINDOW");
  if (mask & VOUCHA_FLAG_BITS.TRUNCATED_HISTORY) active.push("TRUNCATED_HISTORY");
  return active;
}

/**
 * Derives the deterministic Solana PDA for a wallet's composable Voucha verdict:
 * seeds = `["voucha_verdict", audited_wallet_pubkey]`
 */
export function deriveVouchaVerdictPda(
  auditedWallet: PublicKey | string,
  programId: PublicKey = DEFAULT_VOUCHA_VERDICT_PROGRAM_ID,
): [PublicKey, number] {
  const walletPubkey =
    typeof auditedWallet === "string" ? new PublicKey(auditedWallet) : auditedWallet;
  return PublicKey.findProgramAddressSync(
    [Buffer.from(VERDICT_SEED_PREFIX, "utf8"), walletPubkey.toBuffer()],
    programId,
  );
}

/**
 * Converts a `VouchaAuditResult` into a compact `VouchaVerdictAccountData` struct.
 */
export function auditToVerdictAccountData(params: {
  audit: VouchaAuditResult;
  authority: PublicKey;
  ttlSecs?: number;
}): VouchaVerdictAccountData {
  const { audit, authority } = params;
  const cleanHex = audit.evidence_merkle_root.replace(/^0x/i, "").padStart(64, "0").slice(0, 64);
  const evidenceHash = Uint8Array.from(Buffer.from(cleanHex, "hex"));
  const auditedAtSec = BigInt(Math.floor(Date.parse(audit.audit_timestamp) / 1000) || 0);

  return {
    auditedWallet: new PublicKey(audit.wallet_address),
    authority,
    verdict: VERDICT_CODE[audit.verdict],
    orprBps: Math.min(10000, Math.max(0, Math.round(audit.organic_profit_ratio * 10000))),
    medianCopyWindowSec:
      audit.median_copy_window_sec !== null
        ? Math.max(0, Math.round(audit.median_copy_window_sec))
        : 0,
    flagsBitmask: encodeFlagsBitmask(audit.flags),
    evidenceHash,
    auditedAt: auditedAtSec,
    ttlSecs: params.ttlSecs ?? 86_400,
  };
}

/**
 * Serializes `VouchaVerdictAccountData` into an exact 117-byte little-endian Borsh layout.
 */
export function serializeVerdictAccount(data: VouchaVerdictAccountData): Buffer {
  const buf = Buffer.alloc(VOUCHA_VERDICT_ACCOUNT_SIZE);
  let offset = 0;

  data.auditedWallet.toBuffer().copy(buf, offset);
  offset += 32;

  data.authority.toBuffer().copy(buf, offset);
  offset += 32;

  buf.writeUInt8(data.verdict, offset);
  offset += 1;

  buf.writeUInt16LE(data.orprBps, offset);
  offset += 2;

  buf.writeUInt32LE(data.medianCopyWindowSec, offset);
  offset += 4;

  buf.writeUInt16LE(data.flagsBitmask, offset);
  offset += 2;

  Buffer.from(data.evidenceHash).copy(buf, offset, 0, 32);
  offset += 32;

  buf.writeBigInt64LE(data.auditedAt, offset);
  offset += 8;

  buf.writeUInt32LE(data.ttlSecs, offset);
  return buf;
}

export function deserializeVerdictAccount(buffer: Buffer): VouchaVerdictAccountData {
  if (buffer.length < VOUCHA_VERDICT_ACCOUNT_SIZE) {
    throw new Error(
      `Invalid VouchaVerdictAccount buffer: expected >= ${VOUCHA_VERDICT_ACCOUNT_SIZE} bytes, got ${buffer.length}.`,
    );
  }
  let offset = 0;
  const auditedWallet = new PublicKey(buffer.subarray(offset, offset + 32));
  offset += 32;

  const authority = new PublicKey(buffer.subarray(offset, offset + 32));
  offset += 32;

  const verdict = buffer.readUInt8(offset);
  offset += 1;

  const orprBps = buffer.readUInt16LE(offset);
  offset += 2;

  const medianCopyWindowSec = buffer.readUInt32LE(offset);
  offset += 4;

  const flagsBitmask = buffer.readUInt16LE(offset);
  offset += 2;

  const evidenceHash = Uint8Array.from(buffer.subarray(offset, offset + 32));
  offset += 32;

  const auditedAt = buffer.readBigInt64LE(offset);
  offset += 8;

  const ttlSecs = buffer.readUInt32LE(offset);

  return {
    auditedWallet,
    authority,
    verdict,
    orprBps,
    medianCopyWindowSec,
    flagsBitmask,
    evidenceHash,
    auditedAt,
    ttlSecs,
  };
}

/**
 * Fail-closed composable onchain gate check (mirrors Anchor `require!` logic):
 * returns `true` ONLY when `verdict === 3 (VERIFIED_COPYABLE)` AND `now - auditedAt <= ttlSecs`.
 */
export function isVouchaCopyable(
  account: VouchaVerdictAccountData | null | undefined,
  nowUnixSec: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!account) return false;
  if (account.verdict !== VERDICT_CODE.VERIFIED_COPYABLE) return false;
  const ageSec = BigInt(nowUnixSec) - account.auditedAt;
  return ageSec >= 0n && ageSec <= BigInt(account.ttlSecs);
}
