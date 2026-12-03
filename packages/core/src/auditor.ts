import { CoinGeckoSolanaClient, WalletForensicOptions } from "./coingecko-client.js";
import { DualGateOptions, evaluateDualGate } from "./dual-gate.js";
import { SenderAccountClassification, SolanaRpcFallbackClient } from "./solana-rpc.js";
import type { VouchaAuditResult } from "./types/verdict.js";

export interface AuditSolanaWalletOptions extends WalletForensicOptions {
  /** User copy latency in seconds (default: 5s -> 15s min copy window). */
  userCopyLatencySec?: number;
  /** Maximum unique inbound transfer senders to verify via Solana RPC PDA check (default: 10). */
  maxSenderPdaChecks?: number;
  /** Whether to query oldest native SOL funding source via Solana RPC (default: true when rpcClient provided). */
  includeSolFundingCheck?: boolean;
  /** Optional Dual-Gate tuning overrides. */
  dualGateOptions?: Omit<DualGateOptions, "senderClassifications" | "oldestSolFunding">;
}

/**
 * End-to-end Voucha forensic audit orchestrator:
 * 1. Fetches CoinGecko Solana wallet data (4 endpoints + top profitable token info).
 * 2. Runs lightweight Solana RPC fallback for bonding-curve PDA exclusion & oldest SOL funder.
 * 3. Evaluates the deterministic Dual-Gate Engine (ORPR + Copy-Window) & computes Merkle root.
 */
export async function auditSolanaWallet(
  walletAddress: string,
  deps: {
    coingecko: CoinGeckoSolanaClient;
    solanaRpc?: SolanaRpcFallbackClient;
  },
  options: AuditSolanaWalletOptions = {},
): Promise<VouchaAuditResult> {
  const forensicData = await deps.coingecko.fetchWalletForensicData(walletAddress, {
    from: options.from,
    to: options.to,
    maxTransferPages: options.maxTransferPages,
    maxTradePages: options.maxTradePages,
    topTokensLimit: options.topTokensLimit,
    perPage: options.perPage,
  });

  const senderClassifications: Record<string, SenderAccountClassification> = {};
  let oldestSolFunding = null;

  if (deps.solanaRpc) {
    // Identify unique inbound senders for profitable tokens that have unfunded sells
    const unfundedMints = new Set(
      forensicData.tokenPnl
        .filter((t) => t.realizedPnlUsd > 0 && t.totalSellTokenAmount > t.totalBuyTokenAmount)
        .map((t) => t.tokenAddress),
    );

    const uniqueSenders = Array.from(
      new Set(
        forensicData.transfers.items
          .filter((tr) => tr.direction === "in" && unfundedMints.has(tr.tokenAddress))
          .map((tr) => tr.fromAddress),
      ),
    ).slice(0, options.maxSenderPdaChecks ?? 10);

    const [pdaOutcomes, fundingOutcome] = await Promise.all([
      Promise.allSettled(
        uniqueSenders.map(async (sender) => ({
          sender,
          classification: await deps.solanaRpc!.classifyTransferSender(sender),
        })),
      ),
      options.includeSolFundingCheck !== false
        ? deps.solanaRpc.getOldestSolFundingSource(walletAddress, { maxPages: 2 }).catch(() => null)
        : Promise.resolve(null),
    ]);

    for (const outcome of pdaOutcomes) {
      if (outcome.status === "fulfilled") {
        senderClassifications[outcome.value.sender] = outcome.value.classification;
      }
    }
    oldestSolFunding = fundingOutcome;
  }

  return evaluateDualGate(forensicData, {
    ...options.dualGateOptions,
    userCopyLatencySec: options.userCopyLatencySec ?? options.dualGateOptions?.userCopyLatencySec,
    senderClassifications,
    oldestSolFunding,
  });
}
