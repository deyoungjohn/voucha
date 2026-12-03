"use client";

import React, { useEffect, useState } from "react";
import type { VouchaAuditResult } from "@voucha/core";
import { SHOWCASE_PRESETS } from "@/lib/presets";

interface AuditApiPayload {
  mode: "live" | "showcase";
  paymentMode: string;
  audit: VouchaAuditResult;
  memoReceipt: string;
  receiptHash: string;
  groundedReport: string;
}

interface AnchorState {
  status: "idle" | "building" | "ready" | "error";
  message?: string;
  unsignedTxBase64?: string;
}

function fmtUsd(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function verdictStyle(verdict: VouchaAuditResult["verdict"]): {
  banner: string;
  badge: string;
  barColor: string;
} {
  if (verdict === "VERIFIED_COPYABLE") {
    return { banner: "verdict-allow", badge: "badge-allow", barColor: "#10b981" };
  }
  if (verdict === "ORGANIC_BUT_UNCOPYABLE" || verdict === "MIXED_PROVENANCE") {
    return { banner: "verdict-warn", badge: "badge-warn", barColor: "#f59e0b" };
  }
  return { banner: "verdict-block", badge: "badge-block", barColor: "#ef4444" };
}

export function VouchaDashboard() {
  const [walletInput, setWalletInput] = useState<string>(SHOWCASE_PRESETS[0].walletAddress);
  const [copyLatencySec, setCopyLatencySec] = useState<number>(5);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<AuditApiPayload | null>(null);
  const [anchor, setAnchor] = useState<AnchorState>({ status: "idle" });
  const [copiedBlink, setCopiedBlink] = useState<boolean>(false);

  async function runAudit(targetWallet: string, latency: number) {
    const trimmed = targetWallet.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setAnchor({ status: "idle" });
    try {
      const res = await fetch(
        `/api/audit/${encodeURIComponent(trimmed)}?latency=${encodeURIComponent(String(latency))}`,
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Audit request failed (${res.status})`);
        setPayload(null);
      } else {
        setPayload(data as AuditApiPayload);
      }
    } catch (err) {
      setError((err as Error).message);
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runAudit(SHOWCASE_PRESETS[0].walletAddress, 5);
  }, []);

  async function handleAnchorOnchain() {
    if (!payload) return;
    setAnchor({ status: "building" });
    try {
      const win = window as unknown as {
        solana?: {
          isPhantom?: boolean;
          connect: () => Promise<{ publicKey: { toString: () => string } }>;
        };
      };
      let signerAccount = "11111111111111111111111111111111";
      if (win.solana?.connect) {
        try {
          const connected = await win.solana.connect();
          signerAccount = connected.publicKey.toString();
        } catch {
          // Fall back to unsigned preview transaction if user declines wallet connect
        }
      }

      const res = await fetch(
        `/api/actions/voucha/${encodeURIComponent(payload.audit.wallet_address)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: signerAccount }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setAnchor({ status: "error", message: data.error ?? "Failed to build Memo transaction." });
        return;
      }
      setAnchor({
        status: "ready",
        message: data.message,
        unsignedTxBase64: data.transaction,
      });
    } catch (err) {
      setAnchor({ status: "error", message: (err as Error).message });
    }
  }

  function handleCopyBlinkUrl() {
    if (!payload || typeof window === "undefined") return;
    const actionUrl = `${window.location.origin}/api/actions/voucha/${encodeURIComponent(payload.audit.wallet_address)}`;
    const blinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
    void navigator.clipboard?.writeText(blinkUrl);
    setCopiedBlink(true);
    setTimeout(() => setCopiedBlink(false), 2000);
  }

  const audit = payload?.audit;
  const styles = audit ? verdictStyle(audit.verdict) : null;

  return (
    <div className="container">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">V</div>
          <div>
            <div className="brand-title">Voucha</div>
            <div className="brand-sub">
              Autonomous Solana Smart-Money Veracity Agent &amp; Copy-Trade Gate
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <span className="pill">
            Mode: <strong style={{ color: "#e8eef5" }}>{payload?.mode ?? "ready"}</strong>
          </span>
          <span className="pill">20 Indexed Solana Launchpads</span>
          <span className="pill">Powered by CoinGecko API</span>
        </div>
      </header>

      <section className="card">
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            void runAudit(walletInput, copyLatencySec);
          }}
        >
          <input
            className="input"
            value={walletInput}
            onChange={(e) => setWalletInput(e.target.value)}
            placeholder="Paste any Solana wallet address (Base58)..."
            aria-label="Solana wallet address"
          />
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? "Auditing..." : "Run Dual-Gate Audit"}
          </button>
        </form>

        <div className="presets">
          <span style={{ fontSize: "12px", color: "#8b9bb0" }}>Showcase Wallets:</span>
          {SHOWCASE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-btn"
              onClick={() => {
                setWalletInput(preset.walletAddress);
                void runAudit(preset.walletAddress, copyLatencySec);
              }}
              title={preset.tagline}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="controls-row">
          <label style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span>
              Your Copy-Trade Latency: <strong style={{ color: "#e8eef5" }}>{copyLatencySec}s</strong>{" "}
              (Required Min Window: <strong style={{ color: "#e8eef5" }}>{copyLatencySec * 3}s</strong>)
            </span>
            <input
              type="range"
              min={2}
              max={20}
              value={copyLatencySec}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCopyLatencySec(next);
                if (audit) {
                  void runAudit(audit.wallet_address, next);
                }
              }}
            />
          </label>
          <span>
            x402 Gate: <strong style={{ color: "#e8eef5" }}>{payload?.paymentMode ?? "free_tier"}</strong>
          </span>
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {audit && styles && (
        <>
          <section className={`verdict-banner ${styles.banner}`}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
                <span className={`badge ${styles.badge}`}>{audit.verdict}</span>
                <span className="badge" style={{ background: "#090c10", color: "#e8eef5" }}>
                  COPY-TRADE GATE: {audit.copy_trade_gate}
                </span>
              </div>
              <div className="mono" style={{ color: "#cbd5e1" }}>
                {audit.wallet_address}
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleAnchorOnchain}
                disabled={anchor.status === "building"}
              >
                {anchor.status === "building" ? "Building Memo Tx..." : "Anchor Verdict Onchain"}
              </button>
              <button type="button" className="btn" onClick={handleCopyBlinkUrl}>
                {copiedBlink ? "Copied Blink URL!" : "Copy Shareable Blink"}
              </button>
            </div>
          </section>

          <section className="grid-4">
            <div className="metric-card">
              <div className="metric-label">Headline Realized PnL</div>
              <div className="metric-value">{fmtUsd(audit.headline_realized_pnl_usd)}</div>
              <div className="metric-sub">Raw CoinGecko wallet PnL</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Voucha Verified Organic PnL</div>
              <div className="metric-value" style={{ color: styles.barColor }}>
                {fmtUsd(audit.organic_realized_pnl_usd)}
              </div>
              <div className="metric-sub">After transfer-seeded &amp; wash deductions</div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Organic Profit Ratio (ORPR)</div>
              <div className="metric-value">{(audit.organic_profit_ratio * 100).toFixed(2)}%</div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.min(100, Math.max(2, audit.organic_profit_ratio * 100))}%`,
                    background: styles.barColor,
                  }}
                />
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-label">Median Copy Window (CW)</div>
              <div className="metric-value">
                {audit.median_copy_window_sec !== null ? `${audit.median_copy_window_sec}s` : "N/A"}
              </div>
              <div className="metric-sub">
                Required minimum: {audit.required_min_copy_window_sec}s
              </div>
            </div>
          </section>

          <div className="two-col">
            <section className="card">
              <div className="section-title">Forensic Flags ({audit.flags.length})</div>
              {audit.flags.length === 0 ? (
                <div className="flag-item" style={{ borderColor: "rgba(16, 185, 129, 0.4)" }}>
                  Zero provenance, dev-handoff, wash-loop, or sniper flags detected.
                </div>
              ) : (
                audit.flags.map((flag, idx) => (
                  <div key={`${flag.code}-${idx}`} className="flag-item">
                    <div className="mono" style={{ fontWeight: 700, color: "#f87171", marginBottom: "4px" }}>
                      {flag.code}
                    </div>
                    <div className="mono" style={{ color: "#cbd5e1", fontSize: "11px" }}>
                      {JSON.stringify(flag)}
                    </div>
                  </div>
                ))
              )}

              <div style={{ marginTop: "14px", fontSize: "12px", color: "#8b9bb0" }}>
                <strong>Launchpads Detected:</strong>{" "}
                {audit.launchpads_detected.length > 0
                  ? audit.launchpads_detected.join(", ")
                  : "None in queried window"}
              </div>
            </section>

            <section className="card">
              <div className="section-title">Onchain Attestation &amp; Blink Receipt</div>
              <div style={{ fontSize: "12px", color: "#8b9bb0", marginBottom: "6px" }}>
                SHA-256 Evidence Merkle Root
              </div>
              <div className="code-box" style={{ marginBottom: "12px" }}>
                {audit.evidence_merkle_root}
              </div>

              <div style={{ fontSize: "12px", color: "#8b9bb0", marginBottom: "6px" }}>
                Solana Memo Receipt (<code>MemoSq4gq...</code>)
              </div>
              <div className="code-box" style={{ marginBottom: "12px" }}>
                {payload.memoReceipt}
              </div>

              {anchor.status === "ready" && (
                <div className="flag-item" style={{ borderColor: "rgba(16, 185, 129, 0.45)" }}>
                  <div style={{ fontWeight: 600, color: "#34d399", marginBottom: "4px" }}>
                    Unsigned Solana Memo Transaction Ready
                  </div>
                  <div style={{ fontSize: "12px", marginBottom: "6px" }}>{anchor.message}</div>
                  <div className="code-box">{anchor.unsignedTxBase64?.slice(0, 120)}...</div>
                </div>
              )}

              {anchor.status === "error" && <div className="error-box">{anchor.message}</div>}
            </section>
          </div>

          <section className="card">
            <div className="section-title">
              Token-by-Token Provenance Breakdown ({audit.token_breakdowns.length})
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Launchpad</th>
                    <th>Headline PnL</th>
                    <th>Transfer-Seeded</th>
                    <th>Anomalous/Wash</th>
                    <th>Organic PnL</th>
                    <th>Copy Window</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.token_breakdowns.map((tok) => (
                    <tr key={tok.token_mint}>
                      <td>
                        <strong>{tok.symbol}</strong>
                        <div className="mono" style={{ color: "#8b9bb0", fontSize: "11px" }}>
                          {tok.token_mint.slice(0, 12)}...
                        </div>
                      </td>
                      <td className="mono">{tok.launchpad ?? "—"}</td>
                      <td className="mono">{fmtUsd(tok.headline_realized_pnl_usd)}</td>
                      <td className="mono" style={{ color: tok.transfer_seeded_pnl_usd > 0 ? "#f87171" : "#8b9bb0" }}>
                        {fmtUsd(tok.transfer_seeded_pnl_usd)}
                      </td>
                      <td className="mono" style={{ color: tok.anomalous_wash_pnl_usd > 0 ? "#fbbf24" : "#8b9bb0" }}>
                        {fmtUsd(tok.anomalous_wash_pnl_usd)}
                      </td>
                      <td className="mono" style={{ color: "#34d399", fontWeight: 600 }}>
                        {fmtUsd(tok.organic_realized_pnl_usd)}
                      </td>
                      <td className="mono">
                        {tok.copy_window_sec !== null ? `${tok.copy_window_sec}s` : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <div className="section-title">
              CoinGecko Payload Citations ({audit.citations.length} payloads · {audit.api_calls_made} live calls)
            </div>
            <div className="code-box">
              {audit.citations.length === 0
                ? "No external citations recorded."
                : audit.citations
                    .map((c) => `${c.endpoint}  |  sha256:${c.sha256}`)
                    .join("\n")}
            </div>
          </section>
        </>
      )}

      <footer className="footer">
        <span>Voucha v0.1 — Long Tail: a CoinGecko API Hackathon on Solana</span>
        <span>
          Data powered by{" "}
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
            style={{ color: "#38bdf8" }}
          >
            CoinGecko API
          </a>
        </span>
      </footer>
    </div>
  );
}
