import Link from "next/link";
import { ExternalShell } from "@/components/ExternalShell";

const INDEXED_LAUNCHPADS = [
  "pump-fun",
  "pumpswap",
  "letsbonk-fun",
  "raydium-launchlab",
  "meteora-dbc",
  "boop-fun",
  "bags-fm",
  "moonshot",
  "moonit",
  "heaven",
  "daos-fun",
  "virtuals-solana",
  "clanker-solana",
  "stonkfun",
  "memefun",
  "wavebreak",
  "token-mill",
  "printr-v2",
  "easya-kickstart",
  "zora",
];

export default function LandingPage() {
  return (
    <ExternalShell activePath="/">
      <section className="hero-section">
        <div className="container hero-grid">
          <div>
            <h1 className="hero-title">
              Verify Solana wallet profit before you copy a single trade.
            </h1>
            <p className="hero-lead">
              74% of headline profit on Solana meme leaderboards comes from off-market token
              transfers, dev handoffs, or wash loops. Voucha reconciles CoinGecko&apos;s four
              Solana wallet endpoints to isolate organic, copyable DEX profit in seconds.
            </p>
            <div className="hero-cta-row">
              <Link href="/app" className="btn btn-primary btn-lg">
                Launch Audit Terminal
              </Link>
              <Link href="/user-guide" className="btn btn-lg">
                Read User Guide
              </Link>
            </div>
            <div className="hero-meta-row">
              <div>
                <div className="hero-stat-num tabular">20</div>
                <div className="hero-stat-label">CoinGecko-indexed Solana launchpads</div>
              </div>
              <div>
                <div className="hero-stat-num tabular">6–10 calls</div>
                <div className="hero-stat-label">Per deep wallet provenance audit</div>
              </div>
              <div>
                <div className="hero-stat-num tabular">$0.01 USDC</div>
                <div className="hero-stat-label">Solana x402 gate for copy-trade bots</div>
              </div>
            </div>
          </div>

          <div className="preview-card" aria-label="Sample forensic audit output">
            <div className="preview-card-bar">
              <span className="mono">DEhkPX11...6QKJ</span>
              <span className="badge badge-block">STAGED_PNL_REFUSE</span>
            </div>
            <div className="preview-card-body">
              <div className="preview-pnl-split">
                <div className="preview-pnl-cell">
                  <div className="kpi-label">Headline Realized PnL</div>
                  <div className="mono tabular" style={{ fontSize: "20px", fontWeight: 600 }}>
                    $1,120,450.00
                  </div>
                </div>
                <div className="preview-pnl-cell">
                  <div className="kpi-label" style={{ color: "var(--block-ink)" }}>
                    Verified Organic PnL
                  </div>
                  <div
                    className="mono tabular"
                    style={{ fontSize: "20px", fontWeight: 600, color: "var(--block-ink)" }}
                  >
                    $4,320.15
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: "16px" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "12px",
                    color: "var(--ink-secondary)",
                    marginBottom: "6px",
                  }}
                >
                  <span>Organic Profit Ratio (ORPR)</span>
                  <span className="mono tabular" style={{ color: "var(--ink)", fontWeight: 600 }}>
                    0.39% (Copy Window 4.2s)
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: "3%", background: "var(--block-solid)" }}
                  />
                </div>
              </div>

              <div className="flag-card">
                <div className="flag-header">
                  <span className="flag-title">DEV_HANDOFF (BAIT)</span>
                  <span className="meta-kv">100% unfunded sell</span>
                </div>
                <div className="flag-desc">
                  1,000,000 BAIT received directly from token developer{" "}
                  <span className="mono">4t7dHZ...5BHdu</span> before DEX sale.
                </div>
              </div>

              <div className="flag-card">
                <div className="flag-header">
                  <span className="flag-title flag-title-warn">UNCOPYABLE_SNIPER</span>
                  <span className="meta-kv">4.2s &lt; 15.0s min</span>
                </div>
                <div className="flag-desc">
                  Median hold window is shorter than 3x standard retail copy latency.
                </div>
              </div>
            </div>
            <div className="preview-card-foot">
              <span>Deterministic Dual-Gate Audit</span>
              <Link href="/app">Inspect in Audit Terminal</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="container">
          <h2 className="section-h2">Deterministic Dual-Gate Reconciliation</h2>
          <p className="section-lead">
            Every wallet passes two deterministic accounting gates backed by CoinGecko payload
            hashes—never LLM guesswork—before a copy-trade bot is allowed to mirror it.
          </p>
          <div className="feature-grid">
            <div className="card">
              <h3 className="card-h3">1. PnL Provenance Gate (ORPR)</h3>
              <p className="card-p">
                Reconciles DEX buy/sell quantities against cursor-paginated SPL transfers,
                excludes verified bonding-curve PDAs via Solana RPC, flags direct developer
                handoffs, and deducts CoinGecko anomalous trades and 3-block wash loops.
              </p>
            </div>
            <div className="card">
              <h3 className="card-h3">2. Copy-Window Latency Gate</h3>
              <p className="card-p">
                Measures median elapsed seconds between first buy and first sell across the last
                20 profitable positions. Even 100% organic MEV snipers are blocked if their median
                window falls below 3x your copy-trade execution latency.
              </p>
            </div>
            <div className="card">
              <h3 className="card-h3">3. Solana Memo, Blinks &amp; x402</h3>
              <p className="card-p">
                Hashes every audit into a SHA-256 Merkle root anchored via Solana Memo, generates
                shareable Blink cards for X and fomo.family Clans, and exposes a $0.01 USDC x402
                gate and MCP server for autonomous trading bots.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="container">
          <h2 className="section-h2">20 Live-Verified Solana Launchpads</h2>
          <p className="section-lead">
            Scoped strictly to CoinGecko&apos;s natively indexed Solana launchpad DEX IDs—plus
            full compatibility with wallets trading through fomo.family, Raydium, and Meteora.
          </p>
          <div className="launchpad-chips">
            {INDEXED_LAUNCHPADS.map((dex) => (
              <span key={dex} className="chip mono">
                {dex}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="container">
          <div
            className="card card-subtle"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "20px",
              padding: "28px 32px",
            }}
          >
            <div>
              <h2 className="section-h2" style={{ fontSize: "24px", marginBottom: "6px" }}>
                Inspect a wallet or connect your copy-trade bot
              </h2>
              <p className="card-p" style={{ maxWidth: "56ch" }}>
                Test the three built-in forensic showcase wallets immediately in the Audit
                Terminal, or wire your agent into the Voucha MCP server and Solana x402 API.
              </p>
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <Link href="/app" className="btn btn-primary">
                Open Audit Terminal
              </Link>
              <Link href="/docs" className="btn">
                Read API &amp; MCP Docs
              </Link>
            </div>
          </div>
        </div>
      </section>
    </ExternalShell>
  );
}
