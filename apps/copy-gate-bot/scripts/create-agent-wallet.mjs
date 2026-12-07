#!/usr/bin/env node
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { USDC_MINTS, deriveAssociatedTokenAddress } from "@voucha/solana";

const DEFAULT_PATH =
  process.env.VOUCHA_AGENT_KEYPAIR_PATH ?? join(homedir(), ".voucha", "agent-wallet.json");
const MAINNET_RPC =
  process.env.SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const USDC_MINT = new PublicKey(USDC_MINTS["solana-mainnet"]);

const args = new Set(process.argv.slice(2));
const force = args.has("--force");
const checkBalanceOnly = args.has("--balance");

function loadOrCreateKeypair() {
  if (existsSync(DEFAULT_PATH) && !force) {
    const secret = JSON.parse(readFileSync(DEFAULT_PATH, "utf8"));
    return { keypair: Keypair.fromSecretKey(Uint8Array.from(secret)), created: false };
  }
  if (checkBalanceOnly) {
    throw new Error(
      `No agent wallet found at ${DEFAULT_PATH}. Run: npm run wallet:create --workspace=@voucha/copy-gate-bot`,
    );
  }
  const keypair = Keypair.generate();
  mkdirSync(dirname(DEFAULT_PATH), { recursive: true, mode: 0o700 });
  writeFileSync(DEFAULT_PATH, JSON.stringify(Array.from(keypair.secretKey)), {
    mode: 0o600,
  });
  chmodSync(DEFAULT_PATH, 0o600);
  return { keypair, created: true };
}

async function main() {
  const { keypair, created } = loadOrCreateKeypair();
  const pubkey = keypair.publicKey;
  const usdcAta = deriveAssociatedTokenAddress(pubkey, USDC_MINT);

  console.log("=== Voucha Autonomous Agent Wallet (Solana Mainnet) ===");
  console.log(`Status:      ${created ? "CREATED NEW KEYPAIR (chmod 600)" : "LOADED EXISTING KEYPAIR"}`);
  console.log(`Keypair:     ${DEFAULT_PATH}`);
  console.log(`Public Key:  ${pubkey.toBase58()}`);
  console.log(`USDC ATA:    ${usdcAta.toBase58()}`);

  try {
    const connection = new Connection(MAINNET_RPC, "confirmed");
    const lamports = await connection.getBalance(pubkey, "confirmed");
    const sol = lamports / 1e9;
    let usdc = 0;
    try {
      const bal = await connection.getTokenAccountBalance(usdcAta, "confirmed");
      usdc = Number(bal.value.uiAmount ?? 0);
    } catch {
      usdc = 0;
    }
    console.log(`SOL Balance: ${sol.toFixed(6)} SOL`);
    console.log(`USDC Balance:${usdc.toFixed(4)} USDC (Mainnet)`);
    console.log("");
    if (sol < 0.002 || usdc < 0.01) {
      console.log("To run live Mainnet x402 ($0.01 USDC/audit), send to the Public Key above:");
      console.log("  • ~0.005 SOL  (tx fees + ATA rent)");
      console.log("  • 0.10 USDC   (funds 10 live paid Voucha audits)");
    } else {
      console.log("Ready! Run live Mainnet x402 audit:");
      console.log("  npm run demo:x402-mainnet --workspace=@voucha/copy-gate-bot");
    }
  } catch (err) {
    console.log(`(Could not query Mainnet RPC balance right now: ${err instanceof Error ? err.message : String(err)})`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
