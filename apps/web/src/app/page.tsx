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
              Verify real Solana PnL before you copy a single trade.
            </h1>
            <p className="hero-lead">
              74% of headline profit on Solana meme leaderboards comes from off-market token
              transfers, developer handoffs, or wash loops. Voucha reconciles CoinGecko&apos;s
              four Solana wallet endpoints, verifies viral PnL screenshots, resolves{" "}
              <span className="mono">.sol</span> identities, and anchors composable verdicts
              onchain.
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

          <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div
              style={{
                padding: "12px 16px",
                background: "var(--elevated)",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontWeight: 500, fontSize: "13.5px" }}>kolwhale.sol</span>
                <span className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  DEhkPX...6QKJ
                </span>
              </div>
              <span className="badge badge-block">STAGED_PNL_REFUSE</span>
            </div>

            <div style={{ padding: "20px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "12px",
                  marginBottom: "16px",
                }}
              >
                <div className="kpi-card" style={{ padding: "12px 14px" }}>
                  <div className="kpi-label">Headline Realized PnL</div>
                  <div
                    className="mono tabular"
                    style={{
                      fontSize: "20px",
                      fontWeight: 500,
                      textDecoration: "line-through",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    $1,120,450.00
                  </div>
                </div>
                <div
                  className="kpi-card"
                  style={{ padding: "12px 14px", borderColor: "var(--refuse-border)" }}
                >
                  <div className="kpi-label" style={{ color: "#f87171" }}>
                    Verified Organic PnL
                  </div>
                  <div
                    className="mono tabular"
                    style={{ fontSize: "20px", fontWeight: 500, color: "#f87171" }}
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
                  }}
                >
                  <span>PnL Provenance Split (0.39% Organic)</span>
                  <span className="mono tabular" style={{ color: "#fbbf24" }}>
                    Copy Window: 4.2s
                  </span>
                </div>
                <div className="provenance-bar">
                  <div style={{ width: "2%", background: "var(--verified)" }} />
                  <div style={{ width: "98%", background: "var(--refuse)" }} />
                </div>
              </div>

              <div className="flag-card">
                <div className="flag-header">
                  <span className="flag-title">DEV_HANDOFF (BAIT)</span>
                  <span className="meta-kv">100% unfunded sell</span>
                </div>
                <div className="flag-desc">
                  1,000,000 BAIT transferred directly from developer{" "}
                  <span className="mono">4t7dHZ...5BHdu</span> before DEX sale.
                </div>
              </div>

              <div className="flag-card">
                <div className="flag-header">
                  <span className="flag-title flag-title-warn">UNCOPYABLE_SNIPER</span>
                  <span className="meta-kv">4.2s &lt; 15.0s min</span>
                </div>
                <div className="flag-desc">
                  Median hold window is shorter than 3x retail copy-trade latency.
                </div>
              </div>
            </div>

            <div
              style={{
                padding: "12px 20px",
                background: "var(--elevated)",
                borderTop: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                fontSize: "12.5px",
                color: "var(--ink-secondary)",
              }}
            >
              <span>Solana PDA + Memo Hash Anchored</span>
              <Link href="/app" style={{ color: "var(--accent)", fontWeight: 500 }}>
                Open Audit Terminal
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="container">
          <h2 className="section-h2">Five-Layer Solana Veracity Stack</h2>
          <p className="section-lead">
            From viral PnL screenshot verification to composable Solana PDA verdicts and
            x402-gated Jupiter copy-trade execution.
          </p>
          <div className="feature-grid">
            <div className="panel">
              <h3 className="panel-h3">1. Dual-Gate Provenance &amp; Copy-Window</h3>
              <p className="panel-p">
                Reconciles DEX trades against cursor-paginated SPL transfers, excludes verified
                bonding-curve PDAs, flags developer handoffs and 3-block wash loops, and blocks
                sub-15s snipers.
              </p>
            </div>
            <div className="panel">
              <h3 className="panel-h3">2. Screenshot-to-Audit &amp; Two-Sided Leaderboard</h3>
              <p className="panel-p">
                Upload any Axiom, Photon, BullX, Trojan, GMGN, or fomo.family PnL card for
                structured vision extraction, editable claim chips, and instant open leaderboard
                ranking.
              </p>
            </div>
            <div className="panel">
              <h3 className="panel-h3">3. Composable PDA, Blinks &amp; x402 Jupiter Bot</h3>
              <p className="panel-p">
                Writes deterministic <code>VouchaVerdictAccount</code> PDAs readable by any
                Solana program, shares verification Blinks, and gates bounded Jupiter mirror
                swaps via $0.01 USDC x402.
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
            full compatibility with wallets routing through fomo.family, Raydium, and Meteora.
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
            className="panel panel-elevated"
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
                Audit a wallet, upload a PnL card, or browse the live leaderboard
              </h2>
              <p className="panel-p" style={{ maxWidth: "58ch" }}>
                Inspect showcase and live CoinGecko Solana wallets in the Audit Terminal, or
                connect your autonomous trading bot via MCP and Solana x402.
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
