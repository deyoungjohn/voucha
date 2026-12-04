"use client";

import React, { useEffect, useState } from "react";
import type { VouchaAuditResult, VouchaFlag } from "@voucha/core";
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

function shorten(addr: string, head = 6, tail = 4): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function verdictStyle(verdict: VouchaAuditResult["verdict"]): {
  banner: string;
  badge: string;
  barColor: string;
  pnlColor: string;
} {
  if (verdict === "VERIFIED_COPYABLE") {
    return {
      banner: "verdict-allow",
      badge: "badge-allow",
      barColor: "var(--allow-solid)",
      pnlColor: "var(--allow-ink)",
    };
  }
  if (verdict === "ORGANIC_BUT_UNCOPYABLE" || verdict === "MIXED_PROVENANCE") {
    return {
      banner: "verdict-warn",
      badge: "badge-warn",
      barColor: "var(--warn-solid)",
      pnlColor: "var(--warn-ink)",
    };
  }
  return {
    banner: "verdict-block",
    badge: "badge-block",
    barColor: "var(--block-solid)",
    pnlColor: "var(--block-ink)",
  };
}

function renderFlagDetails(flag: VouchaFlag): {
  severity: "danger" | "warn";
  title: string;
  summary: string;
  meta: string[];
} {
  switch (flag.code) {
    case "DEV_HANDOFF":
      return {
        severity: "danger",
        title: `DEV_HANDOFF (${flag.token_symbol})`,
        summary: `Received ${flag.inbound_amount.toLocaleString("en-US")} ${flag.token_symbol} directly from the token developer before selling on DEX.`,
        meta: [`dev: ${shorten(flag.developer_address)}`, `mint: ${shorten(flag.token_mint)}`],
      };
    case "TRANSFER_SEEDED_SUPPLY":
      return {
        severity: "danger",
        title: `TRANSFER_SEEDED_SUPPLY (${flag.token_symbol})`,
        summary: `${flag.unfunded_sell_pct}% of sold supply had no matching DEX buy (${fmtUsd(flag.unfunded_pnl_usd)} deducted as staged profit).`,
        meta: [
          ...(flag.launchpad ? [`launchpad: ${flag.launchpad}`] : []),
          ...(flag.inbound_transfer_sender
            ? [`sender: ${shorten(flag.inbound_transfer_sender)}`]
            : []),
          ...(flag.matches_developer_address ? ["matches developer"] : []),
        ],
      };
    case "ANOMALOUS_TRADES_DETECTED":
      return {
        severity: "danger",
        title: "ANOMALOUS_TRADES_DETECTED",
        summary: `CoinGecko flagged ${flag.anomalous_trade_count} anomalous swap(s) totaling ${fmtUsd(flag.anomalous_volume_usd)} (${flag.anomalous_volume_pct}% of trade volume).`,
        meta: [`count: ${flag.anomalous_trade_count}`, `volume: ${fmtUsd(flag.anomalous_volume_usd)}`],
      };
    case "WASH_LOOP_DETECTED":
      return {
        severity: "danger",
        title: "WASH_LOOP_DETECTED",
        summary: `Detected ${flag.wash_pair_count} matching buy/sell wash pair(s) within ${flag.max_block_delta} blocks totaling ${fmtUsd(flag.wash_volume_usd)}.`,
        meta: [`pairs: ${flag.wash_pair_count}`, `max delta: ${flag.max_block_delta} blocks`],
      };
    case "UNCOPYABLE_SNIPER":
      return {
        severity: "warn",
        title: "UNCOPYABLE_SNIPER",
        summary: `Median copy window is ${flag.median_copy_window_sec}s across ${flag.sample_positions} position(s), below your ${flag.required_min_sec}s minimum.`,
        meta: [`median: ${flag.median_copy_window_sec}s`, `required: >=${flag.required_min_sec}s`],
      };
    case "HISTORICAL_PNL_OUTSIDE_WINDOW":
      return {
        severity: "warn",
        title: "HISTORICAL_PNL_OUTSIDE_WINDOW",
        summary: `Wallet shows ${fmtUsd(flag.headline_realized_pnl_usd)} in all-time realized PnL, but 0 trades occurred inside the 30-day audit window.`,
        meta: ["trades in window: 0"],
      };
    case "TRUNCATED_HISTORY":
      return {
        severity: "warn",
        title: "TRUNCATED_HISTORY",
        summary: "Wallet exceeded the per-audit pagination cap; metrics reflect the most recent pages.",
        meta: [
          `transfers_truncated: ${flag.transfers_truncated}`,
          `trades_truncated: ${flag.trades_truncated}`,
        ],
      };
  }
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
          connect?: () => Promise<{ publicKey: { toString: () => string } }>;
        };
      };
      let signerAccount = "11111111111111111111111111111111";
      if (win.solana?.connect) {
        try {
          const connected = await win.solana.connect();
          signerAccount = connected.publicKey.toString();
        } catch {
          // Fallback to unsigned preview transaction if wallet prompt is dismissed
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
      <section className="card" style={{ marginBottom: "16px" }}>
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

        <div className="presets-row">
          <span style={{ fontSize: "13px", color: "var(--ink-secondary)" }}>Showcase wallets:</span>
          {SHOWCASE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${
                walletInput === preset.walletAddress ? "preset-btn-active" : ""
              }`}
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

        <div className="controls-bar">
          <label style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span>
              Copy-Trade Latency:{" "}
              <strong style={{ color: "var(--ink)" }}>{copyLatencySec}s</strong> (Min Window:{" "}
              <strong style={{ color: "var(--ink)" }}>{copyLatencySec * 3}s</strong>)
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
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <span>
              Source:{" "}
              <strong style={{ color: "var(--ink)" }}>{payload?.mode ?? "ready"}</strong>
            </span>
            <span>
              x402 Gate:{" "}
              <strong style={{ color: "var(--ink)" }}>{payload?.paymentMode ?? "free_tier"}</strong>
            </span>
          </div>
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {audit && styles && (
        <>
          <section className={`verdict-banner ${styles.banner}`}>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "6px",
                }}
              >
                <span className={`badge ${styles.badge}`}>{audit.verdict}</span>
                <span className="badge badge-neutral">
                  GATE: {audit.copy_trade_gate}
                </span>
              </div>
              <div
                className="mono"
                style={{
                  fontSize: "12.5px",
                  color: "var(--ink-secondary)",
                  overflowWrap: "anywhere",
                }}
              >
                {audit.wallet_address}
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleAnchorOnchain}
                disabled={anchor.status === "building"}
              >
                {anchor.status === "building" ? "Building Memo Tx..." : "Anchor Verdict Onchain"}
              </button>
              <button type="button" className="btn btn-sm" onClick={handleCopyBlinkUrl}>
                {copiedBlink ? "Copied Blink URL" : "Copy Shareable Blink"}
              </button>
            </div>
          </section>

          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Headline Realized PnL</div>
              <div className="kpi-value">{fmtUsd(audit.headline_realized_pnl_usd)}</div>
              <div className="kpi-sub">Raw CoinGecko wallet PnL</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Verified Organic PnL</div>
              <div className="kpi-value" style={{ color: styles.pnlColor }}>
                {fmtUsd(audit.organic_realized_pnl_usd)}
              </div>
              <div className="kpi-sub">Net of transfer-seeded &amp; wash volume</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Organic Profit Ratio (ORPR)</div>
              <div className="kpi-value">{(audit.organic_profit_ratio * 100).toFixed(2)}%</div>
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

            <div className="kpi-card">
              <div className="kpi-label">Median Copy Window</div>
              <div className="kpi-value">
                {audit.median_copy_window_sec !== null ? `${audit.median_copy_window_sec}s` : "N/A"}
              </div>
              <div className="kpi-sub">Required min: {audit.required_min_copy_window_sec}s</div>
            </div>
          </section>

          <div className="app-two-col">
            <section className="card">
              <div className="panel-heading">
                <span>Forensic Flags</span>
                <span className="meta-kv">{audit.flags.length} detected</span>
              </div>

              {audit.flags.length === 0 ? (
                <div
                  className="flag-card"
                  style={{ background: "var(--allow-bg)", borderColor: "var(--allow-border)" }}
                >
                  <div className="flag-desc" style={{ color: "var(--allow-ink)", fontWeight: 500 }}>
                    No transfer-seeded supply, dev handoff, anomalous wash loop, or sniper flags
                    detected.
                  </div>
                </div>
              ) : (
                audit.flags.map((flag, idx) => {
                  const detail = renderFlagDetails(flag);
                  return (
                    <div key={`${flag.code}-${idx}`} className="flag-card">
                      <div className="flag-header">
                        <span
                          className={`flag-title ${
                            detail.severity === "warn" ? "flag-title-warn" : ""
                          }`}
                        >
                          {detail.title}
                        </span>
                      </div>
                      <div className="flag-desc">{detail.summary}</div>
                      {detail.meta.length > 0 && (
                        <div className="flag-meta">
                          {detail.meta.map((item) => (
                            <span key={item} className="meta-kv">
                              {item}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              <div
                style={{
                  marginTop: "14px",
                  paddingTop: "12px",
                  borderTop: "1px solid var(--border)",
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "12px",
                  color: "var(--ink-secondary)",
                }}
              >
                <strong style={{ color: "var(--ink)" }}>Launchpads:</strong>
                {audit.launchpads_detected.length > 0 ? (
                  audit.launchpads_detected.map((lp) => (
                    <span key={lp} className="meta-kv">
                      {lp}
                    </span>
                  ))
                ) : (
                  <span>None detected in window</span>
                )}
              </div>
            </section>

            <section className="card">
              <div className="panel-heading">
                <span>Onchain Attestation &amp; Receipt</span>
                <span className="meta-kv">Solana Memo v1</span>
              </div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                SHA-256 Evidence Merkle Root
              </div>
              <div className="code-block">{audit.evidence_merkle_root}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                Memo Payload (<code>MemoSq4gq...</code>)
              </div>
              <div className="code-block">{payload.memoReceipt}</div>

              {anchor.status === "ready" && (
                <div
                  className="flag-card"
                  style={{ background: "var(--allow-bg)", borderColor: "var(--allow-border)" }}
                >
                  <div
                    style={{
                      fontSize: "13px",
                      fontWeight: 600,
                      color: "var(--allow-ink)",
                      marginBottom: "4px",
                    }}
                  >
                    Unsigned Solana Memo Transaction Ready
                  </div>
                  <div className="flag-desc" style={{ marginBottom: "8px" }}>
                    {anchor.message}
                  </div>
                  <div className="code-block" style={{ marginBottom: 0 }}>
                    {anchor.unsignedTxBase64}
                  </div>
                </div>
              )}

              {anchor.status === "error" && <div className="error-box">{anchor.message}</div>}
            </section>
          </div>

          <section className="card" style={{ marginBottom: "16px", padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
              <div className="panel-heading" style={{ marginBottom: 0 }}>
                <span>Token-by-Token Provenance Breakdown</span>
                <span className="meta-kv">{audit.token_breakdowns.length} tokens</span>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Launchpad</th>
                    <th>Headline PnL</th>
                    <th>Transfer-Seeded</th>
                    <th>Anomalous / Wash</th>
                    <th>Organic PnL</th>
                    <th>Copy Window</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.token_breakdowns.map((tok) => (
                    <tr key={tok.token_mint}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{tok.symbol}</div>
                        <div className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                          {shorten(tok.token_mint, 8, 4)}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                        {tok.launchpad ?? "—"}
                      </td>
                      <td className="mono">{fmtUsd(tok.headline_realized_pnl_usd)}</td>
                      <td
                        className="mono"
                        style={{
                          color:
                            tok.transfer_seeded_pnl_usd > 0
                              ? "var(--block-ink)"
                              : "var(--ink-muted)",
                        }}
                      >
                        {fmtUsd(tok.transfer_seeded_pnl_usd)}
                      </td>
                      <td
                        className="mono"
                        style={{
                          color:
                            tok.anomalous_wash_pnl_usd > 0
                              ? "var(--warn-ink)"
                              : "var(--ink-muted)",
                        }}
                      >
                        {fmtUsd(tok.anomalous_wash_pnl_usd)}
                      </td>
                      <td className="mono" style={{ color: "var(--allow-ink)", fontWeight: 600 }}>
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
            <div className="panel-heading">
              <span>CoinGecko Payload Citations</span>
              <span className="meta-kv">
                {audit.citations.length} payloads, {audit.api_calls_made} calls
              </span>
            </div>
            <div className="code-block" style={{ marginBottom: 0 }}>
              {audit.citations.length === 0
                ? "No external payload citations recorded."
                : audit.citations
                    .map((c) => `${c.endpoint}  |  sha256:${c.sha256}`)
                    .join("\n")}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
