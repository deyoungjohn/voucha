#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CoinGeckoSolanaClient, SolanaRpcFallbackClient } from "@voucha/core";
import { createVouchaMcpServer } from "./server.js";

async function main(): Promise<void> {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey) {
    console.error("Missing COINGECKO_API_KEY environment variable.");
    process.exit(1);
  }

  const coingecko = new CoinGeckoSolanaClient({
    apiKey,
    baseUrl: process.env.COINGECKO_API_BASE_URL,
  });

  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const solanaRpc = new SolanaRpcFallbackClient({ rpcUrl });

  const server = createVouchaMcpServer({ coingecko, solanaRpc });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error in voucha-mcp server:", err);
  process.exit(1);
});
