import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { evaluateDualGate, type WalletForensicData } from "@voucha/core";
import { createVouchaMcpServer } from "@voucha/mcp";
import { VouchaCopyGateBot, type CopyTradeSignal } from "./gate-bot.js";

const SOL = "So11111111111111111111111111111111111111112";

function makeDemoData(kind: "staged" | "sniper" | "organic", wallet: string): WalletForensicData {
  if (kind === "staged") {
    return {
      walletAddress: wallet,
      network: "solana",
      fetchedAtIso: "2026-12-03T12:00:00Z",
      totalValueUsd: 42000,
      totalRealizedPnlUsd: 1120450,
      totalUnrealizedPnlUsd: 0,
      balances: [],
      tokenPnl: [
        {
          network: "solana",
          tokenAddress: "MintStagedDemo",
          name: "StagedWhale",
          symbol: "STGD",
          decimals: 6,
          realizedPnlUsd: 1120450,
          unrealizedPnlUsd: null,
          averageBuyPriceUsd: 0.01,
          averageSellPriceUsd: 1.12,
          totalBuyCount: 1,
          totalSellCount: 25,
          totalBuyTokenAmount: 3856,
          totalSellTokenAmount: 1000000,
          totalBuyUsd: 40,
          totalSellUsd: 1120490,
        },
      ],
      transfers: {
        items: [
          {
            id: "xf_staged",
            blockNumber: 310000,
            blockTimestampMs: 1_764_700_000_000,
            blockTimestampIso: "2026-12-02T12:00:00Z",
            txHash: "sig_xf_staged",
            direction: "in",
            tokenAddress: "MintStagedDemo",
            amount: 996144,
            amountRaw: "996144000000",
            decimals: 6,
            fromAddress: "DevDeployer5BHdu",
            toAddress: wallet,
            counterpartyAddress: "DevDeployer5BHdu",
            name: "StagedWhale",
            symbol: "STGD",
          },
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      trades: {
        items: [
          {
            id: "t_b1",
            poolAddress: "PoolPump",
            poolDex: "pump-fun",
            blockNumber: 310010,
            blockTimestampMs: 1_764_700_010_000,
            blockTimestampIso: "2026-12-02T12:00:10Z",
            txHash: "sig_b1",
            txFromAddress: wallet,
            kind: "buy",
            fromTokenAddress: SOL,
            toTokenAddress: "MintStagedDemo",
            fromTokenAmount: 0.2,
            toTokenAmount: 3856,
            priceFromUsd: 200,
            priceToUsd: 0.01,
            volumeUsd: 40,
            isAnomalous: false,
          },
          {
            id: "t_s1",
            poolAddress: "PoolPump",
            poolDex: "pump-fun",
            blockNumber: 310025,
            blockTimestampMs: 1_764_700_014_200,
            blockTimestampIso: "2026-12-02T12:00:14Z",
            txHash: "sig_s1",
            txFromAddress: wallet,
            kind: "sell",
            fromTokenAddress: "MintStagedDemo",
            toTokenAddress: SOL,
            fromTokenAmount: 1000000,
            toTokenAmount: 5602,
            priceFromUsd: 1.12,
            priceToUsd: 200,
            volumeUsd: 1120490,
            isAnomalous: true,
          },
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      tokenInfoByMint: {
        MintStagedDemo: {
          tokenAddress: "MintStagedDemo",
          name: "StagedWhale",
          symbol: "STGD",
          developerAddress: "DevDeployer5BHdu",
          developerHoldingPercentage: 18,
          launchpadDetails: null,
          gtVerified: false,
          isNsfw: false,
        },
      },
      launchpadsDetected: ["pump-fun", "letsbonk-fun", "meteora-dbc"],
      apiCallsMade: 7,
      citations: [],
    };
  }

  const holdMs = kind === "sniper" ? 3200 : 48500;
  return {
    walletAddress: wallet,
    network: "solana",
    fetchedAtIso: "2026-12-03T12:00:00Z",
    totalValueUsd: 18500,
    totalRealizedPnlUsd: kind === "sniper" ? 84200 : 42850,
    totalUnrealizedPnlUsd: 0,
    balances: [],
    tokenPnl: [
      {
        network: "solana",
        tokenAddress: "MintOrganicDemo",
        name: "OrganicCoin",
        symbol: "ORGC",
        decimals: 6,
        realizedPnlUsd: kind === "sniper" ? 84200 : 42850,
        unrealizedPnlUsd: null,
        averageBuyPriceUsd: 0.1,
        averageSellPriceUsd: 0.3,
        totalBuyCount: 3,
        totalSellCount: 3,
        totalBuyTokenAmount: 200000,
        totalSellTokenAmount: 200000,
        totalBuyUsd: 20000,
        totalSellUsd: 62850,
      },
    ],
    transfers: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
    trades: {
      items: [
        {
          id: "org_b1",
          poolAddress: "PoolOrg",
          poolDex: "meteora-dbc",
          blockNumber: 320000,
          blockTimestampMs: 1_764_700_000_000,
          blockTimestampIso: "2026-12-02T12:00:00Z",
          txHash: "sig_org_b1",
          txFromAddress: wallet,
          kind: "buy",
          fromTokenAddress: SOL,
          toTokenAddress: "MintOrganicDemo",
          fromTokenAmount: 100,
          toTokenAmount: 200000,
          priceFromUsd: 200,
          priceToUsd: 0.1,
          volumeUsd: 20000,
          isAnomalous: false,
        },
        {
          id: "org_s1",
          poolAddress: "PoolOrg",
          poolDex: "meteora-dbc",
          blockNumber: 320100,
          blockTimestampMs: 1_764_700_000_000 + holdMs,
          blockTimestampIso: "2026-12-02T12:00:48Z",
          txHash: "sig_org_s1",
          txFromAddress: wallet,
          kind: "sell",
          fromTokenAddress: "MintOrganicDemo",
          toTokenAddress: SOL,
          fromTokenAmount: 200000,
          toTokenAmount: 314.25,
          priceFromUsd: 0.314,
          priceToUsd: 200,
          volumeUsd: 62850,
          isAnomalous: false,
        },
      ],
      pagesFetched: 1,
      truncated: false,
      nextCursor: null,
    },
    tokenInfoByMint: {},
    launchpadsDetected: ["meteora-dbc"],
    apiCallsMade: 6,
    citations: [],
  };
}

async function main(): Promise<void> {
  const wallets = {
    staged: "DEhkPX1111111111111111111111111111111116QKJ",
    sniper: "Sn1pEr2222222222222222222222222222222229Mev",
    organic: "0rgTrd3333333333333333333333333333333337Vch",
  };

  const server = createVouchaMcpServer({
    auditor: async (addr) => {
      if (addr === wallets.staged) return evaluateDualGate(makeDemoData("staged", addr));
      if (addr === wallets.sniper) return evaluateDualGate(makeDemoData("sniper", addr));
      return evaluateDualGate(makeDemoData("organic", addr));
    },
  });

  const client = new Client({ name: "voucha-copy-gate-bot-demo", version: "0.1.0" });
  const [cTransport, sTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(sTransport), client.connect(cTransport)]);

  const bot = new VouchaCopyGateBot({ mcpClient: client, botCopyLatencySec: 5 });

  const signals: CopyTradeSignal[] = [
    {
      signalId: "sig-001",
      walletAddress: wallets.staged,
      tokenMint: "MintPump1",
      tokenSymbol: "STGD",
      side: "buy",
      amountSol: 2.0,
      sourcePlatform: "fomo.family",
    },
    {
      signalId: "sig-002",
      walletAddress: wallets.sniper,
      tokenMint: "MintSniper2",
      tokenSymbol: "MEV",
      side: "buy",
      amountSol: 1.5,
      sourcePlatform: "telegram",
    },
    {
      signalId: "sig-003",
      walletAddress: wallets.organic,
      tokenMint: "MintOrganic3",
      tokenSymbol: "ORGC",
      side: "buy",
      amountSol: 1.0,
      sourcePlatform: "fomo.family",
    },
  ];

  console.log("=== Voucha Autonomous Copy-Trade Gate Bot (MCP Live Demo) ===");
  for (const sig of signals) {
    const decision = await bot.evaluateSignal(sig);
    console.log(
      `[${decision.allowed ? "ALLOW" : "BLOCK"}] ${sig.signalId} (${sig.sourcePlatform}) | ${sig.walletAddress.slice(0, 8)}... | verdict=${decision.verdict} | ORPR=${(decision.organicProfitRatio * 100).toFixed(1)}% | CW=${decision.medianCopyWindowSec ?? "N/A"}s | flags=[${decision.flags.join(",")}]`,
    );
  }

  await client.close();
  await server.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
