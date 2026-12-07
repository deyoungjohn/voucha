import { VouchaCopyGateBot, type CopyTradeSignal } from "./gate-bot.js";
import { fetchBoundedJupiterQuote } from "./jupiter.js";
import { USDC_MINTS } from "@voucha/solana";

const BASE_URL = (process.env.VOUCHA_API_BASE_URL ?? "https://voucha.incepture.dev").replace(
  /\/+$/,
  "",
);
const USDC_MAINNET = USDC_MINTS["solana-mainnet"];
const REQUIRE_X402 = process.env.VOUCHA_X402_DEMO === "1";

const LIVE_SIGNALS: Array<{ label: string; signal: CopyTradeSignal }> = [
  {
    label: "Naruza (Verified Organic Trader)",
    signal: {
      signalId: "live-001",
      walletAddress: "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk",
      tokenMint: USDC_MAINNET,
      tokenSymbol: "USDC",
      side: "buy",
      amountSol: 0.25, // intentionally above 0.05 SOL policy cap to demonstrate bounded sizing
      sourcePlatform: "fomo.family",
    },
  },
  {
    label: "Cupsey (Mixed Provenance KOL)",
    signal: {
      signalId: "live-002",
      walletAddress: "suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK",
      tokenMint: USDC_MAINNET,
      tokenSymbol: "USDC",
      side: "buy",
      amountSol: 0.25,
      sourcePlatform: "telegram",
    },
  },
  {
    label: "Oracle Dev (Staged / Seeded PnL)",
    signal: {
      signalId: "live-003",
      walletAddress: "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H",
      tokenMint: USDC_MAINNET,
      tokenSymbol: "USDC",
      side: "buy",
      amountSol: 0.25,
      sourcePlatform: "twitter",
    },
  },
];

async function main(): Promise<void> {
  console.log("=== Voucha Closed-Loop Copy-Trade Bot (Live Mainnet Gate + Jupiter Quote) ===");
  console.log(`Target Gate API: ${BASE_URL}/api/v1/gate/[wallet]`);
  console.log(`x402 Mode: ${REQUIRE_X402 ? "enabled (?x402=1, $0.01 Devnet USDC)" : "free-tier"}`);
  console.log("");

  const bot = new VouchaCopyGateBot({
    httpBaseUrl: BASE_URL,
    botCopyLatencySec: 5,
    requireX402: REQUIRE_X402,
    buildX402Payment: async ({ network, payTo, mint, amountAtomic }) => ({
      x402Version: 1,
      scheme: "exact",
      network,
      payload: {
        signature: `5vouchaX402LiveDemo${Date.now()}`,
        payer: "VouchaCopyBotPayer11111111111111111111111111",
        amountAtomic,
        mint: mint || USDC_MINTS[network],
        payTo,
      },
    }),
  });

  for (const { label, signal } of LIVE_SIGNALS) {
    const decision = await bot.evaluateSignal(signal);
    const statusTag = decision.allowed ? "ALLOW" : "BLOCK";
    console.log(
      `[${statusTag}] ${label} (${signal.walletAddress.slice(0, 6)}...${signal.walletAddress.slice(-4)})`,
    );
    console.log(
      `  verdict=${decision.verdict} | ORPR=${(decision.organicProfitRatio * 100).toFixed(1)}% | hold=${decision.medianCopyWindowSec ?? "N/A"}s | payment=${decision.paymentMode ?? "free_tier"}${decision.x402Settled ? " (HTTP 402 -> settled)" : ""}`,
    );
    console.log(
      `  flags=[${decision.flags.join(", ") || "none"}] | merkle=${decision.evidenceMerkleRoot.slice(0, 18)}...`,
    );
    if (decision.verdictPda) {
      console.log(`  verdictPda=${decision.verdictPda}`);
    }

    if (decision.allowed) {
      const quote = await fetchBoundedJupiterQuote({
        outputMint: signal.tokenMint,
        requestedSol: signal.amountSol,
        policy: { maxSolPerTrade: 0.05, maxSlippageBps: 150 },
      });
      const outUsdc = (Number(quote.outAmountAtomic) / 1e6).toFixed(4);
      console.log(
        `  -> Jupiter Bounded Quote: requested=${signal.amountSol} SOL capped to ${quote.boundedSolAmount} SOL -> ${outUsdc} USDC (slippage<=${quote.slippageBps}bps, impact=${quote.priceImpactPct}%, routes=${quote.routeCount})`,
      );
    } else {
      console.log(
        `  -> Mirror trade REFUSED before routing (0 SOL risked; refusal anchored to merkle ${decision.evidenceMerkleRoot.slice(0, 18)}...)`,
      );
    }
    console.log("");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
