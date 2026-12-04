import { ExternalShell } from "@/components/ExternalShell";

export default function DocsPage() {
  return (
    <ExternalShell activePath="/docs">
      <div className="container docs-layout">
        <aside className="docs-toc" aria-label="Documentation sections">
          <div className="docs-toc-label">Reference</div>
          <a href="#architecture">Architecture</a>
          <a href="#dual-gate-math">Dual-Gate Math</a>
          <a href="#rest-api">REST API &amp; x402</a>
          <a href="#mcp">MCP Server</a>
          <a href="#blinks">Solana Actions &amp; Blinks</a>
          <a href="#memo">Memo Receipt Spec</a>
        </aside>

        <article className="docs-article">
          <h1>Documentation</h1>
          <p className="docs-intro">
            Technical reference for Voucha&apos;s deterministic Dual-Gate engine, CoinGecko
            Solana wallet ingestion pipeline, MCP server tools, Solana Memo attestations,
            Actions/Blinks, and Solana x402 USDC payment gate.
          </p>

          <h2 id="architecture">CoinGecko &amp; Solana RPC Pipeline</h2>
          <p>
            Each wallet audit makes 6–10 CoinGecko Pro/Analyst API calls (cached for 5 minutes)
            plus lightweight Solana JSON-RPC fallback checks:
          </p>
          <ul>
            <li>
              <code>GET /onchain/wallets/&#123;address&#125;/balances?networks=solana</code> —
              current holdings with <code>balance_raw / 10^decimals</code> fallback.
            </li>
            <li>
              <code>GET /onchain/wallets/&#123;address&#125;/pnl?networks=solana</code> — realized
              and unrealized PnL broken down by token.
            </li>
            <li>
              <code>GET /onchain/networks/solana/wallets/&#123;address&#125;/transfers</code> —
              cursor-paginated SPL transfers (default 30-day window, capped at 3 pages).
            </li>
            <li>
              <code>GET /onchain/networks/solana/wallets/&#123;address&#125;/trades?include_anomalous=true</code>{" "}
              — DEX swaps with CoinGecko&apos;s <code>is_anomalous</code> flag and timestamps.
            </li>
            <li>
              <code>GET /onchain/networks/solana/tokens/&#123;mint&#125;/info</code> — creator
              attribution (<code>developer_address</code>) and <code>launchpad_details</code>.
            </li>
            <li>
              <strong>Solana RPC Fallback:</strong> <code>getAccountInfo</code> excludes verified
              bonding-curve program PDAs from transfer-seeded supply;{" "}
              <code>getSignaturesForAddress</code> + <code>getTransaction</code> resolves the
              oldest native SOL gas-funding source.
            </li>
          </ul>

          <h2 id="dual-gate-math">Dual-Gate Reconciliation Formulas</h2>
          <div className="code-block">
{`Q_unfunded(i)  = max(0, Q_sold_dex(i) - Q_bought_dex(i))
Q_seeded(i)    = max(0, Q_unfunded(i) - Q_curve_pda_excluded(i))
PnL_seeded(i)  = RealizedPnL(i) * min(1, Q_seeded(i) / Q_sold_dex(i))
PnL_organic(i) = max(0, RealizedPnL(i) - PnL_seeded(i) - PnL_anomalous_wash(i))
ORPR           = sum(PnL_organic(i)) / max(1, sum(RealizedPnL(i)))
CW_median      = median(first_sell_ts - first_buy_ts) across last 20 winners`}
          </div>

          <h2 id="rest-api">REST Audit Endpoint &amp; Solana x402 Gate</h2>
          <p>
            Call <code>GET /api/audit/&#123;wallet&#125;?latency=5</code>. When{" "}
            <code>X402_ENABLED=true</code>, unauthenticated requests receive HTTP{" "}
            <code>402 Payment Required</code> with a base64 <code>X-Payment-Required</code>{" "}
            challenge requesting <code>10000</code> atomic USDC units (<code>$0.01 USDC</code>).
          </p>
          <div className="code-block">
{`curl -s "https://your-host/api/audit/DEhkPX1111111111111111111111111111111116QKJ?latency=5" \\
  -H "X-PAYMENT: <base64_x402_solana_usdc_payload>"`}
          </div>

          <h2 id="mcp">Voucha MCP Server (@voucha/mcp)</h2>
          <p>
            Run the stdio MCP server (<code>voucha-mcp</code>) with{" "}
            <code>COINGECKO_API_KEY</code> to expose three deterministic tools to Claude Desktop,
            Cursor, or autonomous trading agents:
          </p>
          <ul>
            <li>
              <code>voucha_audit_wallet</code> — Full Dual-Gate audit JSON, grounded Markdown
              report with SHA-256 CoinGecko citations, and Memo receipt string.
            </li>
            <li>
              <code>voucha_check_copy_gate</code> — Compact <code>ALLOW</code>/<code>BLOCK</code>{" "}
              decision payload for copy-trade filter bots.
            </li>
            <li>
              <code>voucha_verify_attestation</code> — Recomputes the canonical SHA-256 Evidence
              Merkle Root and validates an onchain Solana Memo string against an audit payload.
            </li>
          </ul>

          <h2 id="blinks">Solana Actions &amp; Blinks (v2.2.1)</h2>
          <div className="code-block">
{`GET  /actions.json                         -> Discovery rules manifest
GET  /api/actions/voucha/{wallet}          -> Blink card metadata (Headline vs Organic PnL)
POST /api/actions/voucha/{wallet}          -> Unsigned base64 Solana Memo tx for { account }`}
          </div>

          <h2 id="memo">Canonical Solana Memo Receipt Format</h2>
          <p>
            Anchored via Solana Memo Program{" "}
            <code>MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr</code>:
          </p>
          <div className="code-block">
{`voucha:v1|<wallet>|<orpr>|<median_cw_sec|null>|<verdict>|<audit_timestamp>|<evidence_merkle_root>|<sha256_prefix_16>`}
          </div>
        </article>
      </div>
    </ExternalShell>
  );
}
