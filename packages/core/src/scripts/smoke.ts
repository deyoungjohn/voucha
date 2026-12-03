import { CoinGeckoSolanaClient, SolanaRpcFallbackClient } from "../index.js";

/**
 * Live smoke test for Phase 1 forensic data layer.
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

  const cg = new CoinGeckoSolanaClient({ apiKey });
  const rpc = new SolanaRpcFallbackClient({ rpcUrl });

  const start = Date.now();
  const [forensic, funding] = await Promise.all([
    cg.fetchWalletForensicData(wallet),
    rpc.getOldestSolFundingSource(wallet, { maxPages: 2 }),
  ]);
  const elapsedMs = Date.now() - start;

  console.log(
    JSON.stringify(
      {
        wallet: forensic.walletAddress,
        elapsedMs,
        apiCallsMade: forensic.apiCallsMade,
        totalValueUsd: forensic.totalValueUsd,
        totalRealizedPnlUsd: forensic.totalRealizedPnlUsd,
        totalUnrealizedPnlUsd: forensic.totalUnrealizedPnlUsd,
        balancesCount: forensic.balances.length,
        tokenPnlCount: forensic.tokenPnl.length,
        transfersCount: forensic.transfers.items.length,
        transfersTruncated: forensic.transfers.truncated,
        tradesCount: forensic.trades.items.length,
        tradesTruncated: forensic.trades.truncated,
        anomalousTradesCount: forensic.trades.items.filter((t) => t.isAnomalous).length,
        launchpadsDetected: forensic.launchpadsDetected,
        tokenInfoResolved: Object.keys(forensic.tokenInfoByMint).length,
        oldestSolFunding: funding,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
