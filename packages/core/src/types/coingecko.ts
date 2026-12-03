/**
 * Exact response interfaces for CoinGecko Pro/Analyst Onchain Solana Wallet
 * and Token Info endpoints, plus normalized numeric representations for
 * deterministic forensic reconciliation.
 */

export interface WalletNetworkBalanceSummary {
  network: string;
  value_usd: string;
  holdings: number;
  last_updated_at: string;
}

export interface RawWalletBalanceItem {
  network: string;
  address: string;
  token_type: string; // "native" | "spl" | "erc20"
  name: string;
  symbol: string;
  decimals: number;
  coingecko_coin_id: string | null;
  balance_raw: string;
  balance: string | null;
  price_usd: string | null;
  value_usd: string | null;
  h24_price_change_percentage: string | null;
  total_reserve_in_usd: string | null;
}

export interface WalletBalancesResponse {
  data: {
    id: string;
    type: "wallet_balance";
    attributes: {
      wallet_address: string;
      total_value_usd: string;
      total_holdings: number;
      networks: WalletNetworkBalanceSummary[];
      balances: RawWalletBalanceItem[];
    };
  };
}

export interface WalletNetworkPnlSummary {
  network: string;
  realized_pnl_usd: string;
  unrealized_pnl_usd: string;
  tokens: number;
}

export interface RawWalletTokenPnlStat {
  network: string;
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  realized_pnl_usd: string;
  unrealized_pnl_usd: string | null;
  average_buy_price_usd: string;
  average_sell_price_usd: string;
  total_buy_count: number;
  total_sell_count: number;
  total_buy_token_amount: string;
  total_sell_token_amount: string;
  total_buy_usd: string;
  total_sell_usd: string;
}

export interface WalletPnlResponse {
  data: {
    id: string;
    type: "wallet_pnl";
    attributes: {
      wallet_address: string;
      total_realized_pnl_usd: string;
      total_unrealized_pnl_usd: string;
      total_tokens: number;
      networks: WalletNetworkPnlSummary[];
      token_stats: RawWalletTokenPnlStat[];
    };
  };
}

export interface RawWalletTransferItem {
  id: string;
  type: "transfer";
  attributes: {
    block_number: number;
    tx_hash: string;
    direction: "in" | "out";
    token_address: string;
    amount_raw: string;
    amount: string | null;
    block_timestamp: string;
    from_address: string;
    to_address: string;
    name: string | null;
    symbol: string | null;
    decimals: number;
  };
}

export interface WalletTransfersResponse {
  data: RawWalletTransferItem[];
  meta: {
    next_cursor: string | null;
  };
}

export interface RawWalletTradeItem {
  id: string;
  type: "trade";
  attributes: {
    pool_address: string;
    pool_dex: string;
    block_number: number;
    block_timestamp: string;
    tx_hash: string;
    tx_from_address: string;
    kind: "buy" | "sell";
    from_token_address: string;
    to_token_address: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd: string;
    price_to_in_usd: string;
    price_from_in_currency_token: string;
    price_to_in_currency_token: string;
    volume_in_usd: string;
    is_anomalous: boolean;
  };
}

export interface WalletTradesResponse {
  data: RawWalletTradeItem[];
  meta: {
    next_cursor: string | null;
  };
}

export interface LaunchpadDetails {
  graduation_percentage: number;
  completed: boolean;
  completed_at: string | null;
  migrated_destination_pool_address: string | null;
}

export interface TokenInfoResponse {
  data: {
    id: string;
    type: "token";
    attributes: {
      address?: string;
      name: string;
      symbol: string;
      decimals?: number;
      gt_verified?: boolean;
      is_nsfw?: boolean;
      developer_address: string | null;
      developer_holding_percentage: string | null;
      launchpad_details?: LaunchpadDetails | null;
      holders?: {
        count: number;
        distribution_percentage: Record<string, string>;
        last_updated: string;
      };
    };
  };
}

// ============================================================
// Normalized Internal Types (used by Dual-Gate Engine)
// ============================================================

export interface NormalizedBalance {
  network: string;
  tokenAddress: string;
  tokenType: string;
  name: string;
  symbol: string;
  decimals: number;
  amount: number;
  amountRaw: string;
  priceUsd: number | null;
  valueUsd: number | null;
  totalReserveInUsd: number | null;
}

export interface NormalizedTokenPnl {
  network: string;
  tokenAddress: string;
  name: string;
  symbol: string;
  decimals: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number | null;
  averageBuyPriceUsd: number;
  averageSellPriceUsd: number;
  totalBuyCount: number;
  totalSellCount: number;
  totalBuyTokenAmount: number;
  totalSellTokenAmount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
}

export interface NormalizedTransfer {
  id: string;
  blockNumber: number;
  blockTimestampMs: number;
  blockTimestampIso: string;
  txHash: string;
  direction: "in" | "out";
  tokenAddress: string;
  amount: number;
  amountRaw: string;
  decimals: number;
  fromAddress: string;
  toAddress: string;
  counterpartyAddress: string;
  name: string | null;
  symbol: string | null;
}

export interface NormalizedTrade {
  id: string;
  poolAddress: string;
  poolDex: string;
  blockNumber: number;
  blockTimestampMs: number;
  blockTimestampIso: string;
  txHash: string;
  txFromAddress: string;
  kind: "buy" | "sell";
  fromTokenAddress: string;
  toTokenAddress: string;
  fromTokenAmount: number;
  toTokenAmount: number;
  priceFromUsd: number;
  priceToUsd: number;
  volumeUsd: number;
  isAnomalous: boolean;
}

export interface NormalizedTokenInfo {
  tokenAddress: string;
  name: string;
  symbol: string;
  developerAddress: string | null;
  developerHoldingPercentage: number | null;
  launchpadDetails: LaunchpadDetails | null;
  gtVerified: boolean;
  isNsfw: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  pagesFetched: number;
  truncated: boolean;
  nextCursor: string | null;
}

export interface PayloadCitation {
  endpoint: string;
  fetchedAtIso: string;
  sha256: string;
  cached: boolean;
}

export interface WalletForensicData {
  walletAddress: string;
  network: "solana";
  fetchedAtIso: string;
  totalValueUsd: number;
  totalRealizedPnlUsd: number;
  totalUnrealizedPnlUsd: number;
  balances: NormalizedBalance[];
  tokenPnl: NormalizedTokenPnl[];
  transfers: PaginatedResult<NormalizedTransfer>;
  trades: PaginatedResult<NormalizedTrade>;
  tokenInfoByMint: Record<string, NormalizedTokenInfo>;
  launchpadsDetected: string[];
  apiCallsMade: number;
  citations: PayloadCitation[];
}

/**
 * Safely parses a CoinGecko decimal string, falling back to `raw / 10^decimals`
 * when CoinGecko returns `null` for `balance` or `amount` on unresolved tokens.
 */
export function parseCoinGeckoAmount(
  amount: string | null | undefined,
  amountRaw: string,
  decimals: number,
): number {
  if (amount !== null && amount !== undefined && amount !== "") {
    const parsed = Number(amount);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  const rawNum = Number(amountRaw);
  if (!Number.isFinite(rawNum)) {
    return 0;
  }
  const safeDecimals = Number.isInteger(decimals) && decimals >= 0 ? decimals : 0;
  return rawNum / Math.pow(10, safeDecimals);
}

export function parseNullableNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseNumberOrZero(value: string | null | undefined): number {
  return parseNullableNumber(value) ?? 0;
}
