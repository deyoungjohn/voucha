# Voucha

Solana wallet PnL provenance engine, screenshot claim verifier, and pre-trade copy-trade gate.

Voucha separates genuine, copyable Solana DEX profits from transfer-seeded supply, developer handoffs, wash loops, and sub-second snipers—providing deterministic verdicts for traders, bots, and onchain integrations.

## Architecture

```text
voucha/
├── packages/
│   ├── core/            # Wallet provenance client, RPC fallback, Dual-Gate Engine (ORPR + Copy-Window)
│   ├── solana/          # Solana Memo attestations, Actions/Blinks payloads, x402 USDC payment gate, Verdict PDA SDK
│   └── mcp/             # Grounded Voucha MCP server for autonomous trading agents
└── apps/
    ├── web/             # Next.js SaaS web app & /api/actions/voucha/[wallet] Blink endpoint
    └── copy-gate-bot/   # Reference copy-trade filter bot (MCP + REST + Jupiter quote gate)
```

## Capabilities
- **Dual-Gate Provenance Engine:** Computes Organic Realized Profit Ratio (ORPR) and median copy-window latency across Solana launchpads, flagging transfer-seeded supply, dev handoffs, anomalous swaps, and wash loops.
- **Screenshot-to-Audit Verification:** Reconciles uploaded trading PnL screenshots against onchain wallet history.
- **Two-Sided Open Leaderboard:** Persistent, background-refreshed index separating copyable organic traders from staged PnL wallets.
- **Solana Onchain Primitives:** Memo v1 receipts, 117-byte Verdict PDA schema, Solana Actions/Blinks v2.2.1, and x402 USDC micropayment gating.

## Local Setup

```bash
cp .env.example .env
npm install
npm run typecheck
npm test
npm run build
```
