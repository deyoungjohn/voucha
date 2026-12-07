import { createHash } from "node:crypto";
import { CacheAdapter, MemoryTtlCache } from "./cache.js";
import { isIndexedSolanaLaunchpad } from "./launchpads.js";
import {
  NormalizedBalance,
  NormalizedTokenInfo,
  NormalizedTokenPnl,
  NormalizedTrade,
  NormalizedTransfer,
  PaginatedResult,
  PayloadCitation,
  TokenInfoResponse,
  WalletBalancesResponse,
  WalletForensicData,
  WalletPnlResponse,
  WalletTradesResponse,
  WalletTransfersResponse,
  parseCoinGeckoAmount,
  parseNullableNumber,
  parseNumberOrZero,
} from "./types/coingecko.js";

export type FetchLike = typeof fetch;

export interface CoinGeckoClientConfig {
  apiKey: string;
  baseUrl?: string;
  cache?: CacheAdapter;
  cacheTtlSec?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: FetchLike;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface TimeWindowOptions {
  from?: string;
  to?: string;
}

export interface WalletTransfersOptions extends TimeWindowOptions {
  token?: string;
  direction?: "in" | "out";
  perPage?: number;
  maxPages?: number;
}

export interface WalletTradesOptions extends TimeWindowOptions {
  token?: string;
  includeAnomalous?: boolean;
  perPage?: number;
  maxPages?: number;
}

export interface WalletForensicOptions extends TimeWindowOptions {
  maxTransferPages?: number;
  maxTradePages?: number;
  topTokensLimit?: number;
  perPage?: number;
}

export class CoinGeckoApiError extends Error {
  public readonly status: number;
  public readonly endpoint: string;
  public readonly responseBody: string;

  constructor(message: string, status: number, endpoint: string, responseBody: string) {
    super(message);
    this.name = "CoinGeckoApiError";
    this.status = status;
    this.endpoint = endpoint;
    this.responseBody = responseBody;
  }
}

const DEFAULT_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const MAX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function sha256Hex(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validateTimeWindow(options: TimeWindowOptions): void {
  const hasFrom = Boolean(options.from);
  const hasTo = Boolean(options.to);
  if (hasFrom !== hasTo) {
    throw new Error(
      "CoinGecko requires both `from` and `to` query parameters together (or omit both for the last 7 days).",
    );
  }
  if (options.from && options.to) {
    const fromMs = Date.parse(options.from);
    const toMs = Date.parse(options.to);
    if (Number.isFinite(fromMs) && Number.isFinite(toMs)) {
      if (toMs < fromMs) {
        throw new Error("`to` timestamp must be greater than or equal to `from` timestamp.");
      }
      if (toMs - fromMs > MAX_WINDOW_MS) {
        throw new Error("CoinGecko time window between `from` and `to` cannot exceed 30 days.");
      }
    }
  }
}

interface RawFetchResult<T> {
  data: T;
  citation: PayloadCitation;
}

export class CoinGeckoSolanaClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly cache: CacheAdapter;
  private readonly cacheTtlSec: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly fetchFn: FetchLike;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(config: CoinGeckoClientConfig) {
    if (!config.apiKey || config.apiKey.trim() === "") {
      throw new Error("CoinGeckoSolanaClient requires a non-empty `apiKey`.");
    }
    this.apiKey = config.apiKey.trim();
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.cache = config.cache ?? new MemoryTtlCache({ defaultTtlSec: config.cacheTtlSec ?? 300 });
    this.cacheTtlSec = config.cacheTtlSec ?? 300;
    this.maxRetries = config.maxRetries ?? 3;
    this.retryBaseDelayMs = config.retryBaseDelayMs ?? 300;
    this.fetchFn = config.fetchFn ?? fetch;
    this.sleepFn = config.sleepFn ?? defaultSleep;
  }

  private async requestJson<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
    ttlSec = this.cacheTtlSec,
  ): Promise<RawFetchResult<T>> {
    const search = new URLSearchParams();
    const sortedKeys = Object.keys(params).sort();
    for (const key of sortedKeys) {
      const value = params[key];
      if (value !== undefined && value !== "") {
        search.set(key, String(value));
      }
    }
    const queryString = search.toString();
    const endpoint = queryString ? `${path}?${queryString}` : path;
    const cacheKey = `cg:${endpoint}`;

    const cached = await this.cache.get<T>(cacheKey);
    if (cached !== undefined) {
      return {
        data: cached,
        citation: {
          endpoint,
          fetchedAtIso: new Date().toISOString(),
          sha256: sha256Hex(cached),
          cached: true,
        },
      };
    }

    const url = `${this.baseUrl}${endpoint}`;
    let attempt = 0;

    while (true) {
      const response = await this.fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "x-cg-pro-api-key": this.apiKey,
        },
      });

      if (response.ok) {
        const data = (await response.json()) as T;
        await this.cache.set(cacheKey, data, ttlSec);
        return {
          data,
          citation: {
            endpoint,
            fetchedAtIso: new Date().toISOString(),
            sha256: sha256Hex(data),
            cached: false,
          },
        };
      }

      const bodyText = await response.text();
      const isRetryable = response.status === 429 || response.status >= 500;
      if (!isRetryable || attempt >= this.maxRetries) {
        throw new CoinGeckoApiError(
          `CoinGecko API request failed (${response.status}) for ${endpoint}`,
          response.status,
          endpoint,
          bodyText,
        );
      }

      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
      const delayMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : this.retryBaseDelayMs * Math.pow(2, attempt);

      attempt += 1;
      await this.sleepFn(delayMs);
    }
  }

  async getWalletBalances(
    walletAddress: string,
    options: { page?: number; perPage?: number; tokenType?: "native" | "non_native" } = {},
  ): Promise<{
    totalValueUsd: number;
    balances: NormalizedBalance[];
    citation: PayloadCitation;
  }> {
    const res = await this.requestJson<WalletBalancesResponse>(
      `/onchain/wallets/${encodeURIComponent(walletAddress)}/balances`,
      {
        networks: "solana",
        sort: "value_usd_desc",
        token_type: options.tokenType,
        page: options.page ?? 1,
        per_page: options.perPage ?? 100,
      },
    );

    const attrs = res.data.data.attributes;
    const balances: NormalizedBalance[] = (attrs.balances ?? []).map((item) => ({
      network: item.network,
      tokenAddress: item.address,
      tokenType: item.token_type,
      name: item.name,
      symbol: item.symbol,
      decimals: item.decimals,
      amount: parseCoinGeckoAmount(item.balance, item.balance_raw, item.decimals),
      amountRaw: item.balance_raw,
      priceUsd: parseNullableNumber(item.price_usd),
      valueUsd: parseNullableNumber(item.value_usd),
      totalReserveInUsd: parseNullableNumber(item.total_reserve_in_usd),
    }));

    return {
      totalValueUsd: parseNumberOrZero(attrs.total_value_usd),
      balances,
      citation: res.citation,
    };
  }

  async getWalletPnl(
    walletAddress: string,
    options: {
      sort?: "realized_pnl_usd_desc" | "unrealized_pnl_usd_desc" | "total_buy_usd_desc" | "total_sell_usd_desc";
      page?: number;
      perPage?: number;
    } = {},
  ): Promise<{
    totalRealizedPnlUsd: number;
    totalUnrealizedPnlUsd: number;
    tokenPnl: NormalizedTokenPnl[];
    citation: PayloadCitation;
  }> {
    const res = await this.requestJson<WalletPnlResponse>(
      `/onchain/wallets/${encodeURIComponent(walletAddress)}/pnl`,
      {
        networks: "solana",
        sort: options.sort ?? "realized_pnl_usd_desc",
        page: options.page ?? 1,
        per_page: options.perPage ?? 100,
      },
    );

    const attrs = res.data.data.attributes;
    const tokenPnl: NormalizedTokenPnl[] = (attrs.token_stats ?? []).map((stat) => ({
      network: stat.network,
      tokenAddress: stat.address,
      name: stat.name,
      symbol: stat.symbol,
      decimals: stat.decimals,
      realizedPnlUsd: parseNumberOrZero(stat.realized_pnl_usd),
      unrealizedPnlUsd: parseNullableNumber(stat.unrealized_pnl_usd),
      averageBuyPriceUsd: parseNumberOrZero(stat.average_buy_price_usd),
      averageSellPriceUsd: parseNumberOrZero(stat.average_sell_price_usd),
      totalBuyCount: stat.total_buy_count,
      totalSellCount: stat.total_sell_count,
      totalBuyTokenAmount: parseNumberOrZero(stat.total_buy_token_amount),
      totalSellTokenAmount: parseNumberOrZero(stat.total_sell_token_amount),
      totalBuyUsd: parseNumberOrZero(stat.total_buy_usd),
      totalSellUsd: parseNumberOrZero(stat.total_sell_usd),
    }));

    return {
      totalRealizedPnlUsd: parseNumberOrZero(attrs.total_realized_pnl_usd),
      totalUnrealizedPnlUsd: parseNumberOrZero(attrs.total_unrealized_pnl_usd),
      tokenPnl,
      citation: res.citation,
    };
  }

  async getWalletTransfers(
    walletAddress: string,
    options: WalletTransfersOptions = {},
  ): Promise<{
    result: PaginatedResult<NormalizedTransfer>;
    citations: PayloadCitation[];
  }> {
    validateTimeWindow(options);
    const maxPages = Math.max(1, options.maxPages ?? 3);
    const perPage = options.perPage ?? 300;
    const items: NormalizedTransfer[] = [];
    const citations: PayloadCitation[] = [];

    let cursor: string | undefined;
    let pagesFetched = 0;
    let nextCursor: string | null = null;

    while (pagesFetched < maxPages) {
      const res = await this.requestJson<WalletTransfersResponse>(
        `/onchain/networks/solana/wallets/${encodeURIComponent(walletAddress)}/transfers`,
        {
          token: options.token,
          direction: options.direction,
          from: options.from,
          to: options.to,
          per_page: perPage,
          cursor,
        },
      );
      citations.push(res.citation);
      pagesFetched += 1;

      for (const raw of res.data.data ?? []) {
        const a = raw.attributes;
        items.push({
          id: raw.id,
          blockNumber: a.block_number,
          blockTimestampMs: Date.parse(a.block_timestamp) || 0,
          blockTimestampIso: a.block_timestamp,
          txHash: a.tx_hash,
          direction: a.direction,
          tokenAddress: a.token_address,
          amount: parseCoinGeckoAmount(a.amount, a.amount_raw, a.decimals),
          amountRaw: a.amount_raw,
          decimals: a.decimals,
          fromAddress: a.from_address,
          toAddress: a.to_address,
          counterpartyAddress: a.direction === "in" ? a.from_address : a.to_address,
          name: a.name ?? null,
          symbol: a.symbol ?? null,
        });
      }

      nextCursor = res.data.meta?.next_cursor ?? null;
      if (!nextCursor) {
        break;
      }
      cursor = nextCursor;
    }

    return {
      result: {
        items,
        pagesFetched,
        truncated: nextCursor !== null,
        nextCursor,
      },
      citations,
    };
  }

  async getWalletTrades(
    walletAddress: string,
    options: WalletTradesOptions = {},
  ): Promise<{
    result: PaginatedResult<NormalizedTrade>;
    citations: PayloadCitation[];
  }> {
    validateTimeWindow(options);
    const maxPages = Math.max(1, options.maxPages ?? 3);
    const perPage = options.perPage ?? 300;
    const includeAnomalous = options.includeAnomalous ?? true;
    const items: NormalizedTrade[] = [];
    const citations: PayloadCitation[] = [];

    let cursor: string | undefined;
    let pagesFetched = 0;
    let nextCursor: string | null = null;

    while (pagesFetched < maxPages) {
      let res: RawFetchResult<WalletTradesResponse>;
      try {
        res = await this.requestJson<WalletTradesResponse>(
          `/onchain/networks/solana/wallets/${encodeURIComponent(walletAddress)}/trades`,
          {
            token: options.token,
            from: options.from,
            to: options.to,
            include_anomalous: includeAnomalous,
            per_page: perPage,
            cursor,
          },
        );
      } catch (err) {
        if (err instanceof CoinGeckoApiError && err.status === 400 && (options.from || options.to) && !cursor) {
          res = await this.requestJson<WalletTradesResponse>(
            `/onchain/networks/solana/wallets/${encodeURIComponent(walletAddress)}/trades`,
            {
              token: options.token,
              include_anomalous: includeAnomalous,
              per_page: perPage,
            },
          );
        } else {
          throw err;
        }
      }
      citations.push(res.citation);
      pagesFetched += 1;

      for (const raw of res.data.data ?? []) {
        const a = raw.attributes;
        items.push({
          id: raw.id,
          poolAddress: a.pool_address,
          poolDex: a.pool_dex,
          blockNumber: a.block_number,
          blockTimestampMs: Date.parse(a.block_timestamp) || 0,
          blockTimestampIso: a.block_timestamp,
          txHash: a.tx_hash,
          txFromAddress: a.tx_from_address,
          kind: a.kind,
          fromTokenAddress: a.from_token_address,
          toTokenAddress: a.to_token_address,
          fromTokenAmount: parseNumberOrZero(a.from_token_amount),
          toTokenAmount: parseNumberOrZero(a.to_token_amount),
          priceFromUsd: parseNumberOrZero(a.price_from_in_usd),
          priceToUsd: parseNumberOrZero(a.price_to_in_usd),
          volumeUsd: parseNumberOrZero(a.volume_in_usd),
          isAnomalous: Boolean(a.is_anomalous),
        });
      }

      nextCursor = res.data.meta?.next_cursor ?? null;
      if (!nextCursor) {
        break;
      }
      cursor = nextCursor;
    }

    return {
      result: {
        items,
        pagesFetched,
        truncated: nextCursor !== null,
        nextCursor,
      },
      citations,
    };
  }

  async getTokenInfo(tokenAddress: string): Promise<{
    info: NormalizedTokenInfo;
    citation: PayloadCitation;
  }> {
    const res = await this.requestJson<TokenInfoResponse>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(tokenAddress)}/info`,
    );
    const a = res.data.data.attributes;
    return {
      info: {
        tokenAddress: a.address ?? tokenAddress,
        name: a.name,
        symbol: a.symbol,
        developerAddress: a.developer_address ?? null,
        developerHoldingPercentage: parseNullableNumber(a.developer_holding_percentage),
        launchpadDetails: a.launchpad_details ?? null,
        gtVerified: Boolean(a.gt_verified),
        isNsfw: Boolean(a.is_nsfw),
      },
      citation: res.citation,
    };
  }

  /**
   * Orchestrates all 4 CoinGecko Solana wallet endpoints plus token metadata
   * for the wallet's top profitable tokens (~6-10 CoinGecko calls total).
   */
  async fetchWalletForensicData(
    walletAddress: string,
    options: WalletForensicOptions = {},
  ): Promise<WalletForensicData> {
    const maxTransferPages = options.maxTransferPages ?? 3;
    const maxTradePages = options.maxTradePages ?? 3;
    const topTokensLimit = options.topTokensLimit ?? 4;
    const perPage = options.perPage ?? 300;

    // Default to CoinGecko's maximum 30-day window (29d 23h) when from/to are omitted
    // rather than CoinGecko's 7-day default, maximizing transfer/trade provenance coverage.
    let windowFrom = options.from;
    let windowTo = options.to;
    if (!windowFrom && !windowTo) {
      // Buffer `to` by 5 minutes behind now to avoid HTTP 400 "future timestamp" errors from clock skew,
      // and use a safe 29-day window strictly under CoinGecko's 30-day ceiling.
      const toMs = Date.now() - 5 * 60 * 1000;
      windowTo = new Date(toMs).toISOString().slice(0, 16);
      windowFrom = new Date(toMs - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    }

    const [balancesRes, pnlRes, transfersRes, tradesRes] = await Promise.all([
      this.getWalletBalances(walletAddress, { perPage: Math.min(perPage, 100) }),
      this.getWalletPnl(walletAddress, { sort: "realized_pnl_usd_desc", perPage }),
      this.getWalletTransfers(walletAddress, {
        from: windowFrom,
        to: windowTo,
        maxPages: maxTransferPages,
        perPage,
      }),
      this.getWalletTrades(walletAddress, {
        from: windowFrom,
        to: windowTo,
        includeAnomalous: true,
        maxPages: maxTradePages,
        perPage,
      }),
    ]);

    const citations: PayloadCitation[] = [
      balancesRes.citation,
      pnlRes.citation,
      ...transfersRes.citations,
      ...tradesRes.citations,
    ];

    // Fetch /info for the top profitable tokens to resolve developer_address & launchpad_details
    const topProfitableMints = pnlRes.tokenPnl
      .filter((t) => t.realizedPnlUsd > 0)
      .slice(0, topTokensLimit)
      .map((t) => t.tokenAddress);

    const tokenInfoByMint: Record<string, NormalizedTokenInfo> = {};
    const tokenInfoResults = await Promise.allSettled(
      topProfitableMints.map((mint) => this.getTokenInfo(mint)),
    );

    for (let i = 0; i < tokenInfoResults.length; i += 1) {
      const outcome = tokenInfoResults[i];
      const mint = topProfitableMints[i];
      if (outcome.status === "fulfilled") {
        tokenInfoByMint[mint] = outcome.value.info;
        citations.push(outcome.value.citation);
      }
    }

    const launchpadSet = new Set<string>();
    for (const trade of tradesRes.result.items) {
      if (isIndexedSolanaLaunchpad(trade.poolDex)) {
        launchpadSet.add(trade.poolDex.toLowerCase());
      }
    }

    const apiCallsMade = citations.filter((c) => !c.cached).length;

    return {
      walletAddress,
      network: "solana",
      fetchedAtIso: new Date().toISOString(),
      totalValueUsd: balancesRes.totalValueUsd,
      totalRealizedPnlUsd: pnlRes.totalRealizedPnlUsd,
      totalUnrealizedPnlUsd: pnlRes.totalUnrealizedPnlUsd,
      balances: balancesRes.balances,
      tokenPnl: pnlRes.tokenPnl,
      transfers: transfersRes.result,
      trades: tradesRes.result,
      tokenInfoByMint,
      launchpadsDetected: Array.from(launchpadSet).sort(),
      apiCallsMade,
      citations,
    };
  }
}
