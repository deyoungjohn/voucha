import { describe, expect, it } from "vitest";
import { detectWashLoops, evaluateDualGate } from "../src/dual-gate.js";
import type {
  NormalizedTokenPnl,
  NormalizedTrade,
  NormalizedTransfer,
  WalletForensicData,
} from "../src/types/coingecko.js";

const SOL_MINT = "So11111111111111111111111111111111111111112";

function makeBaseData(overrides: Partial<WalletForensicData> = {}): WalletForensicData {
  return {
    walletAddress: "WalletTarget1111111111111111111111111111111",
    network: "solana",
    fetchedAtIso: "2026-12-03T12:00:00Z",
    totalValueUsd: 5000,
    totalRealizedPnlUsd: 10000,
    totalUnrealizedPnlUsd: 0,
    balances: [],
    tokenPnl: [],
    transfers: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
    trades: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
    tokenInfoByMint: {},
    launchpadsDetected: ["pump-fun"],
    apiCallsMade: 6,
    citations: [
      {
        endpoint: "/onchain/wallets/WalletTarget/pnl?networks=solana",
        fetchedAtIso: "2026-12-03T12:00:00Z",
        sha256: "a".repeat(64),
        cached: false,
      },
    ],
    ...overrides,
  };
}

function makeTokenPnl(overrides: Partial<NormalizedTokenPnl> = {}): NormalizedTokenPnl {
  return {
    network: "solana",
    tokenAddress: "MintAlpha111",
    name: "Alpha",
    symbol: "ALPHA",
    decimals: 6,
    realizedPnlUsd: 10000,
    unrealizedPnlUsd: null,
    averageBuyPriceUsd: 0.1,
    averageSellPriceUsd: 0.2,
    totalBuyCount: 2,
    totalSellCount: 2,
    totalBuyTokenAmount: 100000,
    totalSellTokenAmount: 100000,
    totalBuyUsd: 10000,
    totalSellUsd: 20000,
    ...overrides,
  };
}

function makeTrade(overrides: Partial<NormalizedTrade> = {}): NormalizedTrade {
  return {
    id: "tr_1",
    poolAddress: "Pool1",
    poolDex: "pump-fun",
    blockNumber: 300000,
    blockTimestampMs: Date.parse("2026-12-02T12:00:00Z"),
    blockTimestampIso: "2026-12-02T12:00:00Z",
    txHash: "sig_1",
    txFromAddress: "WalletTarget1111111111111111111111111111111",
    kind: "buy",
    fromTokenAddress: SOL_MINT,
    toTokenAddress: "MintAlpha111",
    fromTokenAmount: 50,
    toTokenAmount: 100000,
    priceFromUsd: 200,
    priceToUsd: 0.1,
    volumeUsd: 10000,
    isAnomalous: false,
    ...overrides,
  };
}

function makeInboundTransfer(overrides: Partial<NormalizedTransfer> = {}): NormalizedTransfer {
  return {
    id: "xf_1",
    blockNumber: 299990,
    blockTimestampMs: Date.parse("2026-12-02T11:55:00Z"),
    blockTimestampIso: "2026-12-02T11:55:00Z",
    txHash: "sig_xf_1",
    direction: "in",
    tokenAddress: "MintAlpha111",
    amount: 95000,
    amountRaw: "95000000000",
    decimals: 6,
    fromAddress: "DevWallet999",
    toAddress: "WalletTarget1111111111111111111111111111111",
    counterpartyAddress: "DevWallet999",
    name: "Alpha",
    symbol: "ALPHA",
    ...overrides,
  };
}

describe("Dual-Gate Reconciliation Engine", () => {
  it("classifies a clean organic trader with >=15s copy window as VERIFIED_COPYABLE (ALLOW)", () => {
    const data = makeBaseData({
      tokenPnl: [makeTokenPnl()],
      trades: {
        items: [
          makeTrade({
            id: "buy1",
            kind: "buy",
            blockNumber: 300000,
            blockTimestampMs: Date.parse("2026-12-02T12:00:00Z"),
          }),
          makeTrade({
            id: "sell1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 20000,
            blockNumber: 300120,
            blockTimestampMs: Date.parse("2026-12-02T12:01:00Z"), // 60s hold
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data, { auditTimestampIso: "2026-12-03T12:00:00Z" });
    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.copy_trade_gate).toBe("ALLOW");
    expect(result.organic_profit_ratio).toBe(1);
    expect(result.median_copy_window_sec).toBe(60);
    expect(result.flags).toHaveLength(0);
    expect(result.evidence_merkle_root).toMatch(/^0x[a-f0-9]{64}$/);
  });

  it("classifies an organic 4.2s sniper as ORGANIC_BUT_UNCOPYABLE (BLOCK)", () => {
    const data = makeBaseData({
      tokenPnl: [makeTokenPnl()],
      trades: {
        items: [
          makeTrade({
            id: "buy1",
            kind: "buy",
            blockNumber: 300000,
            blockTimestampMs: 1_764_700_000_000,
          }),
          makeTrade({
            id: "sell1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 20000,
            blockNumber: 300010, // >3 blocks so not a wash loop, just fast sniper
            blockTimestampMs: 1_764_700_004_200, // 4.2s later
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("ORGANIC_BUT_UNCOPYABLE");
    expect(result.copy_trade_gate).toBe("BLOCK");
    expect(result.organic_profit_ratio).toBe(1);
    expect(result.median_copy_window_sec).toBe(4.2);
    expect(result.flags.some((f) => f.code === "UNCOPYABLE_SNIPER")).toBe(true);
  });

  it("collapses transfer-seeded DEV_HANDOFF whale to STAGED_PNL_REFUSE (BLOCK)", () => {
    const data = makeBaseData({
      totalRealizedPnlUsd: 100000,
      tokenPnl: [
        makeTokenPnl({
          realizedPnlUsd: 100000,
          totalBuyTokenAmount: 5000,
          totalSellTokenAmount: 100000, // 95% unfunded!
        }),
      ],
      transfers: {
        items: [makeInboundTransfer({ amount: 95000, fromAddress: "DevWallet999" })],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      tokenInfoByMint: {
        MintAlpha111: {
          tokenAddress: "MintAlpha111",
          name: "Alpha",
          symbol: "ALPHA",
          developerAddress: "DevWallet999",
          developerHoldingPercentage: 12,
          launchpadDetails: null,
          gtVerified: false,
          isNsfw: false,
        },
      },
      trades: {
        items: [
          makeTrade({ id: "buy1", kind: "buy", blockNumber: 300000, blockTimestampMs: 100000 }),
          makeTrade({
            id: "sell1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            blockNumber: 300100,
            blockTimestampMs: 160000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("STAGED_PNL_REFUSE");
    expect(result.copy_trade_gate).toBe("BLOCK");
    expect(result.organic_profit_ratio).toBe(0.05);
    expect(result.organic_realized_pnl_usd).toBe(5000);
    expect(result.flags.some((f) => f.code === "DEV_HANDOFF")).toBe(true);
    const seededFlag = result.flags.find((f) => f.code === "TRANSFER_SEEDED_SUPPLY");
    expect(seededFlag?.code).toBe("TRANSFER_SEEDED_SUPPLY");
    if (seededFlag?.code === "TRANSFER_SEEDED_SUPPLY") {
      expect(seededFlag.matches_developer_address).toBe(true);
      expect(seededFlag.unfunded_sell_pct).toBe(95);
    }
  });

  it("excludes verified bonding-curve program PDA transfers from TRANSFER_SEEDED_SUPPLY", () => {
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          realizedPnlUsd: 10000,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 100000, // bought on pre-grad curve, sold after graduation
        }),
      ],
      transfers: {
        items: [
          makeInboundTransfer({
            amount: 100000,
            fromAddress: "PumpCurveVaultPda",
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      trades: {
        items: [
          makeTrade({ id: "buy1", kind: "buy", blockNumber: 300000, blockTimestampMs: 100000 }),
          makeTrade({
            id: "sell1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            blockNumber: 300100,
            blockTimestampMs: 160000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data, {
      senderClassifications: {
        PumpCurveVaultPda: {
          address: "PumpCurveVaultPda",
          exists: true,
          ownerProgram: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
          executable: false,
          isBondingCurveProgramVault: true,
          matchedLaunchpad: "pump-fun",
          isSystemWallet: false,
        },
      },
    });

    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.organic_profit_ratio).toBe(1);
    expect(result.token_breakdowns[0].curve_pda_excluded_amount).toBe(100000);
    expect(result.flags.some((f) => f.code === "TRANSFER_SEEDED_SUPPLY")).toBe(false);
  });

  it("classifies 60% organic wallet (non-dev peer transfer) as MIXED_PROVENANCE", () => {
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          realizedPnlUsd: 10000,
          totalBuyTokenAmount: 60000,
          totalSellTokenAmount: 100000, // 40% unfunded from non-dev peer
        }),
      ],
      transfers: {
        items: [makeInboundTransfer({ amount: 40000, fromAddress: "FriendColdWallet" })],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      trades: {
        items: [
          makeTrade({ id: "buy1", kind: "buy", blockNumber: 300000, blockTimestampMs: 100000 }),
          makeTrade({
            id: "sell1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            blockNumber: 300100,
            blockTimestampMs: 160000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("MIXED_PROVENANCE");
    expect(result.copy_trade_gate).toBe("BLOCK");
    expect(result.organic_profit_ratio).toBe(0.6);
  });

  it("detects 3-block near-identical wash loops and rejects wallet as STAGED_PNL_REFUSE", () => {
    const trades: NormalizedTrade[] = [
      makeTrade({
        id: "w_buy",
        kind: "buy",
        toTokenAddress: "MintAlpha111",
        toTokenAmount: 50000,
        volumeUsd: 5000,
        blockNumber: 300000,
        blockTimestampMs: 100000,
      }),
      makeTrade({
        id: "w_sell",
        kind: "sell",
        fromTokenAddress: "MintAlpha111",
        toTokenAddress: SOL_MINT,
        fromTokenAmount: 49500, // within 1% of 50000
        volumeUsd: 5000,
        blockNumber: 300002, // 2 blocks later (<= 3)
        blockTimestampMs: 101000,
      }),
    ];

    const wash = detectWashLoops(trades);
    expect(wash.washPairCount).toBe(1);
    expect(wash.washVolumeUsd).toBe(10000);

    const data = makeBaseData({
      tokenPnl: [makeTokenPnl({ realizedPnlUsd: 5000 })],
      trades: { items: trades, pagesFetched: 1, truncated: false, nextCursor: null },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("STAGED_PNL_REFUSE");
    expect(result.flags.some((f) => f.code === "WASH_LOOP_DETECTED")).toBe(true);
    expect(result.organic_profit_ratio).toBe(0);
  });

  it("emits HISTORICAL_PNL_OUTSIDE_WINDOW and TRUNCATED_HISTORY when applicable", () => {
    const data = makeBaseData({
      tokenPnl: [makeTokenPnl({ realizedPnlUsd: 5000 })],
      transfers: { items: [], pagesFetched: 3, truncated: true, nextCursor: "cur_next" },
      trades: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
    });

    const result = evaluateDualGate(data);
    expect(result.median_copy_window_sec).toBeNull();
    expect(result.verdict).toBe("MIXED_PROVENANCE"); // cannot grant VERIFIED_COPYABLE without trade window verification
    expect(result.flags.some((f) => f.code === "HISTORICAL_PNL_OUTSIDE_WINDOW")).toBe(true);
    expect(result.flags.some((f) => f.code === "TRUNCATED_HISTORY")).toBe(true);
  });

  it("does not downgrade a high-volume organic trader to STAGED_PNL_REFUSE for a single tiny rapid scalp", () => {
    const data = makeBaseData({
      totalRealizedPnlUsd: 50000,
      tokenPnl: [
        makeTokenPnl({
          tokenAddress: "MintOrganicMain",
          symbol: "ORG",
          realizedPnlUsd: 49900,
          totalBuyTokenAmount: 100000,
          totalSellTokenAmount: 100000,
        }),
        makeTokenPnl({
          tokenAddress: "MintTinyScalp",
          symbol: "SCALP",
          realizedPnlUsd: 100,
          totalBuyTokenAmount: 500,
          totalSellTokenAmount: 500,
        }),
      ],
      trades: {
        items: [
          // Large organic trade: $100,000 volume, 60s hold
          makeTrade({
            id: "org-buy",
            kind: "buy",
            toTokenAddress: "MintOrganicMain",
            toTokenAmount: 100000,
            volumeUsd: 50000,
            blockNumber: 300000,
            blockTimestampMs: 100000,
          }),
          makeTrade({
            id: "org-sell",
            kind: "sell",
            fromTokenAddress: "MintOrganicMain",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            volumeUsd: 50000,
            blockNumber: 300150,
            blockTimestampMs: 160000,
          }),
          // Single tiny 1-block scalp: $200 volume (~0.2% of total volume)
          makeTrade({
            id: "scalp-buy",
            kind: "buy",
            toTokenAddress: "MintTinyScalp",
            toTokenAmount: 500,
            volumeUsd: 100,
            blockNumber: 300500,
            blockTimestampMs: 200000,
          }),
          makeTrade({
            id: "scalp-sell",
            kind: "sell",
            fromTokenAddress: "MintTinyScalp",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 500,
            volumeUsd: 100,
            blockNumber: 300501,
            blockTimestampMs: 200500,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.flags.some((f) => f.code === "WASH_LOOP_DETECTED")).toBe(true);
    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.copy_trade_gate).toBe("ALLOW");
    expect(result.organic_profit_ratio).toBeGreaterThan(0.99);
  });

  it("classifies low-activity and holder wallets as neutral INSUFFICIENT_ACTIVITY instead of fake PnL", () => {
    const emptyHolder = evaluateDualGate({
      walletAddress: "HolderWallet1111111111111111111111111111111",
      network: "solana",
      fetchedAtIso: "2026-12-08T00:00:00Z",
      totalValueUsd: 500,
      totalRealizedPnlUsd: 0,
      totalUnrealizedPnlUsd: 0,
      balances: [],
      tokenPnl: [],
      transfers: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
      trades: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
      tokenInfoByMint: {},
      launchpadsDetected: [],
      apiCallsMade: 3,
      citations: [],
    });
    expect(emptyHolder.verdict).toBe("INSUFFICIENT_ACTIVITY");
    expect(emptyHolder.copy_trade_gate).toBe("BLOCK");

    const casualHolder = evaluateDualGate({
      walletAddress: "CasualWallet2222222222222222222222222222222",
      network: "solana",
      fetchedAtIso: "2026-12-08T00:00:00Z",
      totalValueUsd: 1200,
      totalRealizedPnlUsd: 960.39,
      totalUnrealizedPnlUsd: 0,
      balances: [],
      tokenPnl: [
        {
          network: "solana",
          tokenAddress: "MintSolSwap",
          name: "Wrapped",
          symbol: "WSOL",
          decimals: 9,
          realizedPnlUsd: 960.39,
          unrealizedPnlUsd: null,
          averageBuyPriceUsd: 120,
          averageSellPriceUsd: 180,
          totalBuyCount: 1,
          totalSellCount: 1,
          totalBuyTokenAmount: 10,
          totalSellTokenAmount: 10,
          totalBuyUsd: 1200,
          totalSellUsd: 2160.39,
        },
      ],
      transfers: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
      trades: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
      tokenInfoByMint: {},
      launchpadsDetected: [],
      apiCallsMade: 3,
      citations: [],
    });
    expect(casualHolder.verdict).toBe("INSUFFICIENT_ACTIVITY");
    expect(casualHolder.copy_trade_gate).toBe("BLOCK");
  });

  it("excludes stablecoins, SOL, and LSTs from token PnL and TRANSFER_SEEDED_SUPPLY", () => {
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          tokenAddress: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
          name: "Tether USD",
          symbol: "USDT",
          realizedPnlUsd: 4_000_000,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 4_000_000,
        }),
        makeTokenPnl({
          tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          name: "USD Coin",
          symbol: "USDC",
          realizedPnlUsd: 500_000,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 500_000,
        }),
        makeTokenPnl({
          tokenAddress: "MintAlpha111",
          symbol: "ALPHA",
          realizedPnlUsd: 10000,
          totalBuyTokenAmount: 100000,
          totalSellTokenAmount: 100000,
        }),
      ],
      transfers: {
        items: [
          makeInboundTransfer({
            id: "xf_usdt",
            tokenAddress: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
            symbol: "USDT",
            amount: 4_000_000,
            fromAddress: "CexHotWallet111",
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      trades: {
        items: [
          makeTrade({ id: "b1", kind: "buy", blockNumber: 300000, blockTimestampMs: 1_764_700_000_000 }),
          makeTrade({
            id: "s1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 20000,
            blockNumber: 300120,
            blockTimestampMs: 1_764_700_060_000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.token_breakdowns).toHaveLength(1);
    expect(result.token_breakdowns[0].symbol).toBe("ALPHA");
    expect(result.headline_realized_pnl_usd).toBe(10000);
    expect(result.flags.some((f) => f.code === "TRANSFER_SEEDED_SUPPLY")).toBe(false);
  });

  it("does not flag pre-window carried inventory (sold > bought with zero inbound transfers)", () => {
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          tokenAddress: "MintCarried111",
          symbol: "CARRY",
          realizedPnlUsd: 15000,
          totalBuyTokenAmount: 20000,
          totalSellTokenAmount: 100000, // 80k bought before the 30-day window
        }),
      ],
      transfers: { items: [], pagesFetched: 1, truncated: false, nextCursor: null },
      trades: {
        items: [
          makeTrade({
            id: "b1",
            kind: "buy",
            toTokenAddress: "MintCarried111",
            blockNumber: 300000,
            blockTimestampMs: 1_764_700_000_000,
          }),
          makeTrade({
            id: "s1",
            kind: "sell",
            fromTokenAddress: "MintCarried111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 20000,
            blockNumber: 300150,
            blockTimestampMs: 1_764_700_090_000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.organic_profit_ratio).toBe(1);
    expect(result.flags.some((f) => f.code === "TRANSFER_SEEDED_SUPPLY")).toBe(false);
  });

  it("excludes inbound transfers from same-funder / self-owned sibling wallets", () => {
    const siblingWallet = "SiblingWallet777777777777777777777777777777";
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          tokenAddress: "MintAlpha111",
          realizedPnlUsd: 25000,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 100000,
        }),
      ],
      transfers: {
        items: [
          // Bidirectional USDC movement proves siblingWallet is trader's own wallet
          makeInboundTransfer({
            id: "xf_usdc_in",
            direction: "in",
            tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            symbol: "USDC",
            amount: 5000,
            fromAddress: siblingWallet,
          }),
          makeInboundTransfer({
            id: "xf_usdc_out",
            direction: "out",
            tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
            symbol: "USDC",
            amount: 5000,
            fromAddress: "WalletTarget1111111111111111111111111111111",
            toAddress: siblingWallet,
          }),
          makeInboundTransfer({
            id: "xf_token_from_sibling",
            direction: "in",
            tokenAddress: "MintAlpha111",
            amount: 100000,
            fromAddress: siblingWallet,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
      trades: {
        items: [
          makeTrade({ id: "b1", kind: "buy", blockNumber: 300000, blockTimestampMs: 1_764_700_000_000 }),
          makeTrade({
            id: "s1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 25000,
            blockNumber: 300200,
            blockTimestampMs: 1_764_700_120_000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.verdict).toBe("VERIFIED_COPYABLE");
    expect(result.organic_profit_ratio).toBe(1);
    expect(result.flags.some((f) => f.code === "TRANSFER_SEEDED_SUPPLY")).toBe(false);
  });

  it("suppresses non-dev TRANSFER_SEEDED_SUPPLY when transfer/trade history is truncated", () => {
    const data = makeBaseData({
      tokenPnl: [
        makeTokenPnl({
          tokenAddress: "MintAlpha111",
          realizedPnlUsd: 20000,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 100000,
        }),
      ],
      transfers: {
        items: [makeInboundTransfer({ amount: 100000, fromAddress: "SomeOtherWallet111" })],
        pagesFetched: 5,
        truncated: true,
        nextCursor: "cursor_next",
      },
      trades: {
        items: [
          makeTrade({ id: "b1", kind: "buy", blockNumber: 300000, blockTimestampMs: 1_764_700_000_000 }),
          makeTrade({
            id: "s1",
            kind: "sell",
            fromTokenAddress: "MintAlpha111",
            toTokenAddress: SOL_MINT,
            fromTokenAmount: 100000,
            toTokenAmount: 100,
            volumeUsd: 20000,
            blockNumber: 300150,
            blockTimestampMs: 1_764_700_090_000,
          }),
        ],
        pagesFetched: 1,
        truncated: false,
        nextCursor: null,
      },
    });

    const result = evaluateDualGate(data);
    expect(result.flags.some((f) => f.code === "TRUNCATED_HISTORY")).toBe(true);
    expect(result.flags.some((f) => f.code === "TRANSFER_SEEDED_SUPPLY")).toBe(false);
  });
});
