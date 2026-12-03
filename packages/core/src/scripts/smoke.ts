import {
  CoinGeckoSolanaClient,
  SolanaRpcFallbackClient,
  auditSolanaWallet,
} from "../index.js";

/**
 * Live end-to-end smoke test for Voucha Phase 1 + Phase 2 (Dual-Gate Audit).
 * Usage:
 *   COINGECKO_API_KEY=... npm --workspace=@voucha/core run smoke -- <solana_wallet_address>
 */
async function main(): Promise<void> {
  const wallet = process.argv[2];
  const apiKey = process.env.COINGECKO_API_KEY;
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";

  if (!wallet) {
    console.error("Usage: npm --workspace=@voucha/core run smoke -- <solana_wallet_address>");
    process.exit(1);
  }
  if (!apiKey) {
    console.error("Missing COINGECKO_API_KEY environment variable.");
    process.exit(1);
  }

  const coingecko = new CoinGeckoSolanaClient({ apiKey });
  const solanaRpc = new SolanaRpcFallbackClient({ rpcUrl });

  const start = Date.now();
  const audit = await auditSolanaWallet(wallet, { coingecko, solanaRpc });
  const elapsedMs = Date.now() - start;

  console.log(JSON.stringify({ elapsedMs, ...audit }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
