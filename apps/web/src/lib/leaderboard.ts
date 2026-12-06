import {
  resolveSolanaIdentity,
  type SolanaIdentity,
  type VouchaAuditResult,
} from "@voucha/core";
import { deriveVouchaVerdictPda } from "@voucha/solana";
import { SHOWCASE_PRESETS } from "./presets";
import { resolveWalletAudit } from "./showcase";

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

const leaderboardMap = new Map<string, LeaderboardEntry>();
let seeded = false;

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

  return {
    walletAddress: audit.wallet_address,
    displayName: identity.displayName,
    attributionSource: identity.attributionSource,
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

async function ensureSeeded(): Promise<void> {
  if (seeded) return;
  seeded = true;

  for (const preset of SHOWCASE_PRESETS) {
    const { audit } = await resolveWalletAudit(preset.walletAddress, 5);
    const identity = await resolveSolanaIdentity(preset.walletAddress, {
      skipRemoteLookup: true,
    });
    leaderboardMap.set(audit.wallet_address, toEntry(audit, identity));
  }

  // Additional curated showcase entries so both tabs are rich & filterable across launchpads
  const extras: LeaderboardEntry[] = [
    {
      walletAddress: "BagsPro444444444444444444444444444444444444",
      displayName: "bagsalpha.sol",
      attributionSource: "Publicly attributed",
      verdict: "VERIFIED_COPYABLE",
      copyTradeGate: "ALLOW",
      headlineRealizedPnlUsd: 68420,
      organicRealizedPnlUsd: 66910,
      organicProfitRatio: 0.9779,
      collapsePct: 2.2,
      medianCopyWindowSec: 64.0,
      launchpads: ["bags-fm", "pumpswap"],
      primaryFlag: null,
      evidenceMerkleRoot: "0x7a9b4c2d1e8f0a3b5c7d9e1f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a12",
      verdictPda: "VchPDA4444444444444444444444444444444444444",
      auditedAtIso: "2026-12-06T10:00:00Z",
    },
    {
      walletAddress: "BonkSwg555555555555555555555555555555555555",
      displayName: "bonkswinger.sol",
      attributionSource: "Publicly attributed",
      verdict: "VERIFIED_COPYABLE",
      copyTradeGate: "ALLOW",
      headlineRealizedPnlUsd: 29150,
      organicRealizedPnlUsd: 27840,
      organicProfitRatio: 0.9551,
      collapsePct: 4.5,
      medianCopyWindowSec: 112.5,
      launchpads: ["letsbonk-fun", "raydium-launchlab"],
      primaryFlag: null,
      evidenceMerkleRoot: "0x3c5d7e9f1a2b4c6d8e0f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c34",
      verdictPda: "VchPDA5555555555555555555555555555555555555",
      auditedAtIso: "2026-12-06T11:15:00Z",
    },
    {
      walletAddress: "WashLp6666666666666666666666666666666666666",
      displayName: "pumpwash.sol",
      attributionSource: "Publicly attributed",
      verdict: "STAGED_PNL_REFUSE",
      copyTradeGate: "BLOCK",
      headlineRealizedPnlUsd: 485200,
      organicRealizedPnlUsd: 11840,
      organicProfitRatio: 0.0244,
      collapsePct: 97.6,
      medianCopyWindowSec: 6.8,
      launchpads: ["pump-fun", "boop-fun"],
      primaryFlag: "WASH_LOOP_DETECTED",
      evidenceMerkleRoot: "0x9d1e3f5a7b9c0d2e4f6a8b0c2d4e6f8a0b2c4d6e8f0a2b4c6d8e0f2a4b6c8d56",
      verdictPda: "VchPDA6666666666666666666666666666666666666",
      auditedAtIso: "2026-12-06T09:40:00Z",
    },
  ];

  for (const item of extras) {
    if (!leaderboardMap.has(item.walletAddress)) {
      leaderboardMap.set(item.walletAddress, item);
    }
  }
}

export async function recordLeaderboardAudit(
  audit: VouchaAuditResult,
  identity: SolanaIdentity,
): Promise<void> {
  await ensureSeeded();
  leaderboardMap.set(audit.wallet_address, toEntry(audit, identity));
}

export async function getTwoSidedLeaderboard(options: {
  launchpad?: string;
} = {}): Promise<{
  verified: LeaderboardEntry[];
  debunked: LeaderboardEntry[];
  totalAudited: number;
}> {
  await ensureSeeded();
  const lp = options.launchpad?.trim().toLowerCase();
  const all = Array.from(leaderboardMap.values()).filter((entry) => {
    if (!lp || lp === "all") return true;
    return entry.launchpads.some((d) => d.toLowerCase() === lp);
  });

  const verified = all
    .filter((e) => e.verdict === "VERIFIED_COPYABLE")
    .sort((a, b) => b.organicRealizedPnlUsd - a.organicRealizedPnlUsd);

  const debunked = all
    .filter((e) => e.verdict !== "VERIFIED_COPYABLE")
    .sort((a, b) => b.headlineRealizedPnlUsd - a.headlineRealizedPnlUsd);

  return {
    verified,
    debunked,
    totalAudited: leaderboardMap.size,
  };
}
