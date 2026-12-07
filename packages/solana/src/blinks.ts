import { PublicKey } from "@solana/web3.js";
import type { VouchaAuditResult } from "@voucha/core";
import { buildUnsignedMemoTransaction } from "./memo.js";

export const SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const SOLANA_DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export const SOLANA_ACTIONS_CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "Content-Type": "application/json",
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": `${SOLANA_MAINNET_CAIP2}, ${SOLANA_DEVNET_CAIP2}`,
};

export interface ActionsJsonRule {
  pathPattern: string;
  apiPath: string;
}

export interface ActionsJsonResponse {
  rules: ActionsJsonRule[];
}

export interface ActionGetResponse {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links?: {
    actions: Array<{
      type: "transaction" | "post";
      label: string;
      href: string;
    }>;
  };
}

export interface ActionPostResponse {
  type: "transaction";
  transaction: string;
  message: string;
}

function fmtUsd(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function shortenAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Generates the standard Solana Actions `actions.json` discovery manifest.
 */
export function buildActionsJson(): ActionsJsonResponse {
  return {
    rules: [
      {
        pathPattern: "/voucha/*",
        apiPath: "/api/actions/voucha/*",
      },
      {
        pathPattern: "/api/actions/voucha/*",
        apiPath: "/api/actions/voucha/*",
      },
    ],
  };
}

/**
 * Builds a spec-compliant Solana Action / Blink GET card for X, Telegram,
 * and fomo.family Clans: "Voucha-check this trader before copying".
 */
export function buildVouchaBlinkGetResponse(params: {
  audit: VouchaAuditResult;
  baseUrl: string;
  iconUrl?: string;
}): ActionGetResponse {
  const { audit } = params;
  const cleanBase = params.baseUrl.replace(/\/+$/, "");
  const icon = params.iconUrl ?? `${cleanBase}/voucha-blink-icon.png`;
  const orprPct = `${(audit.organic_profit_ratio * 100).toFixed(1)}%`;
  const cwLabel =
    audit.median_copy_window_sec !== null ? `${audit.median_copy_window_sec}s` : "unverified";

  const verdictBadge =
    audit.verdict === "VERIFIED_COPYABLE"
      ? "VERIFIED COPYABLE (ALLOW)"
      : `${audit.verdict} (BLOCK)`;

  const title = `Voucha Audit: ${shortenAddress(audit.wallet_address)} — ${verdictBadge}`;
  const description = [
    `Headline PnL: ${fmtUsd(audit.headline_realized_pnl_usd)} -> Voucha Organic PnL: ${fmtUsd(audit.organic_realized_pnl_usd)} (${orprPct} ORPR).`,
    `Median Copy Window: ${cwLabel} (min ${audit.required_min_copy_window_sec}s).`,
    audit.verdict === "VERIFIED_COPYABLE"
      ? "0 blocking flags (verified copyable)."
      : audit.flags.length > 0
        ? `Flags: ${Array.from(
            audit.flags.reduce((m, f) => m.set(f.code, (m.get(f.code) ?? 0) + 1), new Map<string, number>()).entries(),
          )
            .map(([code, count]) => (count > 1 ? `${code} (x${count})` : code))
            .join(", ")}.`
        : "Zero transfer-seeded, dev-handoff, or wash-loop flags detected.",
    `Evidence Merkle Root: ${audit.evidence_merkle_root.slice(0, 18)}...`,
  ].join(" ");

  return {
    type: "action",
    icon,
    title,
    description,
    label: "Anchor Verdict Onchain",
    links: {
      actions: [
        {
          type: "transaction",
          label: "Anchor Verdict Onchain (Solana Memo)",
          href: `${cleanBase}/api/actions/voucha/${encodeURIComponent(audit.wallet_address)}`,
        },
      ],
    },
  };
}

/**
 * Builds a spec-compliant Solana Action / Blink POST response returning
 * an unsigned base64 Memo attestation transaction for the caller's wallet to sign.
 */
export function buildVouchaBlinkPostResponse(params: {
  audit: VouchaAuditResult;
  account: string;
  recentBlockhash: string;
}): ActionPostResponse {
  let accountPubkey: PublicKey;
  try {
    accountPubkey = new PublicKey(params.account);
  } catch {
    throw new Error(`Invalid Solana account public key: ${params.account}`);
  }

  const { serializedBase64, receiptHash } = buildUnsignedMemoTransaction({
    audit: params.audit,
    feePayer: accountPubkey,
    recentBlockhash: params.recentBlockhash,
  });

  return {
    type: "transaction",
    transaction: serializedBase64,
    message: `Anchored Voucha verdict (${params.audit.verdict}, ORPR ${(params.audit.organic_profit_ratio * 100).toFixed(1)}%) for ${shortenAddress(params.audit.wallet_address)}. Receipt #${receiptHash.slice(0, 12)}`,
  };
}
