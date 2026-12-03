import { describe, expect, it, vi } from "vitest";
import { CoinGeckoApiError, CoinGeckoSolanaClient } from "../src/coingecko-client.js";
import { parseCoinGeckoAmount } from "../src/types/coingecko.js";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("CoinGeckoSolanaClient", () => {
  it("falls back to balance_raw / 10^decimals when CoinGecko returns null balance", () => {
    expect(parseCoinGeckoAmount("12.5", "12500000", 6)).toBe(12.5);
    expect(parseCoinGeckoAmount(null, "12500000", 6)).toBe(12.5);
    expect(parseCoinGeckoAmount("", "5000000000", 9)).toBe(5);
  });

  it("rejects single-sided from/to windows or windows exceeding 30 days", async () => {
    const client = new CoinGeckoSolanaClient({ apiKey: "test-key", fetchFn: vi.fn() });
    await expect(
      client.getWalletTransfers("Wallet111", { from: "2026-11-01" }),
    ).rejects.toThrow(/both `from` and `to`/);

    await expect(
      client.getWalletTrades("Wallet111", { from: "2026-10-01", to: "2026-12-01" }),
    ).rejects.toThrow(/cannot exceed 30 days/);
  });

  it("retries 429 rate-limit responses and caches successful responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "rate limited" }, 429, { "retry-after": "0" }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            id: "Wallet111",
            type: "wallet_balance",
            attributes: {
              wallet_address: "Wallet111",
              total_value_usd: "420.5",
              total_holdings: 1,
              networks: [],
              balances: [
                {
                  network: "solana",
                  address: "MintABC",
                  token_type: "spl",
                  name: "MockMeme",
                  symbol: "MOCK",
                  decimals: 6,
                  coingecko_coin_id: null,
                  balance_raw: "2500000",
                  balance: null,
                  price_usd: null,
                  value_usd: null,
                  h24_price_change_percentage: null,
                  total_reserve_in_usd: "10000",
                },
              ],
            },
          },
        }),
      );

    const sleepMock = vi.fn().mockResolvedValue(undefined);
    const client = new CoinGeckoSolanaClient({
      apiKey: "cg-secret",
      fetchFn: fetchMock as unknown as typeof fetch,
      sleepFn: sleepMock,
      retryBaseDelayMs: 1,
    });

    const first = await client.getWalletBalances("Wallet111");
    expect(first.totalValueUsd).toBe(420.5);
    expect(first.balances[0].amount).toBe(2.5); // fell back to balance_raw / 10^6
    expect(first.citation.cached).toBe(false);
    expect(sleepMock).toHaveBeenCalledTimes(1);

    // Verify x-cg-pro-api-key header was sent
    const [, init] = fetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)["x-cg-pro-api-key"]).toBe("cg-secret");

    // Second call hits cache with zero extra network calls
    const second = await client.getWalletBalances("Wallet111");
    expect(second.citation.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("paginates cursor transfers up to maxPages and flags truncated=true when next_cursor remains", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: "tr1",
              type: "transfer",
              attributes: {
                block_number: 100,
                tx_hash: "sig1",
                direction: "in",
                token_address: "Mint1",
                amount_raw: "1000000",
                amount: "1.0",
                block_timestamp: "2026-12-01T10:00:00Z",
                from_address: "DevWallet",
                to_address: "TargetWallet",
                name: "Token1",
                symbol: "TK1",
                decimals: 6,
              },
            },
          ],
          meta: { next_cursor: "cursor_page_2" },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              id: "tr2",
              type: "transfer",
              attributes: {
                block_number: 99,
                tx_hash: "sig2",
                direction: "out",
                token_address: "Mint1",
                amount_raw: "500000",
                amount: null,
                block_timestamp: "2026-12-01T09:59:00Z",
                from_address: "TargetWallet",
                to_address: "PeerWallet",
                name: "Token1",
                symbol: "TK1",
                decimals: 6,
              },
            },
          ],
          meta: { next_cursor: "cursor_page_3" },
        }),
      );

    const client = new CoinGeckoSolanaClient({
      apiKey: "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const { result } = await client.getWalletTransfers("TargetWallet", { maxPages: 2 });
    expect(result.pagesFetched).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.nextCursor).toBe("cursor_page_3");
    expect(result.items).toHaveLength(2);
    expect(result.items[0].counterpartyAddress).toBe("DevWallet");
    expect(result.items[1].amount).toBe(0.5);
    expect(result.items[1].counterpartyAddress).toBe("PeerWallet");
  });

  it("orchestrates all 4 wallet endpoints + top profitable token info within credit budget", async () => {
    const fetchMock = vi.fn().mockImplementation(async (rawUrl: string) => {
      const url = new URL(rawUrl);
      if (url.pathname.endsWith("/balances")) {
        return jsonResponse({
          data: {
            id: "WalletX",
            type: "wallet_balance",
            attributes: {
              wallet_address: "WalletX",
              total_value_usd: "15000",
              total_holdings: 1,
              networks: [],
              balances: [],
            },
          },
        });
      }
      if (url.pathname.endsWith("/pnl")) {
        return jsonResponse({
          data: {
            id: "WalletX",
            type: "wallet_pnl",
            attributes: {
              wallet_address: "WalletX",
              total_realized_pnl_usd: "1120450.00",
              total_unrealized_pnl_usd: "0",
              total_tokens: 2,
              networks: [],
              token_stats: [
                {
                  network: "solana",
                  address: "MintWinner",
                  name: "Winner",
                  symbol: "WIN",
                  decimals: 6,
                  realized_pnl_usd: "1116000.00",
                  unrealized_pnl_usd: null,
                  average_buy_price_usd: "0.0",
                  average_sell_price_usd: "1.116",
                  total_buy_count: 0,
                  total_sell_count: 10,
                  total_buy_token_amount: "0",
                  total_sell_token_amount: "1000000",
                  total_buy_usd: "0",
                  total_sell_usd: "1116000.00",
                },
                {
                  network: "solana",
                  address: "MintLoser",
                  name: "Loser",
                  symbol: "LOSE",
                  decimals: 6,
                  realized_pnl_usd: "-500.00",
                  unrealized_pnl_usd: null,
                  average_buy_price_usd: "1.0",
                  average_sell_price_usd: "0.5",
                  total_buy_count: 1,
                  total_sell_count: 1,
                  total_buy_token_amount: "1000",
                  total_sell_token_amount: "1000",
                  total_buy_usd: "1000",
                  total_sell_usd: "500",
                },
              ],
            },
          },
        });
      }
      if (url.pathname.endsWith("/transfers")) {
        return jsonResponse({ data: [], meta: { next_cursor: null } });
      }
      if (url.pathname.endsWith("/trades")) {
        expect(url.searchParams.get("include_anomalous")).toBe("true");
        return jsonResponse({
          data: [
            {
              id: "t1",
              type: "trade",
              attributes: {
                pool_address: "Pool1",
                pool_dex: "pump-fun",
                block_number: 300100,
                block_timestamp: "2026-12-02T12:00:00Z",
                tx_hash: "tx1",
                tx_from_address: "WalletX",
                kind: "sell",
                from_token_address: "MintWinner",
                to_token_address: "So11111111111111111111111111111111111111112",
                from_token_amount: "1000000",
                to_token_amount: "5000",
                price_from_in_usd: "1.116",
                price_to_in_usd: "223.2",
                price_from_in_currency_token: "0.005",
                price_to_in_currency_token: "1.0",
                volume_in_usd: "1116000",
                is_anomalous: true,
              },
            },
            {
              id: "t2",
              type: "trade",
              attributes: {
                pool_address: "Pool2",
                pool_dex: "meteora-dbc",
                block_number: 300105,
                block_timestamp: "2026-12-02T12:01:00Z",
                tx_hash: "tx2",
                tx_from_address: "WalletX",
                kind: "buy",
                from_token_address: "So11111111111111111111111111111111111111112",
                to_token_address: "MintLoser",
                from_token_amount: "5",
                to_token_amount: "1000",
                price_from_in_usd: "200",
                price_to_in_usd: "1",
                price_from_in_currency_token: "1",
                price_to_in_currency_token: "0.005",
                volume_in_usd: "1000",
                is_anomalous: false,
              },
            },
          ],
          meta: { next_cursor: null },
        });
      }
      if (url.pathname.endsWith("/tokens/MintWinner/info")) {
        return jsonResponse({
          data: {
            id: "solana_MintWinner",
            type: "token",
            attributes: {
              address: "MintWinner",
              name: "Winner",
              symbol: "WIN",
              developer_address: "DevAddr999",
              developer_holding_percentage: "14.5",
              launchpad_details: {
                graduation_percentage: 100,
                completed: true,
                completed_at: "2026-12-01T00:00:00Z",
                migrated_destination_pool_address: "PoolGraduated",
              },
              gt_verified: false,
              is_nsfw: false,
            },
          },
        });
      }
      return jsonResponse({ error: "not found" }, 404);
    });

    const client = new CoinGeckoSolanaClient({
      apiKey: "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const bundle = await client.fetchWalletForensicData("WalletX");
    expect(bundle.apiCallsMade).toBe(5); // 4 wallet endpoints + 1 profitable token info
    expect(bundle.launchpadsDetected).toEqual(["meteora-dbc", "pump-fun"]);
    expect(bundle.tokenInfoByMint["MintWinner"]?.developerAddress).toBe("DevAddr999");
    expect(bundle.tokenInfoByMint["MintLoser"]).toBeUndefined(); // losing token skipped
    expect(bundle.trades.items[0].isAnomalous).toBe(true);
    expect(bundle.citations).toHaveLength(5);
    expect(bundle.citations[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("throws CoinGeckoApiError on non-retryable 400 responses", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ error: "bad request" }, 400));
    const client = new CoinGeckoSolanaClient({
      apiKey: "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    await expect(client.getWalletPnl("BadAddr")).rejects.toBeInstanceOf(CoinGeckoApiError);
  });
});
