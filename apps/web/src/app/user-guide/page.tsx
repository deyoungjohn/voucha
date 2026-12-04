import Link from "next/link";
import { ExternalShell } from "@/components/ExternalShell";

export default function UserGuidePage() {
  return (
    <ExternalShell activePath="/user-guide">
      <div className="container docs-layout">
        <aside className="docs-toc" aria-label="User Guide sections">
          <div className="docs-toc-label">On this page</div>
          <a href="#quick-start">Quick Start</a>
          <a href="#verdict-tiers">Verdict Tiers</a>
          <a href="#forensic-flags">Forensic Flags</a>
          <a href="#copy-latency">Copy-Latency Calibration</a>
          <a href="#blinks-memo">Onchain Attestations &amp; Blinks</a>
        </aside>

        <article className="docs-article">
          <h1>User Guide</h1>
          <p className="docs-intro">
            How to audit any Solana wallet in Voucha, interpret Organic Realized Profit Ratio
            (ORPR) and copy-window scores, and verify verdicts onchain before mirroring a trader.
          </p>

          <h2 id="quick-start">Quick Start</h2>
          <ol>
            <li>
              Open the <Link href="/app" style={{ color: "var(--link)" }}>Audit Terminal</Link>{" "}
              (<code>/app</code>) and paste any Base58 Solana wallet address, or click one of the
              three showcase wallets (Staged Whale, 3.2s MEV Sniper, or Verified Organic).
            </li>
            <li>
              Set your <strong>Copy-Trade Latency</strong> slider to match how quickly your bot or
              social-trading app mirrors entries (default: <code>5s</code>, which enforces a
              minimum <code>15s</code> median copy window).
            </li>
            <li>
              Review the verdict banner (<code>ALLOW</code> or <code>BLOCK</code>), compare
              Headline Realized PnL against Voucha Verified Organic PnL, and inspect each
              token&apos;s provenance row.
            </li>
          </ol>

          <h2 id="verdict-tiers">The Four Deterministic Verdict Tiers</h2>
          <p>
            Voucha classifies every audited wallet into one of four mutually exclusive verdict
            tiers. Only <code>VERIFIED_COPYABLE</code> passes the copy-trade gate.
          </p>
          <div className="card" style={{ padding: 0, marginBottom: "20px", overflow: "hidden" }}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Verdict</th>
                    <th>Gate</th>
                    <th>Criteria</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <span className="badge badge-allow">VERIFIED_COPYABLE</span>
                    </td>
                    <td className="mono">ALLOW</td>
                    <td>
                      ORPR &ge; 80%, zero <code>DEV_HANDOFF</code> flags, &lt;5% anomalous volume,
                      and median copy window &ge; 3x your latency.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <span className="badge badge-warn">ORGANIC_BUT_UNCOPYABLE</span>
                    </td>
                    <td className="mono">BLOCK</td>
                    <td>
                      ORPR &ge; 80% with clean provenance, but median copy window is shorter than
                      3x your copy latency (sniper or MEV bot).
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <span className="badge badge-warn">MIXED_PROVENANCE</span>
                    </td>
                    <td className="mono">BLOCK</td>
                    <td>
                      40% &le; ORPR &lt; 80%, or 5%–25% anomalous volume, or positive all-time PnL
                      with no trades inside the 30-day verification window.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <span className="badge badge-block">STAGED_PNL_REFUSE</span>
                    </td>
                    <td className="mono">BLOCK</td>
                    <td>
                      ORPR &lt; 40%, or confirmed <code>DEV_HANDOFF</code> transfer from a token
                      developer, or confirmed 3-block wash-trading loop.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <h2 id="forensic-flags">Understanding Forensic Flags</h2>
          <ul>
            <li>
              <code>TRANSFER_SEEDED_SUPPLY</code>: The wallet sold more tokens on DEX pools than
              it bought on DEX pools, after excluding verified bonding-curve program PDAs.
            </li>
            <li>
              <code>DEV_HANDOFF</code>: An inbound SPL token transfer came directly from the
              token&apos;s indexed <code>developer_address</code> before the wallet sold on DEX.
            </li>
            <li>
              <code>ANOMALOUS_TRADES_DETECTED</code>: CoinGecko flagged one or more swaps as
              anomalous (rounding artifacts, zero-value swaps, irregular price impact, or
              irregular USD total).
            </li>
            <li>
              <code>WASH_LOOP_DETECTED</code>: Matching buy and sell legs on the same token
              executed within 3 blocks with near-identical size (&le;5% variance).
            </li>
            <li>
              <code>UNCOPYABLE_SNIPER</code>: Median hold time between first buy and first sell
              is too short for human or retail-bot mirroring.
            </li>
            <li>
              <code>HISTORICAL_PNL_OUTSIDE_WINDOW</code>: All-time realized PnL exists, but zero
              trades occurred inside the queried 30-day window so copyability cannot be verified.
            </li>
          </ul>

          <h2 id="copy-latency">Copy-Latency Calibration</h2>
          <p>
            Fast copy-trading bots with staked RPC nodes typically mirror entries in{" "}
            <code>2s–4s</code>; mobile social apps and Telegram bots average <code>5s–12s</code>.
            Voucha requires a <code>3x</code> safety margin so you are not exit liquidity for
            single-block snipers.
          </p>

          <h2 id="blinks-memo">Onchain Attestations &amp; Shareable Blinks</h2>
          <p>
            Click <strong>Anchor Verdict Onchain</strong> in <code>/app</code> to build an
            unsigned Solana Memo transaction (<code>MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr</code>)
            containing the compact verdict receipt and SHA-256 Evidence Merkle Root. Click{" "}
            <strong>Copy Shareable Blink</strong> to post an interactive verification card to X,
            Telegram, or fomo.family Clans.
          </p>
        </article>
      </div>
    </ExternalShell>
  );
}
