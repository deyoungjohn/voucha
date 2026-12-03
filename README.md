# Voucha

Autonomous Solana smart-money veracity agent and copy-trade gate across CoinGecko-indexed Solana launchpads—separating organic, copyable DEX profit from transfer-seeded supply, wash loops, and uncopyable snipers.

Built for **Long Tail: a CoinGecko API Hackathon on Solana** (AI Agents with CoinGecko Data track).

## Architecture

```text
voucha/
├── packages/
│   ├── core/            # CoinGecko Solana wallet client, RPC fallback, Dual-Gate Engine (ORPR + Copy-Window)
│   ├── solana/          # Solana Memo attestations, Actions/Blinks payloads, x402 USDC payment gate
│   └── mcp/             # Grounded Voucha MCP server for autonomous trading agents
└── apps/
    ├── web/             # Next.js wallet-audit UI & /api/actions/voucha/[wallet] Blink endpoint
    └── copy-gate-bot/   # Reference autonomous copy-trade filter bot (MCP + x402)
```

## How CoinGecko API Is Used
- `GET /onchain/wallets/{address}/balances` & `/pnl`: Headline holdings and realized/unrealized PnL per token.
- `GET /onchain/networks/solana/wallets/{address}/transfers`: Cursor-paginated SPL transfer provenance to isolate transfer-seeded supply.
- `GET /onchain/networks/solana/wallets/{address}/trades?include_anomalous=true`: Anomalous/wash-trade detection and trade timestamps for copy-window latency calculation.
- `GET /onchain/networks/solana/tokens/{address}/info`: Creator (`developer_address`) and launchpad graduation attribution.

## How Solana Is Used
- **Solana Memo Attestations:** Compact SHA-256 verdict receipt anchored onchain.
- **Solana Actions / Blinks:** Shareable wallet verification card for X, Telegram, and `fomo.family` Clans.
- **Solana x402 Gate:** Pay-per-audit USDC micropayment gate for autonomous copy-trade bots.
- **Solana RPC Fallback:** Program PDA verification (to avoid false positives on bonding-curve graduations) and oldest native SOL funding-source checks.

## Local Setup

```bash
cp .env.example .env
npm install
npm run typecheck
npm test
npm run build
```

*Data powered by [CoinGecko API](https://www.coingecko.com/en/api).*
