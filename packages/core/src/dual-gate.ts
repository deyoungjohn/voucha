import { computeEvidenceMerkleRoot } from "./merkle.js";
import type {
  NormalizedTokenPnl,
  NormalizedTrade,
  NormalizedTransfer,
  WalletForensicData,
} from "./types/coingecko.js";
import type {
  CopyTradeGateDecision,
  TokenProvenanceBreakdown,
  VouchaAuditResult,
  VouchaFlag,
  VouchaVerdictTier,
} from "./types/verdict.js";
import type { SenderAccountClassification, SolFundingSource } from "./solana-rpc.js";

const QUOTE_MINTS = new Set<string>([
  "So11111111111111111111111111111111111111112", // Wrapped SOL
  "11111111111111111111111111111111", // Native SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "EjmyN6qEC1Tf1JxiG1ae7UTJhUxSwk1TCWNWqxWV4J6o", // DAI (Wormhole)
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // JupSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", // INF
]);

const QUOTE_SYMBOLS = new Set<string>([
  "SOL",
  "WSOL",
  "USDC",
  "USDT",
  "USD1",
  "USDS",
  "PYUSD",
  "DAI",
  "EURC",
  "USDG",
  "USDE",
  "JITOSOL",
  "MSOL",
  "BSOL",
  "JUPSOL",
]);

/**
 * Returns true if the token is a base/quote currency, stablecoin, or SOL LST
 * that should be excluded from meme/altcoin PnL provenance and transfer-seeded detection.
 */
export function isQuoteOrStableAsset(tokenAddress: string, symbol?: string | null): boolean {
  if (QUOTE_MINTS.has(tokenAddress)) return true;
  if (symbol) {
    const normalized = symbol.trim().toUpperCase().replace(/^\$/, "");
    if (QUOTE_SYMBOLS.has(normalized)) return true;
  }
  return false;
}

export interface DualGateOptions {
  /** User's copy-trade mirror latency in seconds (default: 5s -> requiredMin = 15s). */
  userCopyLatencySec?: number;
  /** Maximum block delta between matching buy/sell legs to flag a wash loop (default: 3). */
  washMaxBlockDelta?: number;
  /** Maximum relative size difference between wash-loop buy/sell legs (default: 0.05 = 5%). */
  washSizeTolerancePct?: number;
  /** Maximum number of recent profitable token positions included in CW_median (default: 20). */
  copyWindowSampleSize?: number;
  /** Optional RPC sender classifications keyed by sender address (for bonding-curve PDA exclusion). */
  senderClassifications?: Record<string, SenderAccountClassification>;
  /** Optional oldest native SOL funding source from Solana RPC fallback. */
  oldestSolFunding?: SolFundingSource | null;
  /** Optional sibling/self wallet addresses known to belong to the same trader (excluded from transfer-seeded flags). */
  knownSelfWallets?: string[];
  /** Optional fixed audit timestamp ISO string (defaults to current ISO time). */
  auditTimestampIso?: string;
}

interface WashDetectionResult {
  washTradeIds: Set<string>;
  washPairCount: number;
  washVolumeUsd: number;
  washVolumeByToken: Map<string, number>;
}

function round(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Resolves the target non-quote token mint traded in a DEX swap.
 */
export function resolveTradedTokenMint(trade: NormalizedTrade): string {
  if (trade.kind === "buy") {
    return QUOTE_MINTS.has(trade.toTokenAddress) ? trade.fromTokenAddress : trade.toTokenAddress;
  }
  return QUOTE_MINTS.has(trade.fromTokenAddress) ? trade.toTokenAddress : trade.fromTokenAddress;
}

function resolveTradedTokenAmount(trade: NormalizedTrade, tokenMint: string): number {
  if (trade.fromTokenAddress === tokenMint) {
    return trade.fromTokenAmount;
  }
  if (trade.toTokenAddress === tokenMint) {
    return trade.toTokenAmount;
  }
  return trade.kind === "buy" ? trade.toTokenAmount : trade.fromTokenAmount;
}

/**
 * Detects wash-loop trade pairs: matching buy and sell legs on the same token
 * within `maxBlockDelta` blocks (default: 3) with near-identical token size.
 */
export function detectWashLoops(
  trades: NormalizedTrade[],
  maxBlockDelta = 3,
  sizeTolerancePct = 0.05,
): WashDetectionResult {
  const byToken = new Map<string, NormalizedTrade[]>();
  for (const trade of trades) {
    const mint = resolveTradedTokenMint(trade);
    const list = byToken.get(mint) ?? [];
    list.push(trade);
    byToken.set(mint, list);
  }

  const washTradeIds = new Set<string>();
  const washVolumeByToken = new Map<string, number>();
  let washPairCount = 0;
  let washVolumeUsd = 0;

  for (const [mint, tokenTrades] of byToken.entries()) {
    const sorted = [...tokenTrades].sort((a, b) => a.blockNumber - b.blockNumber);
    const buys = sorted.filter((t) => t.kind === "buy");
    const sells = sorted.filter((t) => t.kind === "sell");
    const usedSellIds = new Set<string>();

    for (const buy of buys) {
      const buyAmt = resolveTradedTokenAmount(buy, mint);
      if (buyAmt <= 0) continue;

      for (const sell of sells) {
        if (usedSellIds.has(sell.id)) continue;
        const blockDelta = Math.abs(sell.blockNumber - buy.blockNumber);
        if (blockDelta > maxBlockDelta) continue;

        const sellAmt = resolveTradedTokenAmount(sell, mint);
        if (sellAmt <= 0) continue;

        const maxAmt = Math.max(buyAmt, sellAmt);
        const relDiff = Math.abs(buyAmt - sellAmt) / maxAmt;
        if (relDiff <= sizeTolerancePct) {
          usedSellIds.add(sell.id);
          washTradeIds.add(buy.id);
          washTradeIds.add(sell.id);
          washPairCount += 1;
          const pairVol = buy.volumeUsd + sell.volumeUsd;
          washVolumeUsd += pairVol;
          washVolumeByToken.set(mint, (washVolumeByToken.get(mint) ?? 0) + pairVol);
          break;
        }
      }
    }
  }

  return { washTradeIds, washPairCount, washVolumeUsd, washVolumeByToken };
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Deterministic Dual-Gate Reconciliation Engine (Blueprint Section 6).
 * Separates organic, copyable DEX profit from transfer-seeded supply,
 * dev handoffs, anomalous/wash trades, and uncopyable snipers.
 */
export function evaluateDualGate(
  data: WalletForensicData,
  options: DualGateOptions = {},
): VouchaAuditResult {
  const userCopyLatencySec = options.userCopyLatencySec ?? 5;
  const requiredMinCopyWindowSec = round(3 * userCopyLatencySec, 2);
  const washMaxBlockDelta = options.washMaxBlockDelta ?? 3;
  const washSizeTolerancePct = options.washSizeTolerancePct ?? 0.05;
  const copyWindowSampleSize = options.copyWindowSampleSize ?? 20;
  const senderClassifications = options.senderClassifications ?? {};
  const auditTimestamp = options.auditTimestampIso ?? new Date().toISOString();

  // Identify likely self/sibling wallets (shared funder or bidirectional quote transfers)
  const sentQuoteCounterparties = new Set<string>();
  const receivedQuoteCounterparties = new Set<string>();
  const inboundByMint = new Map<string, NormalizedTransfer[]>();

  for (const tr of data.transfers.items) {
    if (isQuoteOrStableAsset(tr.tokenAddress, tr.symbol)) {
      if (tr.direction === "out" && tr.toAddress) {
        sentQuoteCounterparties.add(tr.toAddress);
      } else if (tr.direction === "in" && tr.fromAddress) {
        receivedQuoteCounterparties.add(tr.fromAddress);
      }
      continue;
    }
    if (tr.direction !== "in") continue;
    const list = inboundByMint.get(tr.tokenAddress) ?? [];
    list.push(tr);
    inboundByMint.set(tr.tokenAddress, list);
  }

  const selfOwnedWallets = new Set<string>([data.walletAddress]);
  if (options.oldestSolFunding?.funderAddress) {
    selfOwnedWallets.add(options.oldestSolFunding.funderAddress);
  }
  for (const addr of options.knownSelfWallets ?? []) {
    if (addr) selfOwnedWallets.add(addr);
  }
  for (const addr of sentQuoteCounterparties) {
    if (receivedQuoteCounterparties.has(addr)) {
      selfOwnedWallets.add(addr);
    }
  }

  // Index trades by target token mint
  const tradesByMint = new Map<string, NormalizedTrade[]>();
  for (const trade of data.trades.items) {
    const mint = resolveTradedTokenMint(trade);
    const list = tradesByMint.get(mint) ?? [];
    list.push(trade);
    tradesByMint.set(mint, list);
  }

  // Detect 3-block wash loops & CoinGecko is_anomalous trades
  const washResult = detectWashLoops(data.trades.items, washMaxBlockDelta, washSizeTolerancePct);

  let totalTradeVolumeUsd = 0;
  let anomalousTradeCount = 0;
  let anomalousVolumeUsd = 0;
  let combinedBadVolumeUsd = 0;
  const totalVolumeByMint = new Map<string, number>();
  const badVolumeByMint = new Map<string, number>();

  for (const trade of data.trades.items) {
    const mint = resolveTradedTokenMint(trade);
    totalTradeVolumeUsd += trade.volumeUsd;
    totalVolumeByMint.set(mint, (totalVolumeByMint.get(mint) ?? 0) + trade.volumeUsd);

    const isWash = washResult.washTradeIds.has(trade.id);
    if (trade.isAnomalous) {
      anomalousTradeCount += 1;
      anomalousVolumeUsd += trade.volumeUsd;
    }
    if (trade.isAnomalous || isWash) {
      combinedBadVolumeUsd += trade.volumeUsd;
      badVolumeByMint.set(mint, (badVolumeByMint.get(mint) ?? 0) + trade.volumeUsd);
    }
  }

  const anomalousVolumeRatio =
    totalTradeVolumeUsd > 0 ? Math.min(1, combinedBadVolumeUsd / totalTradeVolumeUsd) : 0;

  const flags: VouchaFlag[] = [];
  const tokenBreakdowns: TokenProvenanceBreakdown[] = [];
  const copyWindows: Array<{ firstBuyMs: number; windowSec: number }> = [];

  // Exclude stablecoins, native/wrapped SOL, and SOL LSTs from token PnL provenance
  const profitableTokens: NormalizedTokenPnl[] = data.tokenPnl.filter(
    (t) => t.realizedPnlUsd > 0 && !isQuoteOrStableAsset(t.tokenAddress, t.symbol),
  );

  const historyTruncated = data.transfers.truncated || data.trades.truncated;

  let headlinePositivePnlSum = 0;
  let organicPositivePnlSum = 0;
  let hasDevHandoff = false;

  for (const stat of profitableTokens) {
    const mint = stat.tokenAddress;
    const tokenInfo = data.tokenInfoByMint[mint];
    const devAddress = tokenInfo?.developerAddress ?? null;
    const tokenTrades = tradesByMint.get(mint) ?? [];
    const launchpad =
      tokenTrades.find((t) => data.launchpadsDetected.includes(t.poolDex.toLowerCase()))?.poolDex ??
      null;

    // 1. Unfunded-sale detection: Q_unfunded = max(0, Q_sold - Q_bought),
    //    grounded strictly in observed non-PDA, non-self inbound token transfers
    //    (so pre-window carried inventory and same-owner wallet moves are not falsely flagged).
    const qUnfunded = Math.max(0, stat.totalSellTokenAmount - stat.totalBuyTokenAmount);
    const inboundTransfers = inboundByMint.get(mint) ?? [];

    let curvePdaExcludedAmount = 0;
    let selfTransferExcludedAmount = 0;
    const peerSenderAmounts = new Map<string, number>();
    let peerInboundAmount = 0;
    let devInboundAmount = 0;

    for (const tr of inboundTransfers) {
      const senderClass = senderClassifications[tr.fromAddress];
      if (senderClass?.isBondingCurveProgramVault) {
        curvePdaExcludedAmount += tr.amount;
        continue;
      }
      const isDevSender = Boolean(devAddress && tr.fromAddress === devAddress);
      if (!isDevSender && selfOwnedWallets.has(tr.fromAddress)) {
        selfTransferExcludedAmount += tr.amount;
        continue;
      }
      peerSenderAmounts.set(tr.fromAddress, (peerSenderAmounts.get(tr.fromAddress) ?? 0) + tr.amount);
      peerInboundAmount += tr.amount;
      if (isDevSender) {
        devInboundAmount += tr.amount;
      }
    }

    const qUnfundedAfterExclusions = Math.max(
      0,
      qUnfunded - curvePdaExcludedAmount - selfTransferExcludedAmount,
    );

    // Only attribute unfunded sells to transfer-seeded supply when backed by
    // observed non-self inbound transfers (and complete history, unless direct dev handoff).
    const canAttributeSeeded =
      peerInboundAmount > 0 && (!historyTruncated || devInboundAmount > 0);
    const qSeeded = canAttributeSeeded
      ? Math.min(qUnfundedAfterExclusions, peerInboundAmount)
      : 0;
    const unfundedFraction =
      stat.totalSellTokenAmount > 0 ? Math.min(1, qSeeded / stat.totalSellTokenAmount) : 0;
    const transferSeededPnlUsd = stat.realizedPnlUsd * unfundedFraction;

    let topPeerSender: string | null = null;
    let topPeerAmount = 0;
    for (const [sender, amt] of peerSenderAmounts.entries()) {
      if (amt > topPeerAmount) {
        topPeerAmount = amt;
        topPeerSender = sender;
      }
    }

    const devHandoffDetected = devInboundAmount > 0 && qSeeded > 0;
    if (devHandoffDetected && devAddress) {
      hasDevHandoff = true;
      flags.push({
        code: "DEV_HANDOFF",
        token_mint: mint,
        token_symbol: stat.symbol,
        developer_address: devAddress,
        inbound_amount: round(devInboundAmount, 6),
      });
    }

    const meetsSeededThreshold = devHandoffDetected
      ? unfundedFraction >= 0.01
      : unfundedFraction >= 0.05 && transferSeededPnlUsd >= 25;

    if (qSeeded > 0 && meetsSeededThreshold) {
      flags.push({
        code: "TRANSFER_SEEDED_SUPPLY",
        token_mint: mint,
        token_symbol: stat.symbol,
        launchpad,
        unfunded_sell_pct: round(unfundedFraction * 100, 2),
        unfunded_pnl_usd: round(transferSeededPnlUsd, 2),
        inbound_transfer_sender: devHandoffDetected ? devAddress : topPeerSender,
        matches_developer_address: devHandoffDetected,
      });
    }

    // 2. Anomalous / wash-trade deduction for this token
    const remainingPnl = Math.max(0, stat.realizedPnlUsd - transferSeededPnlUsd);
    const tokenTotalVol = totalVolumeByMint.get(mint) ?? 0;
    const tokenBadVol = badVolumeByMint.get(mint) ?? 0;
    const badFraction = tokenTotalVol > 0 ? Math.min(1, tokenBadVol / tokenTotalVol) : 0;
    const anomalousWashPnlUsd = remainingPnl * badFraction;

    const organicPnlUsd = Math.max(0, stat.realizedPnlUsd - transferSeededPnlUsd - anomalousWashPnlUsd);

    headlinePositivePnlSum += stat.realizedPnlUsd;
    organicPositivePnlSum += organicPnlUsd;

    // 3. Copy-window latency for this profitable position (first buy -> first subsequent sell)
    const buys = tokenTrades
      .filter((t) => t.kind === "buy" && t.blockTimestampMs > 0)
      .sort((a, b) => a.blockTimestampMs - b.blockTimestampMs);
    const sells = tokenTrades
      .filter((t) => t.kind === "sell" && t.blockTimestampMs > 0)
      .sort((a, b) => a.blockTimestampMs - b.blockTimestampMs);

    let copyWindowSec: number | null = null;
    if (buys.length > 0 && sells.length > 0) {
      const firstBuyMs = buys[0].blockTimestampMs;
      const firstSellAfterBuy = sells.find((s) => s.blockTimestampMs >= firstBuyMs);
      if (firstSellAfterBuy) {
        copyWindowSec = round((firstSellAfterBuy.blockTimestampMs - firstBuyMs) / 1000, 2);
        copyWindows.push({ firstBuyMs, windowSec: copyWindowSec });
      }
    }

    tokenBreakdowns.push({
      token_mint: mint,
      symbol: stat.symbol,
      name: stat.name,
      launchpad,
      headline_realized_pnl_usd: round(stat.realizedPnlUsd, 2),
      transfer_seeded_pnl_usd: round(transferSeededPnlUsd, 2),
      anomalous_wash_pnl_usd: round(anomalousWashPnlUsd, 2),
      organic_realized_pnl_usd: round(organicPnlUsd, 2),
      bought_token_amount: round(stat.totalBuyTokenAmount, 6),
      sold_token_amount: round(stat.totalSellTokenAmount, 6),
      unfunded_token_amount: round(qSeeded, 6),
      curve_pda_excluded_amount: round(curvePdaExcludedAmount, 6),
      unfunded_sell_pct: round(unfundedFraction * 100, 2),
      copy_window_sec: copyWindowSec,
      developer_address: devAddress,
      dev_handoff_detected: devHandoffDetected,
    });
  }

  // Portfolio-level flags
  if (anomalousTradeCount > 0) {
    flags.push({
      code: "ANOMALOUS_TRADES_DETECTED",
      anomalous_trade_count: anomalousTradeCount,
      anomalous_volume_usd: round(anomalousVolumeUsd, 2),
      anomalous_volume_pct: round(
        (totalTradeVolumeUsd > 0 ? anomalousVolumeUsd / totalTradeVolumeUsd : 0) * 100,
        2,
      ),
    });
  }

  if (washResult.washPairCount > 0) {
    flags.push({
      code: "WASH_LOOP_DETECTED",
      wash_pair_count: washResult.washPairCount,
      wash_volume_usd: round(washResult.washVolumeUsd, 2),
      max_block_delta: washMaxBlockDelta,
    });
  }

  // Median copy window across up to the 20 most recent profitable positions
  const recentCopyWindows = copyWindows
    .sort((a, b) => b.firstBuyMs - a.firstBuyMs)
    .slice(0, copyWindowSampleSize)
    .map((entry) => entry.windowSec);
  const rawMedianCw = computeMedian(recentCopyWindows);
  const medianCopyWindowSec = rawMedianCw !== null ? round(rawMedianCw, 2) : null;

  if (medianCopyWindowSec !== null && medianCopyWindowSec < requiredMinCopyWindowSec) {
    flags.push({
      code: "UNCOPYABLE_SNIPER",
      median_copy_window_sec: medianCopyWindowSec,
      required_min_sec: requiredMinCopyWindowSec,
      sample_positions: recentCopyWindows.length,
    });
  }

  const historicalOutsideWindow = headlinePositivePnlSum > 0 && data.trades.items.length === 0;
  if (historicalOutsideWindow) {
    flags.push({
      code: "HISTORICAL_PNL_OUTSIDE_WINDOW",
      headline_realized_pnl_usd: round(headlinePositivePnlSum, 2),
      trades_in_window: 0,
    });
  }

  if (data.transfers.truncated || data.trades.truncated) {
    flags.push({
      code: "TRUNCATED_HISTORY",
      transfers_truncated: data.transfers.truncated,
      trades_truncated: data.trades.truncated,
    });
  }

  // 4. Organic Realized Profit Ratio (ORPR)
  const orprRaw =
    headlinePositivePnlSum > 0
      ? Math.max(0, Math.min(1, organicPositivePnlSum / Math.max(1, headlinePositivePnlSum)))
      : 0;
  const organicProfitRatio = round(orprRaw, 4);

  // 5. Deterministic Verdict Tier Classification (Blueprint Section 6.5)
  const washVolumeRatio =
    totalTradeVolumeUsd > 0 ? Math.min(1, washResult.washVolumeUsd / totalTradeVolumeUsd) : 0;
  const confirmedWashLoop =
    washVolumeRatio >= 0.1 ||
    (washResult.washPairCount >= 2 && washVolumeRatio >= 0.03) ||
    anomalousVolumeRatio >= 0.25;
  const isInsufficientActivity =
    !hasDevHandoff &&
    !confirmedWashLoop &&
    (headlinePositivePnlSum < 50 ||
      tokenBreakdowns.length === 0 ||
      (data.trades.items.length < 3 && headlinePositivePnlSum < 2500));

  let verdict: VouchaVerdictTier;

  if (isInsufficientActivity) {
    verdict = "INSUFFICIENT_ACTIVITY";
  } else if (organicProfitRatio < 0.4 || hasDevHandoff || confirmedWashLoop) {
    verdict = "STAGED_PNL_REFUSE";
  } else if (organicProfitRatio < 0.8 || anomalousVolumeRatio >= 0.05 || medianCopyWindowSec === null) {
    verdict = "MIXED_PROVENANCE";
  } else if (medianCopyWindowSec < requiredMinCopyWindowSec) {
    verdict = "ORGANIC_BUT_UNCOPYABLE";
  } else {
    verdict = "VERIFIED_COPYABLE";
  }

  const copyTradeGate: CopyTradeGateDecision = verdict === "VERIFIED_COPYABLE" ? "ALLOW" : "BLOCK";

  // 6. Deterministic Evidence Merkle Root
  const sortedBreakdowns = [...tokenBreakdowns].sort((a, b) =>
    a.token_mint.localeCompare(b.token_mint),
  );
  const merkleLeaves: unknown[] = [
    ...data.citations.map((c) => ({ endpoint: c.endpoint, sha256: c.sha256 })),
    ...sortedBreakdowns,
    {
      wallet_address: data.walletAddress,
      organic_profit_ratio: organicProfitRatio,
      median_copy_window_sec: medianCopyWindowSec,
      verdict,
    },
  ];
  const evidenceMerkleRoot = computeEvidenceMerkleRoot(merkleLeaves);

  return {
    agent: "voucha-v1",
    wallet_address: data.walletAddress,
    network: "solana",
    audit_timestamp: auditTimestamp,
    launchpads_detected: data.launchpadsDetected,
    headline_realized_pnl_usd: round(headlinePositivePnlSum, 2),
    organic_realized_pnl_usd: round(organicPositivePnlSum, 2),
    organic_profit_ratio: organicProfitRatio,
    anomalous_volume_ratio: round(anomalousVolumeRatio, 4),
    median_copy_window_sec: medianCopyWindowSec,
    required_min_copy_window_sec: requiredMinCopyWindowSec,
    verdict,
    copy_trade_gate: copyTradeGate,
    flags,
    token_breakdowns: tokenBreakdowns,
    oldest_sol_funding: options.oldestSolFunding ?? null,
    api_calls_made: data.apiCallsMade,
    citations: data.citations,
    evidence_merkle_root: evidenceMerkleRoot,
    solana_attestation_sig: null,
  };
}

export interface CopyTargetToken {
  mint: string;
  symbol: string;
  organicPnlUsd: number;
}

/**
 * Selects the highest-organic-PnL non-stablecoin token that a verified trader
 * actually bought on DEX (excluding dev-handoff tokens and quote/stable assets)
 * so the copy-trade agent mirrors the trader's real token instead of SOL->USDC.
 */
export function selectCopyTargetToken(audit: VouchaAuditResult): CopyTargetToken | null {
  const candidates = audit.token_breakdowns
    .filter(
      (t) =>
        t.organic_realized_pnl_usd > 0 &&
        t.bought_token_amount > 0 &&
        !t.dev_handoff_detected &&
        t.token_mint.length >= 32 &&
        t.token_mint.length <= 44 &&
        !isQuoteOrStableAsset(t.token_mint, t.symbol),
    )
    .sort((a, b) => b.organic_realized_pnl_usd - a.organic_realized_pnl_usd);

  const top = candidates[0];
  if (!top) return null;
  return {
    mint: top.token_mint,
    symbol: top.symbol || `${top.token_mint.slice(0, 4)}...${top.token_mint.slice(-4)}`,
    organicPnlUsd: top.organic_realized_pnl_usd,
  };
}
