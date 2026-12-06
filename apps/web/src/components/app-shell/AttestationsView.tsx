"use client";

import React, { useEffect, useState } from "react";
import { SHOWCASE_PRESETS } from "@/lib/presets";

interface ActionMetadata {
  title: string;
  icon: string;
  description: string;
  label: string;
  links?: {
    actions?: Array<{
      label: string;
      href: string;
    }>;
  };
}

interface AuditSnapshot {
  verdictPda: string | null;
  memoReceipt: string;
  receiptHash: string;
  audit: {
    wallet_address: string;
    verdict: string;
    organic_profit_ratio: number;
    evidence_merkle_root: string;
    median_copy_window_sec: number | null;
  };
}

export function AttestationsView() {
  const [wallet, setWallet] = useState<string>(SHOWCASE_PRESETS[0].walletAddress);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AuditSnapshot | null>(null);
  const [blinkMeta, setBlinkMeta] = useState<ActionMetadata | null>(null);
  const [txBase64, setTxBase64] = useState<string | null>(null);
  const [txMessage, setTxMessage] = useState<string | null>(null);
  const [buildingTx, setBuildingTx] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  async function inspectWallet(target: string) {
    const trimmed = target.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setTxBase64(null);
    setTxMessage(null);
    try {
      const [auditRes, blinkRes] = await Promise.all([
        fetch(`/api/audit/${encodeURIComponent(trimmed)}`),
        fetch(`/api/actions/voucha/${encodeURIComponent(trimmed)}`),
      ]);
      const auditJson = await auditRes.json();
      if (!auditRes.ok) {
        setError(auditJson.error ?? "Failed to inspect attestation.");
        setSnapshot(null);
        setBlinkMeta(null);
        return;
      }
      setSnapshot(auditJson as AuditSnapshot);
      if (blinkRes.ok) {
        setBlinkMeta((await blinkRes.json()) as ActionMetadata);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void inspectWallet(SHOWCASE_PRESETS[0].walletAddress);
  }, []);

  async function handleBuildMemoTx() {
    if (!snapshot) return;
    setBuildingTx(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/actions/voucha/${encodeURIComponent(snapshot.audit.wallet_address)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: "11111111111111111111111111111111" }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to build unsigned Memo transaction.");
        return;
      }
      setTxBase64(data.transaction ?? null);
      setTxMessage(data.message ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBuildingTx(false);
    }
  }

  function handleCopyBlink() {
    if (!snapshot || typeof window === "undefined") return;
    const actionUrl = `${window.location.origin}/api/actions/voucha/${encodeURIComponent(snapshot.audit.wallet_address)}`;
    const blinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
    void navigator.clipboard?.writeText(blinkUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <>
      <section className="panel" style={{ marginBottom: "16px" }}>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            void inspectWallet(wallet);
          }}
        >
          <input
            className="input"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Paste Solana wallet to derive Verdict PDA & Blink..."
            aria-label="Solana wallet address"
          />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Inspecting..." : "Inspect PDA & Blink"}
          </button>
        </form>

        <div className="presets-row">
          <span style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>Showcase wallets:</span>
          {SHOWCASE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${wallet === preset.walletAddress ? "preset-btn-active" : ""}`}
              onClick={() => {
                setWallet(preset.walletAddress);
                void inspectWallet(preset.walletAddress);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {snapshot && (
        <>
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">PDA Account Layout</div>
              <div className="kpi-value">117 B</div>
              <div className="kpi-sub">Borsh VouchaVerdictAccount</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Actions Spec</div>
              <div className="kpi-value">v2.2.1</div>
              <div className="kpi-sub">/actions.json + CORS enabled</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Audit Verdict</div>
              <div className="kpi-value" style={{ fontSize: "16px", paddingTop: "4px" }}>
                {snapshot.audit.verdict}
              </div>
              <div className="kpi-sub">
                ORPR {(snapshot.audit.organic_profit_ratio * 100).toFixed(1)}%
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Memo Payload Size</div>
              <div className="kpi-value">{snapshot.memoReceipt.length} B</div>
              <div className="kpi-sub">Solana Memo Program v2</div>
            </div>
          </section>

          <div className="app-two-col">
            <section className="panel">
              <div className="panel-heading">
                <span>Deterministic Verdict PDA &amp; Memo Receipt</span>
                <span className="meta-kv">Solana Mainnet</span>
              </div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                PDA Address (<code>[&quot;voucha_verdict&quot;, wallet]</code>)
              </div>
              <div className="code-block">{snapshot.verdictPda ?? "N/A"}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                SHA-256 Evidence Merkle Root
              </div>
              <div className="code-block">{snapshot.audit.evidence_merkle_root}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                Receipt Hash
              </div>
              <div className="code-block">{snapshot.receiptHash}</div>

              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                Canonical Memo Payload (<code>MemoSq4gq...</code>)
              </div>
              <div className="code-block" style={{ marginBottom: 0 }}>
                {snapshot.memoReceipt}
              </div>
            </section>

            <section className="panel">
              <div className="panel-heading">
                <span>Live Solana Blink Card Preview</span>
                <span className="meta-kv">dial.to compatible</span>
              </div>

              <div className="flag-card" style={{ padding: "18px", background: "var(--bg)" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    marginBottom: "12px",
                  }}
                >
                  <div className="logo-tile">
                    <img src="/voucha.svg" alt="Voucha" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>
                      {blinkMeta?.title ?? "Voucha Wallet Veracity Audit"}
                    </div>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                      /api/actions/voucha/{snapshot.audit.wallet_address.slice(0, 10)}...
                    </div>
                  </div>
                </div>

                <p style={{ fontSize: "13px", color: "var(--ink-body)", margin: "0 0 14px", lineHeight: 1.55 }}>
                  {blinkMeta?.description ??
                    "Anchor this Dual-Gate veracity receipt onchain using the Solana Memo Program."}
                </p>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleBuildMemoTx}
                    disabled={buildingTx}
                  >
                    {buildingTx ? "Building Tx..." : blinkMeta?.label ?? "Anchor Verdict Onchain"}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleCopyBlink}>
                    {copied ? "Copied Blink URL" : "Copy dial.to Link"}
                  </button>
                </div>
              </div>

              {txBase64 && (
                <div style={{ marginTop: "14px" }}>
                  <div style={{ fontSize: "12.5px", color: "#4ade80", fontWeight: 500, marginBottom: "6px" }}>
                    {txMessage ?? "Unsigned Solana Memo Transaction (Base64)"}
                  </div>
                  <div className="code-block" style={{ marginBottom: 0 }}>
                    {txBase64}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
