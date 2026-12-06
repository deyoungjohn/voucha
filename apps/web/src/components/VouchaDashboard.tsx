"use client";

import React, { useEffect, useRef, useState } from "react";
import type {
  DetectedTradingPlatform,
  ExtractedScreenshotClaim,
  ScreenshotReconciliationResult,
  SolanaIdentity,
  VouchaAuditResult,
  VouchaFlag,
} from "@voucha/core";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import { SHOWCASE_PRESETS } from "@/lib/presets";

interface AuditApiPayload {
  mode: "live" | "showcase";
  paymentMode: string;
  identity: SolanaIdentity;
  verdictPda: string | null;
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

interface LeaderboardApiData {
  verified: LeaderboardEntry[];
  debunked: LeaderboardEntry[];
  totalAudited: number;
}

const LEADERBOARD_LAUNCHPAD_FILTERS = [
  "all",
  "pump-fun",
  "letsbonk-fun",
  "meteora-dbc",
  "bags-fm",
  "raydium-launchlab",
];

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
  pnlColor: string;
} {
  if (verdict === "VERIFIED_COPYABLE") {
    return { banner: "verdict-allow", badge: "badge-allow", pnlColor: "#4ade80" };
  }
  if (verdict === "ORGANIC_BUT_UNCOPYABLE" || verdict === "MIXED_PROVENANCE") {
    return { banner: "verdict-warn", badge: "badge-warn", pnlColor: "#fbbf24" };
  }
  return { banner: "verdict-block", badge: "badge-block", pnlColor: "#f87171" };
}

function claimVerdictBadge(verdict: ScreenshotReconciliationResult["claim_verdict"]): string {
  if (verdict === "CLAIM_VERIFIED") return "badge-allow";
  if (verdict === "CLAIM_EXAGGERATED") return "badge-warn";
  return "badge-block";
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

/**
 * Compresses an uploaded PnL screenshot client-side to max 1024px WebP (~50-80KB)
 * per Upgrade 1 before posting to POST /api/v1/audit/screenshot.
 */
async function compressImageToWebpBase64(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = dataUrl;
  });

  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.82);
}

export function VouchaDashboard() {
  const [walletInput, setWalletInput] = useState<string>(SHOWCASE_PRESETS[0].walletAddress);
  const [copyLatencySec, setCopyLatencySec] = useState<number>(5);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<AuditApiPayload | null>(null);
  const [anchor, setAnchor] = useState<AnchorState>({ status: "idle" });
  const [copiedBlink, setCopiedBlink] = useState<boolean>(false);

  // Upgrade 1: Screenshot-to-Audit state & editable claim chips
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [screenshotLoading, setScreenshotLoading] = useState<boolean>(false);
  const [extractedClaim, setExtractedClaim] = useState<ExtractedScreenshotClaim | null>(null);
  const [claimReconciliation, setClaimReconciliation] =
    useState<ScreenshotReconciliationResult | null>(null);
  const [extractionMode, setExtractionMode] = useState<string | null>(null);

  // Upgrade 2: Two-Sided Open Leaderboard state
  const [leaderboard, setLeaderboard] = useState<LeaderboardApiData | null>(null);
  const [lbTab, setLbTab] = useState<"verified" | "debunked">("verified");
  const [lbLaunchpad, setLbLaunchpad] = useState<string>("all");

  async function refreshLeaderboard(launchpad = lbLaunchpad) {
    try {
      const res = await fetch(
        `/api/v1/leaderboard?launchpad=${encodeURIComponent(launchpad)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as LeaderboardApiData;
        setLeaderboard(data);
      }
    } catch {
      // Non-blocking leaderboard refresh
    }
  }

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
        void refreshLeaderboard(lbLaunchpad);
      }
    } catch (err) {
      setError((err as Error).message);
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const paramWallet =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("wallet")?.trim()
        : null;
    const initialWallet = paramWallet && paramWallet.length >= 32
      ? paramWallet
      : SHOWCASE_PRESETS[0].walletAddress;
    setWalletInput(initialWallet);
    void runAudit(initialWallet, 5);
    void refreshLeaderboard("all");
  }, []);

  async function handleScreenshotUpload(file: File) {
    setScreenshotLoading(true);
    setError(null);
    try {
      const webpBase64 = await compressImageToWebpBase64(file);
      const res = await fetch("/api/v1/audit/screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: webpBase64,
          mimeType: "image/webp",
          walletAddress: walletInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Screenshot verification failed.");
        return;
      }
      setExtractedClaim(data.extractedClaim as ExtractedScreenshotClaim);
      setClaimReconciliation(data.reconciliation as ScreenshotReconciliationResult | null);
      setExtractionMode(String(data.extractionMode ?? "manual_or_fallback"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScreenshotLoading(false);
    }
  }

  async function handleReconcileEditedClaim() {
    if (!extractedClaim || !walletInput.trim()) return;
    setScreenshotLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/audit/screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: walletInput.trim(),
          claimOverride: extractedClaim,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to reconcile edited claim.");
        return;
      }
      setClaimReconciliation(data.reconciliation as ScreenshotReconciliationResult | null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScreenshotLoading(false);
    }
  }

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
          // Fall back to unsigned preview transaction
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

  // Provenance segmented bar shares
  const headlineTotal = audit?.headline_realized_pnl_usd ?? 0;
  const organicPct =
    headlineTotal > 0 ? Math.min(100, Math.max(0, (audit!.organic_realized_pnl_usd / headlineTotal) * 100)) : 0;
  const seededTotal =
    audit?.token_breakdowns.reduce((acc, t) => acc + t.transfer_seeded_pnl_usd, 0) ?? 0;
  const seededPct =
    headlineTotal > 0 ? Math.min(100 - organicPct, (seededTotal / headlineTotal) * 100) : 0;
  const washPct = Math.max(0, 100 - organicPct - seededPct);

  const activeLeaderboardRows =
    lbTab === "verified" ? (leaderboard?.verified ?? []) : (leaderboard?.debunked ?? []);

  return (
    <div className="container-app">
      {/* Unified Wallet + Screenshot Audit Panel */}
      <section className="panel" style={{ marginBottom: "16px" }}>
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
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleScreenshotUpload(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={screenshotLoading}
            onClick={() => fileInputRef.current?.click()}
          >
            {screenshotLoading ? "Extracting Card..." : "Upload PnL Screenshot"}
          </button>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? "Auditing..." : "Run Dual-Gate Audit"}
          </button>
        </form>

        <div className="presets-row">
          <span style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>Showcase wallets:</span>
          {SHOWCASE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${
                walletInput === preset.walletAddress ? "preset-btn-active" : ""
              }`}
              onClick={() => {
                setWalletInput(preset.walletAddress);
                setExtractedClaim(null);
                setClaimReconciliation(null);
                void runAudit(preset.walletAddress, copyLatencySec);
              }}
              title={preset.tagline}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Editable Screenshot Claim Chips (Upgrade 1) */}
        {extractedClaim && (
          <div className="claim-strip">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "12.5px", fontWeight: 500 }}>
                  Extracted Screenshot Claim (click any field to edit)
                </span>
                <span className="meta-kv">{extractionMode}</span>
              </div>
              {claimReconciliation && (
                <span className={`badge ${claimVerdictBadge(claimReconciliation.claim_verdict)}`}>
                  {claimReconciliation.claim_verdict}
                </span>
              )}
            </div>

            <div className="claim-chips-row">
              <label className="claim-chip">
                <span>Platform:</span>
                <input
                  value={extractedClaim.platform_detected}
                  onChange={(e) =>
                    setExtractedClaim({
                      ...extractedClaim,
                      platform_detected: e.target.value as DetectedTradingPlatform,
                    })
                  }
                />
              </label>
              <label className="claim-chip">
                <span>Token:</span>
                <input
                  value={extractedClaim.token_symbol}
                  onChange={(e) =>
                    setExtractedClaim({ ...extractedClaim, token_symbol: e.target.value })
                  }
                />
              </label>
              <label className="claim-chip">
                <span>Claimed PnL ($):</span>
                <input
                  type="number"
                  value={extractedClaim.claimed_pnl_usd}
                  onChange={(e) =>
                    setExtractedClaim({
                      ...extractedClaim,
                      claimed_pnl_usd: Number(e.target.value) || 0,
                    })
                  }
                />
              </label>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleReconcileEditedClaim}
                disabled={screenshotLoading}
              >
                Reconcile Claim
              </button>
            </div>

            {claimReconciliation && (
              <p style={{ fontSize: "13px", color: "var(--ink-body)", marginTop: "10px" }}>
                {claimReconciliation.explanation}
              </p>
            )}
          </div>
        )}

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
          <div style={{ display: "flex", gap: "14px", flexWrap: "wrap" }}>
            <span>
              Source: <strong style={{ color: "var(--ink)" }}>{payload?.mode ?? "ready"}</strong>
            </span>
            <span>
              x402 Gate:{" "}
              <strong style={{ color: "var(--ink)" }}>{payload?.paymentMode ?? "free_tier"}</strong>
            </span>
          </div>
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {audit && styles && payload && (
        <>
          {/* Dual-Gate Verdict Banner with Resolved .sol Identity */}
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
                <span style={{ fontSize: "18px", fontWeight: 500, color: "var(--ink)" }}>
                  {payload.identity.displayName}
                </span>
                <span className="badge badge-neutral">{payload.identity.attributionSource}</span>
                <span className={`badge ${styles.badge}`}>{audit.verdict}</span>
                <span className="badge badge-indigo">GATE: {audit.copy_trade_gate}</span>
              </div>
              <div
                className="mono"
                style={{
                  fontSize: "12px",
                  color: "var(--ink-muted)",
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

          {/* 4-Metric Tabular KPI Strip + Segmented PnL Provenance Bar */}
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
              <div className="provenance-bar" title="Green: Organic | Red: Transfer-Seeded | Amber: Wash/Anomalous">
                <div style={{ width: `${organicPct}%`, background: "var(--verified)" }} />
                <div style={{ width: `${seededPct}%`, background: "var(--refuse)" }} />
                <div style={{ width: `${washPct}%`, background: "var(--warning)" }} />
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

          {/* Forensic Flags + Composable Onchain PDA / Memo Attestation */}
          <div className="app-two-col">
            <section className="panel">
              <div className="panel-heading">
                <span>Forensic Flags</span>
                <span className="meta-kv">{audit.flags.length} detected</span>
              </div>

              {audit.flags.length === 0 ? (
                <div
                  className="flag-card"
                  style={{ background: "var(--verified-bg)", borderColor: "var(--verified-border)" }}
                >
                  <div className="flag-desc" style={{ color: "#4ade80", fontWeight: 500 }}>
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

            <section className="panel">
              <div className="panel-heading">
                <span>Composable Onchain Verdict (PDA + Memo)</span>
                <span className="meta-kv">Solana SAS / Memo v1</span>
              </div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                Deterministic Verdict PDA (<code>[&quot;voucha_verdict&quot;, wallet]</code>)
              </div>
              <div className="code-block">{payload.verdictPda ?? "N/A"}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                SHA-256 Evidence Merkle Root
              </div>
              <div className="code-block">{audit.evidence_merkle_root}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                Solana Memo Payload (<code>MemoSq4gq...</code>)
              </div>
              <div className="code-block">{payload.memoReceipt}</div>

              {anchor.status === "ready" && (
                <div
                  className="flag-card"
                  style={{ background: "var(--verified-bg)", borderColor: "var(--verified-border)" }}
                >
                  <div style={{ fontSize: "13px", fontWeight: 500, color: "#4ade80", marginBottom: "4px" }}>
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

          {/* Token-by-Token Provenance Table */}
          <section className="panel" style={{ marginBottom: "16px", padding: 0, overflow: "hidden" }}>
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
                    <th className="num-col">Headline PnL</th>
                    <th className="num-col">Transfer-Seeded</th>
                    <th className="num-col">Anomalous / Wash</th>
                    <th className="num-col">Organic PnL</th>
                    <th className="num-col">Copy Window</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.token_breakdowns.map((tok) => (
                    <tr key={tok.token_mint}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{tok.symbol}</div>
                        <div className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                          {shorten(tok.token_mint, 8, 4)}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                        {tok.launchpad ?? "—"}
                      </td>
                      <td className="num-col">{fmtUsd(tok.headline_realized_pnl_usd)}</td>
                      <td
                        className="num-col"
                        style={{
                          color: tok.transfer_seeded_pnl_usd > 0 ? "#f87171" : "var(--ink-muted)",
                        }}
                      >
                        {fmtUsd(tok.transfer_seeded_pnl_usd)}
                      </td>
                      <td
                        className="num-col"
                        style={{
                          color: tok.anomalous_wash_pnl_usd > 0 ? "#fbbf24" : "var(--ink-muted)",
                        }}
                      >
                        {fmtUsd(tok.anomalous_wash_pnl_usd)}
                      </td>
                      <td className="num-col" style={{ color: "#4ade80", fontWeight: 500 }}>
                        {fmtUsd(tok.organic_realized_pnl_usd)}
                      </td>
                      <td className="num-col">
                        {tok.copy_window_sec !== null ? `${tok.copy_window_sec}s` : "N/A"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Upgrade 2: Live Two-Sided Open Leaderboard */}
          <section className="panel" style={{ marginBottom: "16px", padding: 0, overflow: "hidden" }}>
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
              }}
            >
              <div className="segmented-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={lbTab === "verified"}
                  className={`segmented-tab ${lbTab === "verified" ? "segmented-tab-active" : ""}`}
                  onClick={() => setLbTab("verified")}
                >
                  <span className="status-dot" style={{ background: "var(--verified)" }} />
                  Voucha Verified ({leaderboard?.verified.length ?? 0})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={lbTab === "debunked"}
                  className={`segmented-tab ${lbTab === "debunked" ? "segmented-tab-active" : ""}`}
                  onClick={() => setLbTab("debunked")}
                >
                  <span className="status-dot" style={{ background: "var(--refuse)" }} />
                  Staged PnL Debunked ({leaderboard?.debunked.length ?? 0})
                </button>
              </div>

              <div className="presets-row">
                {LEADERBOARD_LAUNCHPAD_FILTERS.map((lp) => (
                  <button
                    key={lp}
                    type="button"
                    className={`preset-btn mono ${lbLaunchpad === lp ? "preset-btn-active" : ""}`}
                    onClick={() => {
                      setLbLaunchpad(lp);
                      void refreshLeaderboard(lp);
                    }}
                  >
                    {lp}
                  </button>
                ))}
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Trader</th>
                    <th>Launchpads</th>
                    <th className="num-col">Headline PnL</th>
                    <th className="num-col">Organic PnL</th>
                    <th className="num-col">ORPR</th>
                    <th className="num-col">Copy Window</th>
                    <th>Primary Status</th>
                    <th className="num-col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLeaderboardRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ color: "var(--ink-secondary)", textAlign: "center" }}>
                        No wallets in this tab for launchpad filter &quot;{lbLaunchpad}&quot;.
                      </td>
                    </tr>
                  ) : (
                    activeLeaderboardRows.map((row) => (
                      <tr key={row.walletAddress}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{row.displayName}</div>
                          <div className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                            {shorten(row.walletAddress)}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                            {row.launchpads.map((lp) => (
                              <span key={lp} className="meta-kv">
                                {lp}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num-col">{fmtUsd(row.headlineRealizedPnlUsd)}</td>
                        <td
                          className="num-col"
                          style={{
                            color: row.verdict === "VERIFIED_COPYABLE" ? "#4ade80" : "#f87171",
                            fontWeight: 500,
                          }}
                        >
                          {fmtUsd(row.organicRealizedPnlUsd)}
                        </td>
                        <td className="num-col">{(row.organicProfitRatio * 100).toFixed(1)}%</td>
                        <td className="num-col">
                          {row.medianCopyWindowSec !== null ? `${row.medianCopyWindowSec}s` : "N/A"}
                        </td>
                        <td>
                          {row.primaryFlag ? (
                            <span className="badge badge-block">{row.primaryFlag}</span>
                          ) : (
                            <span className="badge badge-allow">COPYABLE</span>
                          )}
                        </td>
                        <td className="num-col">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setWalletInput(row.walletAddress);
                              void runAudit(row.walletAddress, copyLatencySec);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* CoinGecko Payload Citations */}
          <section className="panel">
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
