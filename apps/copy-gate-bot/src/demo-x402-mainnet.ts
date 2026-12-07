import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  USDC_MINTS,
  deriveAssociatedTokenAddress,
  encodeX402PaymentHeader,
  sendSplUsdcPayment,
} from "@voucha/solana";
import { fetchBoundedJupiterQuote } from "./jupiter.js";

const KEYPAIR_PATH =
  process.env.VOUCHA_AGENT_KEYPAIR_PATH ?? join(homedir(), ".voucha", "agent-wallet.json");
const BASE_URL = (process.env.VOUCHA_API_BASE_URL ?? "https://voucha.incepture.dev").replace(
  /\/+$/,
  "",
);
const MAINNET_RPC =
  process.env.SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const TARGET_WALLET =
  process.env.VOUCHA_DEMO_WALLET ?? "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk";

async function main(): Promise<void> {
  if (!existsSync(KEYPAIR_PATH)) {
    throw new Error(
      `Agent wallet not found at ${KEYPAIR_PATH}. Create it first:\n  npm run wallet:create --workspace=@voucha/copy-gate-bot`,
    );
  }

  const secret = JSON.parse(readFileSync(KEYPAIR_PATH, "utf8")) as number[];
  const payer = Keypair.fromSecretKey(Uint8Array.from(secret));
  const usdcMint = new PublicKey(USDC_MINTS["solana-mainnet"]);
  const connection = new Connection(MAINNET_RPC, "confirmed");

  const lamports = await connection.getBalance(payer.publicKey, "confirmed");
  let usdcAtomic = 0n;
  try {
    const ata = deriveAssociatedTokenAddress(payer.publicKey, usdcMint);
    const bal = await connection.getTokenAccountBalance(ata, "confirmed");
    usdcAtomic = BigInt(bal.value.amount);
  } catch {
    usdcAtomic = 0n;
  }

  console.log("=== Voucha Live Mainnet x402 Autonomous Agent Run ===");
  console.log(`Agent Wallet: ${payer.publicKey.toBase58()}`);
  console.log(
    `Balances:     ${(lamports / 1e9).toFixed(6)} SOL | ${(Number(usdcAtomic) / 1e6).toFixed(4)} USDC`,
  );

  if (lamports < 500_000 || usdcAtomic < 10_000n) {
    throw new Error(
      `Insufficient Mainnet funds on ${payer.publicKey.toBase58()}. Fund with >= 0.005 SOL and >= 0.01 USDC, then re-run.`,
    );
  }

  const gateUrl = `${BASE_URL}/api/v1/gate/${encodeURIComponent(TARGET_WALLET)}?latency=5&x402=mainnet`;
  console.log(`\n[1] Requesting gate (expecting HTTP 402): ${gateUrl}`);
  const initialRes = await fetch(gateUrl, { method: "GET" });

  if (initialRes.status !== 402) {
    const text = await initialRes.text();
    throw new Error(`Expected HTTP 402 challenge from ${gateUrl}, got ${initialRes.status}: ${text}`);
  }

  const challenge = (await initialRes.json()) as {
    accepts: Array<{
      network: "solana-mainnet" | "solana-devnet";
      payTo: string;
      asset: string;
      maxAmountRequired: string;
    }>;
  };
  const req = challenge.accepts[0];
  console.log(
    `[2] Received HTTP 402 challenge: ${(Number(req.maxAmountRequired) / 1e6).toFixed(2)} USDC (${req.network}) -> payTo ${req.payTo}`,
  );

  console.log(`[3] Signing & broadcasting real Mainnet SPL USDC transfer...`);
  const sent = await sendSplUsdcPayment({
    rpcUrl: MAINNET_RPC,
    payerKeypair: payer,
    payToAddress: req.payTo,
    mintAddress: req.asset,
    amountAtomic: BigInt(req.maxAmountRequired),
    decimals: 6,
    isMainnet: req.network === "solana-mainnet",
  });
  console.log(`    Confirmed Mainnet Tx: ${sent.explorerUrl}`);

  const paymentHeader = encodeX402PaymentHeader({
    x402Version: 1,
    scheme: "exact",
    network: req.network,
    payload: {
      signature: sent.signature,
      payer: payer.publicKey.toBase58(),
      amountAtomic: req.maxAmountRequired,
      mint: req.asset,
      payTo: req.payTo,
    },
  });

  console.log(`[4] Retrying gate with X-PAYMENT header for onchain RPC verification...`);
  const paidRes = await fetch(gateUrl, {
    method: "GET",
    headers: { "X-PAYMENT": paymentHeader },
  });
  const gateBody = (await paidRes.json()) as {
    verdict?: string;
    copy_trade_gate?: string;
    allow?: boolean;
    organic_profit_ratio?: number;
    median_copy_window_sec?: number | null;
    verdict_pda?: string | null;
    payment_mode?: string;
    error?: string;
  };

  if (!paidRes.ok) {
    throw new Error(`Paid x402 gate call failed (${paidRes.status}): ${JSON.stringify(gateBody)}`);
  }

  console.log(
    `[5] HTTP 200 (${gateBody.payment_mode}): ${gateBody.copy_trade_gate} | verdict=${gateBody.verdict} | ORPR=${((gateBody.organic_profit_ratio ?? 0) * 100).toFixed(1)}% | hold=${gateBody.median_copy_window_sec ?? "N/A"}s`,
  );
  if (gateBody.verdict_pda) {
    console.log(`    Verdict PDA: ${gateBody.verdict_pda}`);
  }

  if (gateBody.allow) {
    const quote = await fetchBoundedJupiterQuote({
      outputMint: USDC_MINTS["solana-mainnet"],
      requestedSol: 0.25,
      policy: { maxSolPerTrade: 0.05, maxSlippageBps: 150 },
    });
    console.log(
      `[6] Bounded Jupiter Quote: 0.05 SOL -> ${(Number(quote.outAmountAtomic) / 1e6).toFixed(4)} USDC (impact=${quote.priceImpactPct}%, routes=${quote.routeCount})`,
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
