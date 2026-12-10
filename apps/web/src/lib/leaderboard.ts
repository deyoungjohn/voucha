import fs from "node:fs/promises";
import path from "node:path";
import type { SolanaIdentity, VouchaAuditResult } from "@voucha/core";
import { deriveVouchaVerdictPda } from "@voucha/solana";
import { REAL_LEADERBOARD_SEED } from "./leaderboard-seed";

export interface LeaderboardEntry {
  walletAddress: string;
  displayName: string;
  attributionSource: SolanaIdentity["attributionSource"];
  verdict: VouchaAuditResult["verdict"];
  copyTradeGate: VouchaAuditResult["copy_trade_gate"];
  headlineRealizedPnlUsd: number;
  organicRealizedPnlUsd: number;
  organicProfitRatio: number;
  collapsePct: number;
  medianCopyWindowSec: number | null;
  launchpads: string[];
  primaryFlag: string | null;
  evidenceMerkleRoot: string;
  verdictPda: string;
  auditedAtIso: string;
}

const KNOWN_SEED_NAMES = new Map<string, string>(
  REAL_LEADERBOARD_SEED.map((e) => [e.walletAddress, e.displayName]),
);

const leaderboardMap = new Map<string, LeaderboardEntry>();
let loaded = false;
let writeQueue: Promise<void> = Promise.resolve();

function getStorePath(): string {
  if (process.env.VOUCHA_LEADERBOARD_FILE?.trim()) {
    return path.resolve(process.env.VOUCHA_LEADERBOARD_FILE.trim());
  }
  return path.resolve(process.cwd(), "data", "leaderboard.json");
}

function normalizeDisplayNameKey(entry: LeaderboardEntry): string | null {
  const name = entry.displayName?.trim();
  if (!name) return null;
  // Ignore shortened raw wallet addresses (e.g., "6kbwsK...8322")
  if (/^[1-9A-HJ-NP-Za-km-z]{4,8}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/.test(name)) {
    return null;
  }
  return name.toLowerCase().replace(/^@/, "");
}

function deduplicateByTraderName(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  const seenNames = new Set<string>();
  const out: LeaderboardEntry[] = [];
  for (const entry of entries) {
    const key = normalizeDisplayNameKey(entry);
    if (key) {
      if (seenNames.has(key)) continue;
      seenNames.add(key);
    }
    out.push(entry);
  }
  return out;
}

function toEntry(
  audit: VouchaAuditResult,
  identity: SolanaIdentity,
): LeaderboardEntry {
  let verdictPda = "";
  try {
    const [pda] = deriveVouchaVerdictPda(audit.wallet_address);
    verdictPda = pda.toBase58();
  } catch {
    verdictPda = "N/A";
  }

  const collapsePct =
    audit.headline_realized_pnl_usd > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((audit.headline_realized_pnl_usd - audit.organic_realized_pnl_usd) /
                audit.headline_realized_pnl_usd) *
                1000,
            ) / 10,
          ),
        )
      : 0;

  const knownName = KNOWN_SEED_NAMES.get(audit.wallet_address);
  const hasIdentity =
    identity.attributionSource === "SNS .sol verified" ||
    identity.attributionSource === "Publicly attributed";
  const displayName = hasIdentity ? identity.displayName : knownName ?? identity.displayName;
  const attributionSource = hasIdentity
    ? identity.attributionSource
    : knownName
      ? "Publicly attributed"
      : identity.attributionSource;

  return {
    walletAddress: audit.wallet_address,
    displayName,
    attributionSource,
    verdict: audit.verdict,
    copyTradeGate: audit.copy_trade_gate,
    headlineRealizedPnlUsd: audit.headline_realized_pnl_usd,
    organicRealizedPnlUsd: audit.organic_realized_pnl_usd,
    organicProfitRatio: audit.organic_profit_ratio,
    collapsePct,
    medianCopyWindowSec: audit.median_copy_window_sec,
    launchpads: audit.launchpads_detected,
    primaryFlag: audit.flags[0]?.code ?? null,
    evidenceMerkleRoot: audit.evidence_merkle_root,
    verdictPda,
    auditedAtIso: audit.audit_timestamp,
  };
}

async function persistToDisk(): Promise<void> {
  const storePath = getStorePath();
  const payload = JSON.stringify(
    {
      updatedAtIso: new Date().toISOString(),
      entries: Array.from(leaderboardMap.values()),
    },
    null,
    2,
  );

  writeQueue = writeQueue
    .then(async () => {
      await fs.mkdir(path.dirname(storePath), { recursive: true });
      const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, payload, "utf8");
      await fs.rename(tmpPath, storePath);
    })
    .catch(() => {
      // Non-fatal in read-only environments
    });

  await writeQueue;
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  loaded = true;

  // 1. Seed with real live-audited Solana mainnet snapshots
  for (const item of REAL_LEADERBOARD_SEED) {
    leaderboardMap.set(item.walletAddress, item);
  }

  // 2. Overlay any persisted entries from disk (preserving newer live audits across restarts)
  const storePath = getStorePath();
  try {
    const raw = await fs.readFile(storePath, "utf8");
    const parsed = JSON.parse(raw) as { entries?: LeaderboardEntry[] };
    if (Array.isArray(parsed.entries)) {
      for (const entry of parsed.entries) {
        if (entry?.walletAddress && typeof entry.headlineRealizedPnlUsd === "number") {
          leaderboardMap.set(entry.walletAddress, entry);
        }
      }
    }
  } catch {
    // First boot before data/leaderboard.json exists — seed snapshot will persist on first write
  }
}

export async function recordLeaderboardAudit(
  audit: VouchaAuditResult,
  identity: SolanaIdentity,
): Promise<void> {
  await ensureLoaded();
  if (audit.verdict === "INSUFFICIENT_ACTIVITY") {
    return;
  }
  leaderboardMap.set(audit.wallet_address, toEntry(audit, identity));
  await persistToDisk();
}

export async function getTwoSidedLeaderboard(options: {
  launchpad?: string;
} = {}): Promise<{
  verified: LeaderboardEntry[];
  debunked: LeaderboardEntry[];
  totalAudited: number;
}> {
  await ensureLoaded();
  const lp = options.launchpad?.trim().toLowerCase();
  const all = Array.from(leaderboardMap.values()).filter((entry) => {
    if (!lp || lp === "all") return true;
    return entry.launchpads.some((d) => d.toLowerCase() === lp);
  });

  const verified = deduplicateByTraderName(
    all
      .filter((e) => e.verdict === "VERIFIED_COPYABLE")
      .sort((a, b) => b.organicRealizedPnlUsd - a.organicRealizedPnlUsd),
  );

  const debunked = deduplicateByTraderName(
    all
      .filter((e) => e.verdict !== "VERIFIED_COPYABLE" && e.verdict !== "INSUFFICIENT_ACTIVITY")
      .sort((a, b) => b.headlineRealizedPnlUsd - a.headlineRealizedPnlUsd),
  );

  return {
    verified,
    debunked,
    totalAudited: verified.length + debunked.length,
  };
}
