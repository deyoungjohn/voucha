import Link from "next/link";
import { ExternalShell } from "@/components/ExternalShell";
import { LandingPipelineStage, QuickAuditJumpForm } from "@/components/LandingPipeline";

const ECOSYSTEM_STRIP = [
  "pump-fun",
  "pumpswap",
  "letsbonk-fun",
  "meteora-dbc",
  "raydium-launchlab",
  "bags-fm",
  "boop-fun",
  "moonshot",
  "heaven",
  "fomo.family",
];

const SNAPSHOT_CARDS = [
  {
    name: "Oracle Dev",
    verdict: "STAGED_PNL_REFUSE",
    tone: "badge-block",
    headline: "$1,120,450",
    organic: "$4,320",
    meta: "0.4% ORPR",
  },
  {
    name: "solorganic.sol",
    verdict: "VERIFIED_COPYABLE",
    tone: "badge-allow",
    headline: "$42,850",
    organic: "$42,850",
    meta: "48.5s window",
  },
  {
    name: "flashmev.sol",
    verdict: "ORGANIC_BUT_UNCOPYABLE",
    tone: "badge-warn",
    headline: "$84,200",
    organic: "$84,200",
    meta: "3.2s sniper",
  },
  {
    name: "bagsalpha.sol",
    verdict: "VERIFIED_COPYABLE",
    tone: "badge-allow",
    headline: "$68,420",
    organic: "$66,910",
    meta: "64.0s window",
  },
  {
    name: "pumpwash.sol",
    verdict: "STAGED_PNL_REFUSE",
    tone: "badge-block",
    headline: "$485,200",
    organic: "$11,840",
    meta: "Wash loop",
  },
];

const CAPABILITY_CHIPS = [
  "ORPR Accounting",
  "Copy-Window Gate",
  "DEV_HANDOFF Detection",
  "3-Block Wash Filter",
  "Screenshot Vision",
  ".sol SNS Identity",
  "Solana Memo v1 Proofs",
  "Solana Memo Receipts",
  "Actions & Blinks",
  "MCP Server",
  "x402 $0.01 USDC",
  "Jupiter Bounded Quotes",
];

const FAQS = [
  {
    q: "How does Voucha detect staged or transfer-seeded PnL?",
    a: "For every profitable token in CoinGecko's Solana wallet PnL breakdown, Voucha computes Q_unfunded = max(0, Q_sold - Q_bought), inspects cursor-paginated SPL transfers, excludes verified bonding-curve PDAs via Solana RPC, and flags direct developer_address handoffs.",
  },
  {
    q: "Why are 100% organic snipers still blocked by the copy-trade gate?",
    a: "Even when a wallet's profit is 100% organic, a 3-second MEV sniper exits before any retail trader or copy-trade bot can mirror the entry. Voucha requires a median copy window of at least 3x your configured copy latency (default 15s).",
  },
  {
    q: "How does Screenshot-to-Audit verification work?",
    a: "Upload any PnL card from Axiom, Photon, BullX, Trojan, GMGN, or fomo.family. The browser compresses it to WebP, our server Vision LLM extracts the claimed token and PnL into editable chips, and Voucha reconciles it against live CoinGecko Solana history.",
  },
  {
    q: "How do you prevent false positives on pre-graduation bonding curves?",
    a: "When a token is bought on a bonding curve and sold after graduating onto Raydium, Meteora, or PumpSwap, transfers show an inbound SPL transfer from a program vault. Voucha runs a lightweight Solana RPC getAccountInfo check to exclude verified bonding-curve PDAs.",
  },
  {
    q: "How do autonomous copy-trade bots pay via Solana x402?",
    a: "When X402_ENABLED=true, GET /api/v1/gate/{wallet} responds with HTTP 402 Payment Required requesting 10,000 atomic USDC ($0.01 USDC on Solana). The bot attaches its signed X-PAYMENT header, receives a fail-closed ALLOW/BLOCK verdict, and routes verified trades to Jupiter.",
  },
  {
    q: "Which Solana launchpads are supported?",
    a: "Voucha supports all 20 live-verified CoinGecko-indexed Solana launchpads including Pump.fun, PumpSwap, letsbonk.fun, Raydium LaunchLab, Meteora DBC, Boop.fun, Bags.fm, Moonshot, Moonit, Heaven, and 10 creator/agent launchpads—plus full compatibility with fomo.family wallets.",
  },
];

export default function LandingPage() {
  return (
    <ExternalShell activePath="/" hideFooter>
      {/* SECTION 1: Hero (Nomu asymmetric 2-column split on hairline grid) */}
      <section className="nomu-hero">
        <div className="container hero-grid">
          <div>
            <div className="nomu-eyebrow-pill">
              <span className="status-dot" style={{ background: "var(--verified)" }} />
              <span>CoinGecko API × Superteam Long Tail Hackathon</span>
            </div>
            <h1 className="hero-title">
              Verify Solana PnL
              <br />
              <span className="nomu-accent-text">before you copy.</span>
            </h1>
            <p className="hero-lead">
              Grounded copy-trading agent: CoinGecko onchain PnL → deterministic provenance gate
              → bounded Solana execution with Memo v1 proofs.
            </p>
            <div className="hero-cta-row">
              <Link href="/app" className="btn btn-primary btn-lg">
                Start auditing
              </Link>
              <Link href="/user-guide" className="btn btn-lg">
                Read user guide
              </Link>
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "13px",
                color: "var(--ink-secondary)",
              }}
            >
              <span className="status-dot" style={{ background: "var(--verified)" }} />
              <span>20 CoinGecko-indexed Solana launchpads live</span>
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
                <span style={{ fontWeight: 500, fontSize: "13.5px" }}>Naruza</span>
                <span className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                  6kbwsK...8322
                </span>
              </div>
              <span className="badge badge-allow">VERIFIED_COPYABLE</span>
            </div>
            <div style={{ padding: "20px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                  gap: "12px",
                  marginBottom: "16px",
                }}
              >
                <div className="kpi-card" style={{ padding: "12px 14px", minWidth: 0 }}>
                  <div className="kpi-label">Organic Profit Share</div>
                  <div
                    className="mono tabular"
                    style={{
                      fontSize: "clamp(15px, 4.2vw, 20px)",
                      fontWeight: 500,
                      color: "#4ade80",
                      overflowWrap: "anywhere",
                    }}
                  >
                    86.8% ORPR
                  </div>
                </div>
                <div
                  className="kpi-card"
                  style={{ padding: "12px 14px", minWidth: 0, borderColor: "var(--verified-border)" }}
                >
                  <div className="kpi-label" style={{ color: "#4ade80" }}>
                    Median Copy Window
                  </div>
                  <div
                    className="mono tabular"
                    style={{
                      fontSize: "clamp(15px, 4.2vw, 20px)",
                      fontWeight: 500,
                      color: "#4ade80",
                      overflowWrap: "anywhere",
                    }}
                  >
                    2,832s (ALLOW)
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
                  <span>Organic Profit Ratio: 0.39%</span>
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
                  1,000,000 BAIT received directly from developer{" "}
                  <span className="mono">4t7dHZ...5BHdu</span> before DEX sale.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: Centered Announcement / Proof Banner */}
      <section className="nomu-banner-wrap">
        <div className="container">
          <div className="nomu-announcement-bar">
            <div>
              <div style={{ fontSize: "18px", fontWeight: 600, marginBottom: "4px" }}>
                <span style={{ color: "#f87171" }}>74%</span> of headline Pump.fun top-trader
                profit is staged
              </div>
              <div style={{ fontSize: "13.5px", color: "var(--ink-secondary)" }}>
                Only 26% of headline gains came from real open-market trading—the rest was
                transfer-seeded supply, LP manipulation, or wash loops.
              </div>
            </div>
            <Link href="/app" className="btn btn-contrast btn-sm">
              Inspect live audits
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 3: Interactive 6-Step Forensic Pipeline Stage */}
      <section className="nomu-centered-section">
        <div className="container">
          <div className="nomu-centered-head">
            <h2 className="section-h2">
              Meet your forensic verifier
              <br />
              <span className="nomu-accent-text">that exposes staged profit</span>
            </h2>
          </div>

          <LandingPipelineStage />

          <div style={{ textAlign: "center", marginTop: "28px" }}>
            <Link href="/app" className="btn btn-primary">
              Start auditing a wallet
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 4: Ecosystem Strip + Audit Snapshot Cards + Big Metrics */}
      <section className="nomu-centered-section">
        <div className="container">
          <div className="nomu-centered-head">
            <h2 className="section-h2">
              Built for copy-traders, bots, and
              <br />
              Solana launchpad ecosystems.
            </h2>
          </div>

          <div className="nomu-logo-strip">
            {ECOSYSTEM_STRIP.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>

          <div className="nomu-showcase-strip">
            {SNAPSHOT_CARDS.map((card) => (
              <Link href="/app" key={card.name} className="nomu-mini-card">
                <div>
                  <div style={{ fontWeight: 500, fontSize: "14px", marginBottom: "8px" }}>
                    {card.name}
                  </div>
                  <span className={`badge ${card.tone}`}>{card.verdict}</span>
                </div>
                <div>
                  <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
                    Headline -&gt; Organic
                  </div>
                  <div className="mono tabular" style={{ fontSize: "13px", fontWeight: 500 }}>
                    {card.headline} -&gt; {card.organic}
                  </div>
                  <div className="mono" style={{ fontSize: "11.5px", color: "var(--ink-secondary)", marginTop: "4px" }}>
                    {card.meta}
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <div className="nomu-big-stats">
            <div>
              <div className="nomu-big-stat-val">20</div>
              <div className="nomu-big-stat-label">Verified CoinGecko Solana launchpads</div>
            </div>
            <div>
              <div className="nomu-big-stat-val">$0.01</div>
              <div className="nomu-big-stat-label">USDC per autonomous x402 audit</div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "center", gap: "12px", flexWrap: "wrap" }}>
            <Link href="/app" className="btn btn-primary">
              Launch Audit Terminal
            </Link>
            <Link href="/docs" className="btn">
              Read technical docs
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 5: 4-Row Alternating Feature Zig-Zag */}
      <section className="nomu-zigzag-section">
        <div className="container">
          {/* Row 1: Text Left, Visual Right */}
          <div className="nomu-zigzag-row">
            <div className="nomu-zigzag-text">
              <h2 className="section-h2">Go beyond headline PnL.</h2>
              <p className="panel-p">
                Reconcile every profitable token across CoinGecko&apos;s four Solana wallet
                endpoints instead of trusting unverified leaderboard screenshots.
              </p>
              <div className="nomu-check-grid">
                <div className="nomu-check-item">
                  <span>Transfer Provenance</span>
                  <span className="badge badge-allow">Live</span>
                </div>
                <div className="nomu-check-item">
                  <span>Screenshot Vision</span>
                  <span className="badge badge-allow">Live</span>
                </div>
                <div className="nomu-check-item">
                  <span>Solana PDA Verdicts</span>
                  <span className="badge badge-allow">Live</span>
                </div>
                <div className="nomu-check-item">
                  <span>.sol SNS Identity</span>
                  <span className="badge badge-allow">Live</span>
                </div>
              </div>
            </div>

            <div className="nomu-zigzag-visual panel">
              <div className="panel-heading">
                <span>Deterministic Verdict Tiers</span>
                <span className="meta-kv">Fail-closed gate</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div className="flag-card" style={{ borderLeft: "3px solid var(--verified)" }}>
                  <div className="flag-header">
                    <span className="badge badge-allow">VERIFIED_COPYABLE</span>
                    <span className="meta-kv">GATE: ALLOW</span>
                  </div>
                  <div className="flag-desc">
                    ORPR &ge; 80%, zero DEV_HANDOFF, &lt;5% anomalous volume, CW &ge; 15s.
                  </div>
                </div>
                <div className="flag-card" style={{ borderLeft: "3px solid var(--warning)" }}>
                  <div className="flag-header">
                    <span className="badge badge-warn">ORGANIC_BUT_UNCOPYABLE</span>
                    <span className="meta-kv">GATE: BLOCK</span>
                  </div>
                  <div className="flag-desc">
                    Real organic profit, but sub-15s MEV sniper exit window cannot be copied.
                  </div>
                </div>
                <div className="flag-card" style={{ borderLeft: "3px solid var(--refuse)" }}>
                  <div className="flag-header">
                    <span className="badge badge-block">STAGED_PNL_REFUSE</span>
                    <span className="meta-kv">GATE: BLOCK</span>
                  </div>
                  <div className="flag-desc">
                    ORPR &lt; 40%, direct developer handoff, or 3-block wash-trading loop.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Visual Left, Text Right */}
          <div className="nomu-zigzag-row nomu-zigzag-reverse">
            <div className="nomu-zigzag-text">
              <h2 className="section-h2">Find copyable alpha fast.</h2>
              <p className="panel-p">
                Voucha excludes verified bonding-curve PDAs so real early buyers aren&apos;t
                falsely penalized, while exposing shared SOL gas-funding clusters and 3-second
                sniper bots before you allocate capital.
              </p>
            </div>

            <div className="nomu-zigzag-visual panel">
              <div className="panel-heading">
                <span>Dual-Gate Reconciliation Math</span>
                <span className="meta-kv">Zero LLM guesswork</span>
              </div>
              <div className="code-block" style={{ marginBottom: 0 }}>
{`Q_unfunded(i)  = max(0, Q_sold_dex(i) - Q_bought_dex(i))
Q_seeded(i)    = max(0, Q_unfunded(i) - Q_curve_pda_excluded(i))
PnL_organic(i) = max(0, RealizedPnL(i) - PnL_seeded(i) - PnL_wash(i))
ORPR           = sum(PnL_organic(i)) / max(1, sum(RealizedPnL(i)))
CW_median      = median(first_sell_ts - first_buy_ts)`}
              </div>
            </div>
          </div>

          {/* Row 3: Text Left, Visual Right */}
          <div className="nomu-zigzag-row">
            <div className="nomu-zigzag-text">
              <h2 className="section-h2">Get a live open leaderboard out of the box.</h2>
              <p className="panel-p">
                Track copyable smart money in Voucha Verified and hold influencers accountable in
                Gated / Low Organic—complete with launchpad filters and permanent onchain hashes.
              </p>
              <div style={{ marginTop: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
                <span style={{ fontSize: "13.5px", color: "var(--ink-body)" }}>
                  Two-sided accountability feed
                </span>
                <span className="badge badge-allow">Live</span>
              </div>
            </div>

            <div className="nomu-zigzag-visual panel" style={{ padding: 0, overflow: "hidden" }}>
              <div
                style={{
                  padding: "12px 16px",
                  borderBottom: "1px solid var(--border)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: "13px", fontWeight: 500 }}>Two-Sided Leaderboard</span>
                <span className="meta-kv">GET /api/v1/leaderboard</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Trader</th>
                      <th className="num-col">Organic PnL</th>
                      <th className="num-col">ORPR</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ fontWeight: 500 }}>bagsalpha.sol</td>
                      <td className="num-col" style={{ color: "#4ade80" }}>$66,910</td>
                      <td className="num-col">97.8%</td>
                      <td><span className="badge badge-allow">COPYABLE</span></td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 500 }}>solorganic.sol</td>
                      <td className="num-col" style={{ color: "#4ade80" }}>$42,850</td>
                      <td className="num-col">100.0%</td>
                      <td><span className="badge badge-allow">COPYABLE</span></td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 500 }}>Oracle Dev</td>
                      <td className="num-col" style={{ color: "#f87171" }}>$4,320</td>
                      <td className="num-col">0.4%</td>
                      <td><span className="badge badge-block">DEV_HANDOFF</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Row 4: Visual Left (Human Blink + Agent x402 Checkout), Text Right */}
          <div className="nomu-zigzag-row nomu-zigzag-reverse">
            <div className="nomu-zigzag-text">
              <h2 className="section-h2">Verify wallets directly for humans and agents.</h2>
              <p className="panel-p">
                Share one-click Solana Action Blinks on X and fomo.family Clans, or let
                autonomous copy-trade bots settle $0.01 USDC via Solana x402 before executing
                bounded Jupiter swaps.
              </p>
              <div style={{ marginTop: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
                <span className="badge badge-indigo">x402 ready</span>
                <span className="badge badge-neutral">MCP native</span>
              </div>
            </div>

            <div className="nomu-zigzag-visual nomu-split-visual">
              <div className="panel panel-elevated" style={{ padding: "14px" }}>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "8px" }}>
                  Human Blink Card
                </div>
                <div style={{ fontWeight: 500, fontSize: "14px", marginBottom: "4px" }}>
                  solorganic.sol
                </div>
                <div className="mono" style={{ fontSize: "12px", color: "#4ade80", marginBottom: "12px" }}>
                  VERIFIED_COPYABLE (100% ORPR)
                </div>
                <Link
                  href="/app"
                  className="btn btn-primary btn-sm"
                  style={{ width: "100%", marginBottom: "8px" }}
                >
                  Anchor Verdict Onchain
                </Link>
                <div className="meta-kv" style={{ textAlign: "center", display: "block" }}>
                  Solana Memo + PDA Verified
                </div>
              </div>

              <div className="panel" style={{ padding: "14px", background: "var(--bg)" }}>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "8px" }}>
                  Agent x402 Gate
                </div>
                <div className="code-block" style={{ marginBottom: 0, fontSize: "11px" }}>
{`> GET /api/v1/gate/0rgTrd...
< 402 Payment Required
  10000 atomic USDC ($0.01)
> X-PAYMENT: <solana_usdc_sig>
< 200 OK · GATE: ALLOW
> Jupiter Quote: 0.05 SOL cap`}
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "center", gap: "12px", flexWrap: "wrap" }}>
            <Link href="/app" className="btn btn-primary">
              Start auditing
            </Link>
            <Link href="/docs" className="btn">
              Read API docs
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 6: Mission / Thesis Card */}
      <section className="nomu-centered-section">
        <div className="container">
          <div className="nomu-mission-card">
            <div>
              <div className="nomu-eyebrow-pill" style={{ marginBottom: "16px" }}>
                <span>Powered by CoinGecko Solana Suite</span>
              </div>
              <h2 className="section-h2" style={{ marginBottom: "16px" }}>
                Our opportunity is to{" "}
                <span className="nomu-accent-text">make PnL verifiable.</span>
              </h2>
              <p className="panel-p" style={{ marginBottom: "12px" }}>
                Social trading turned anonymous Solana wallets into one-tap copy targets, while
                staged transfers and wash loops quietly turned retail followers into exit
                liquidity.
              </p>
              <p className="panel-p" style={{ marginBottom: "12px" }}>
                Voucha turns raw wallet history into deterministic provenance math, composable
                Solana PDAs, and machine-verifiable copy-trade gates—so every claim can be
                proven onchain in seconds.
              </p>
              <QuickAuditJumpForm
                placeholder="Paste a Solana wallet to audit now..."
                buttonLabel="Audit"
              />
            </div>

            <div className="panel panel-elevated">
              <div className="panel-heading">
                <span>Composable Solana Account Schema</span>
                <span className="meta-kv">117 bytes Borsh</span>
              </div>
              <div className="code-block" style={{ marginBottom: "14px" }}>
{`pub struct VouchaVerdictAccount {
  pub audited_wallet: Pubkey,
  pub verdict: u8,           // 3 = VERIFIED_COPYABLE
  pub orpr_bps: u16,         // 0..10000
  pub median_copy_window_sec: u32,
  pub flags_bitmask: u16,
  pub evidence_hash: [u8; 32],
  pub ttl_secs: u32,         // 86400s fail-closed
}`}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <span className="badge badge-neutral">CoinGecko API</span>
                <span className="badge badge-neutral">Solana PDA</span>
                <span className="badge badge-indigo">MCP Server</span>
                <span className="badge badge-indigo">x402 USDC</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 7: Frequently Asked Questions */}
      <section className="nomu-centered-section">
        <div className="container">
          <div className="nomu-faq-list">
            <h2 className="section-h2" style={{ marginBottom: "20px" }}>
              Frequently Asked Questions
            </h2>
            {FAQS.map((item) => (
              <details key={item.q} className="nomu-faq-item">
                <summary>{item.q}</summary>
                <div className="nomu-faq-answer">{item.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 8: Pre-Footer Closing Banner */}
      <section className="nomu-centered-section" style={{ borderBottom: "none" }}>
        <div className="container" style={{ textAlign: "center" }}>
          <h2 className="section-h2" style={{ marginBottom: "24px" }}>
            You pick the strategy.{" "}
            <span className="nomu-accent-text">We verify the wallet.</span>
          </h2>
          <div className="nomu-closing-cloud">
            {CAPABILITY_CHIPS.map((chip) => (
              <span key={chip} className="chip">
                {chip}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "center", gap: "12px", flexWrap: "wrap" }}>
            <Link href="/app" className="btn btn-primary">
              Launch Audit Terminal
            </Link>
            <Link href="/user-guide" className="btn">
              Read User Guide
            </Link>
          </div>
        </div>
      </section>

      {/* SECTION 9: Nomu-Style Full-Width Rounded Brand Footer Card (Linear #5e6ad2) */}
      <footer className="nomu-footer-wrap">
        <div className="container">
          <div className="nomu-footer-card">
            <div className="nomu-footer-top">
              <Link
                href="/"
                className="logo-tile"
                aria-label="Voucha Home"
                style={{ background: "rgba(8, 9, 10, 0.25)", borderColor: "rgba(255,255,255,0.25)" }}
              >
                <img src="/voucha.svg" alt="Voucha" />
              </Link>
              <div>
                <div style={{ fontSize: "14px", color: "rgba(255,255,255,0.88)", marginBottom: "4px" }}>
                  Paste any Solana wallet address to run a deterministic Dual-Gate audit.
                </div>
                <QuickAuditJumpForm
                  placeholder="Enter a Solana wallet address..."
                  buttonLabel="Start auditing"
                  variant="contrast"
                />
              </div>
            </div>

            <div className="nomu-footer-cols">
              <div>
                <div className="nomu-footer-col-title">Product</div>
                <ul className="nomu-footer-col-list">
                  <li><Link href="/app">Audit Terminal</Link></li>
                  <li><Link href="/app">Two-Sided Leaderboard</Link></li>
                  <li><Link href="/app">Screenshot Verifier</Link></li>
                </ul>
              </div>
              <div>
                <div className="nomu-footer-col-title">Resources</div>
                <ul className="nomu-footer-col-list">
                  <li><Link href="/user-guide">User Guide</Link></li>
                  <li><Link href="/docs">Technical Docs</Link></li>
                  <li><Link href="/docs#dual-gate-math">Dual-Gate Formulas</Link></li>
                </ul>
              </div>
              <div>
                <div className="nomu-footer-col-title">Protocols</div>
                <ul className="nomu-footer-col-list">
                  <li><Link href="/docs#mcp">MCP Server</Link></li>
                  <li><Link href="/docs#blinks">Solana Blinks</Link></li>
                  <li><Link href="/docs#x402">Solana x402 Gate</Link></li>
                </ul>
              </div>
              <div>
                <div className="nomu-footer-col-title">Endpoints</div>
                <ul className="nomu-footer-col-list">
                  <li><a href="/actions.json" target="_blank" rel="noreferrer">actions.json</a></li>
                  <li><a href="/api/v1/leaderboard" target="_blank" rel="noreferrer">/api/v1/leaderboard</a></li>
                  <li>
                    <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                      CoinGecko API
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="nomu-footer-meta">
            <span>© 2026 Voucha · Long Tail: a CoinGecko API Hackathon on Solana</span>
            <span>
              Market &amp; wallet data powered by{" "}
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                CoinGecko API
              </a>
            </span>
          </div>
        </div>
      </footer>
    </ExternalShell>
  );
}
