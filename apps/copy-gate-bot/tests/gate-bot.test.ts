import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { evaluateDualGate, type WalletForensicData } from "@voucha/core";
import { createVouchaMcpServer } from "@voucha/mcp";
import { USDC_MINTS, verifyX402Payment, type X402GateConfig } from "@voucha/solana";
import { VouchaCopyGateBot } from "../src/gate-bot.js";

const SOL = "So11111111111111111111111111111111111111112";

function makeWalletData(wallet: string, holdMs: number, unfunded = false): WalletForensicData {
  return {
    walletAddress: wallet,
    network: "solana",
    fetchedAtIso: "2026-12-03T12:00:00Z",
    totalValueUsd: 10000,
    totalRealizedPnlUsd: 50000,
    totalUnrealizedPnlUsd: 0,
    balances: [],
    tokenPnl: [
      {
        network: "solana",
        tokenAddress: "MintTest",
        name: "Test",
        symbol: "TST",
        decimals: 6,
        realizedPnlUsd: 50000,
        unrealizedPnlUsd: null,
        averageBuyPriceUsd: 0.1,
        averageSellPriceUsd: 0.5,
        totalBuyCount: unfunded ? 0 : 1,
        totalSellCount: 1,
        totalBuyTokenAmount: unfunded ? 0 : 100000,
        totalSellTokenAmount: 100000,
        totalBuyUsd: unfunded ? 0 : 10000,
        totalSellUsd: 60000,
      },
    ],
    transfers: {
      items: unfunded
        ? [
            {
              id: "xf_seed_1",
              blockNumber: 299990,
              blockTimestampMs: 1_764_699_900_000,
              blockTimestampIso: "2026-12-02T11:58:20Z",
              txHash: "sig_seed_1",
              direction: "in",
              tokenAddress: "MintTest",
              amount: 100000,
              amountRaw: "100000000000",
              decimals: 6,
              fromAddress: "PromoterSeeder9999999999999999999999999999",
              toAddress: wallet,
              counterpartyAddress: "PromoterSeeder9999999999999999999999999999",
              name: "Test",
              symbol: "TST",
            },
          ]
        : [],
      pagesFetched: 1,
      truncated: false,
      nextCursor: null,
    },
    trades: {
      items: [
        {
          id: "b1",
          poolAddress: "Pool1",
          poolDex: "pump-fun",
          blockNumber: 300000,
          blockTimestampMs: 1_764_700_000_000,
          blockTimestampIso: "2026-12-02T12:00:00Z",
          txHash: "sig_b",
          txFromAddress: wallet,
          kind: "buy",
          fromTokenAddress: SOL,
          toTokenAddress: "MintTest",
          fromTokenAmount: 50,
          toTokenAmount: 100000,
          priceFromUsd: 200,
          priceToUsd: 0.1,
          volumeUsd: 10000,
          isAnomalous: false,
        },
        {
          id: "s1",
          poolAddress: "Pool1",
          poolDex: "pump-fun",
          blockNumber: 300050,
          blockTimestampMs: 1_764_700_000_000 + holdMs,
          blockTimestampIso: "2026-12-02T12:01:00Z",
          txHash: "sig_s",
          txFromAddress: wallet,
          kind: "sell",
          fromTokenAddress: "MintTest",
          toTokenAddress: SOL,
          fromTokenAmount: 100000,
          toTokenAmount: 300,
          priceFromUsd: 0.6,
          priceToUsd: 200,
          volumeUsd: 60000,
          isAnomalous: false,
        },
      ],
      pagesFetched: 1,
      truncated: false,
      nextCursor: null,
    },
    tokenInfoByMint: {},
    launchpadsDetected: ["pump-fun"],
    apiCallsMade: 5,
    citations: [],
  };
}

describe("VouchaCopyGateBot", () => {
  it("blocks staged and 3s sniper wallets while allowing verified organic traders over MCP", async () => {
    const stagedWallet = "Staged1111111111111111111111111111111111111";
    const sniperWallet = "Sniper2222222222222222222222222222222222222";
    const organicWallet = "Organic333333333333333333333333333333333333";

    const server = createVouchaMcpServer({
      auditor: async (addr) => {
        if (addr === stagedWallet) return evaluateDualGate(makeWalletData(addr, 60000, true));
        if (addr === sniperWallet) return evaluateDualGate(makeWalletData(addr, 3000, false));
        return evaluateDualGate(makeWalletData(addr, 45000, false));
      },
    });
    const client = new Client({ name: "bot-test", version: "0.1.0" });
    const [cTrans, sTrans] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(sTrans), client.connect(cTrans)]);

    try {
      const bot = new VouchaCopyGateBot({ mcpClient: client, botCopyLatencySec: 5 });

      const d1 = await bot.evaluateSignal({
        signalId: "1",
        walletAddress: stagedWallet,
        tokenMint: "M1",
        tokenSymbol: "S1",
        side: "buy",
        amountSol: 1,
        sourcePlatform: "fomo.family",
      });
      expect(d1.allowed).toBe(false);
      expect(d1.verdict).toBe("STAGED_PNL_REFUSE");

      const d2 = await bot.evaluateSignal({
        signalId: "2",
        walletAddress: sniperWallet,
        tokenMint: "M2",
        tokenSymbol: "S2",
        side: "buy",
        amountSol: 1,
        sourcePlatform: "telegram",
      });
      expect(d2.allowed).toBe(false);
      expect(d2.verdict).toBe("ORGANIC_BUT_UNCOPYABLE");

      const d3 = await bot.evaluateSignal({
        signalId: "3",
        walletAddress: organicWallet,
        tokenMint: "M3",
        tokenSymbol: "S3",
        side: "buy",
        amountSol: 1,
        sourcePlatform: "fomo.family",
      });
      expect(d3.allowed).toBe(true);
      expect(d3.verdict).toBe("VERIFIED_COPYABLE");

      // Second call for organicWallet hits bot decision cache
      const d4 = await bot.evaluateSignal({
        signalId: "4",
        walletAddress: organicWallet,
        tokenMint: "M4",
        tokenSymbol: "S4",
        side: "buy",
        amountSol: 1,
        sourcePlatform: "fomo.family",
      });
      expect(d4.cached).toBe(true);
      expect(d4.allowed).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("handles HTTP 402 -> Solana x402 USDC payment retry end-to-end", async () => {
    const organicWallet = "Organic444444444444444444444444444444444444";
    const audit = evaluateDualGate(makeWalletData(organicWallet, 45000, false));
    const x402Config: X402GateConfig = {
      enabled: true,
      payToAddress: "VouchaTreasury111111111111111111111111111111",
      priceUsdc: 0.01,
      network: "solana-devnet",
    };

    const mockFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const check = await verifyX402Payment({
        paymentHeader: headers["X-PAYMENT"] ?? null,
        config: x402Config,
        resourceUrl: String(input),
      });
      if (!check.allowed) {
        return new Response(JSON.stringify(check.challengeBody), {
          status: 402,
          headers: check.headers,
        });
      }
      return new Response(JSON.stringify({ audit }), {
        status: 200,
        headers: { "Content-Type": "application/json", ...check.headers },
      });
    };

    const bot = new VouchaCopyGateBot({
      httpBaseUrl: "https://voucha.local",
      fetchFn: mockFetch as typeof fetch,
      buildX402Payment: async ({ network, payTo, mint, amountAtomic }) => ({
        x402Version: 1,
        scheme: "exact",
        network,
        payload: {
          signature: "5x402BotPaidSig11111111111111111111111111111",
          payer: "BotPayer1111111111111111111111111111111111",
          amountAtomic,
          mint: mint || USDC_MINTS[network],
          payTo,
        },
      }),
    });

    const decision = await bot.evaluateSignal({
      signalId: "x402-1",
      walletAddress: organicWallet,
      tokenMint: "M5",
      tokenSymbol: "S5",
      side: "buy",
      amountSol: 2,
      sourcePlatform: "fomo.family",
    });
    expect(decision.transport).toBe("http-x402");
    expect(decision.allowed).toBe(true);
    expect(decision.verdict).toBe("VERIFIED_COPYABLE");
  });
});
