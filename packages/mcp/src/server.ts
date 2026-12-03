import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  auditSolanaWallet,
  CoinGeckoSolanaClient,
  SolanaRpcFallbackClient,
  type AuditSolanaWalletOptions,
  type VouchaAuditResult,
} from "@voucha/core";
import {
  encodeVouchaMemoReceipt,
  verifyAuditEvidence,
} from "./attestation-verifier.js";
import {
  buildCopyGateReason,
  formatGroundedForensicReport,
} from "./formatter.js";

export type WalletAuditorFn = (
  walletAddress: string,
  options?: AuditSolanaWalletOptions,
) => Promise<VouchaAuditResult>;

export interface VouchaMcpServerDependencies {
  /** Custom auditor function (ideal for unit tests or custom caching/x402 wrappers). */
  auditor?: WalletAuditorFn;
  /** CoinGecko client (used if `auditor` is not supplied). */
  coingecko?: CoinGeckoSolanaClient;
  /** Optional Solana RPC fallback client (used if `auditor` is not supplied). */
  solanaRpc?: SolanaRpcFallbackClient;
}

/**
 * Creates a grounded Voucha MCP Server exposing 3 deterministic forensic tools:
 * - `voucha_audit_wallet`: Full Dual-Gate audit + grounded Markdown report + Merkle root.
 * - `voucha_check_copy_gate`: Fast ALLOW/BLOCK decision for autonomous copy-trade bots.
 * - `voucha_verify_attestation`: Cryptographic verification of audit Merkle root & Memo receipt.
 */
export function createVouchaMcpServer(deps: VouchaMcpServerDependencies): McpServer {
  const runAudit: WalletAuditorFn =
    deps.auditor ??
    (async (walletAddress, options) => {
      if (!deps.coingecko) {
        throw new Error(
          "Voucha MCP server is missing a CoinGeckoSolanaClient (set COINGECKO_API_KEY).",
        );
      }
      return auditSolanaWallet(
        walletAddress,
        { coingecko: deps.coingecko, solanaRpc: deps.solanaRpc },
        options,
      );
    });

  const server = new McpServer({
    name: "voucha-mcp",
    version: "0.1.0",
  });

  server.tool(
    "voucha_audit_wallet",
    "Run a deterministic Dual-Gate forensic audit (ORPR + Copy-Window) on a Solana wallet using CoinGecko's 4 Solana wallet endpoints, returning canonical JSON, evidence Merkle root, and a grounded citation report.",
    {
      wallet_address: z.string().min(32).max(64).describe("Base58 Solana wallet address to audit."),
      user_copy_latency_sec: z
        .number()
        .positive()
        .max(300)
        .optional()
        .describe("User copy-trade latency in seconds (default: 5s -> 15s min copy window)."),
      from: z.string().optional().describe("Optional ISO window start (must be paired with `to`, max 30 days)."),
      to: z.string().optional().describe("Optional ISO window end (must be paired with `from`, max 30 days)."),
    },
    async ({ wallet_address, user_copy_latency_sec, from, to }) => {
      const audit = await runAudit(wallet_address, {
        userCopyLatencySec: user_copy_latency_sec,
        from,
        to,
      });
      const report = formatGroundedForensicReport(audit);
      const memo = encodeVouchaMemoReceipt(audit);

      return {
        content: [
          {
            type: "text",
            text: report,
          },
          {
            type: "text",
            text: JSON.stringify(
              {
                audit,
                memo_receipt: memo.memoText,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.tool(
    "voucha_check_copy_gate",
    "Evaluate whether an autonomous copy-trade bot should ALLOW or BLOCK mirroring a Solana wallet based on Voucha's Dual-Gate provenance and copy-window checks.",
    {
      wallet_address: z.string().min(32).max(64).describe("Base58 Solana wallet address to check."),
      user_copy_latency_sec: z
        .number()
        .positive()
        .max(300)
        .optional()
        .describe("Bot copy latency in seconds (default: 5s)."),
    },
    async ({ wallet_address, user_copy_latency_sec }) => {
      const audit = await runAudit(wallet_address, {
        userCopyLatencySec: user_copy_latency_sec,
      });

      const decision = {
        wallet_address: audit.wallet_address,
        copy_trade_gate: audit.copy_trade_gate,
        allow: audit.copy_trade_gate === "ALLOW",
        verdict: audit.verdict,
        organic_profit_ratio: audit.organic_profit_ratio,
        headline_realized_pnl_usd: audit.headline_realized_pnl_usd,
        organic_realized_pnl_usd: audit.organic_realized_pnl_usd,
        median_copy_window_sec: audit.median_copy_window_sec,
        required_min_copy_window_sec: audit.required_min_copy_window_sec,
        flags: audit.flags.map((f) => f.code),
        evidence_merkle_root: audit.evidence_merkle_root,
        reason: buildCopyGateReason(audit),
      };

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(decision, null, 2),
          },
        ],
      };
    },
  );

  server.tool(
    "voucha_verify_attestation",
    "Deterministically verify a Voucha audit payload's SHA-256 evidence_merkle_root and optionally compare it against an onchain Solana Memo attestation receipt string.",
    {
      audit_json: z.string().describe("JSON string of a VouchaAuditResult payload to verify."),
      memo_text: z
        .string()
        .optional()
        .describe("Optional Solana Memo attestation receipt string (`voucha:v1|...`)."),
    },
    async ({ audit_json, memo_text }) => {
      let parsed: VouchaAuditResult;
      try {
        parsed = JSON.parse(audit_json) as VouchaAuditResult;
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                valid: false,
                errors: [`Invalid JSON in audit_json: ${(err as Error).message}`],
              }),
            },
          ],
        };
      }

      const verification = verifyAuditEvidence(parsed, memo_text);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(verification, null, 2),
          },
        ],
      };
    },
  );

  return server;
}
