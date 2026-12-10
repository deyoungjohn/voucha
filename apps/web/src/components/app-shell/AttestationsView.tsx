"use client";

import React, { useState } from "react";
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { GlassModal } from "@/components/liquid-glass/GlassModal";
import { GlassSelect } from "@/components/liquid-glass/GlassSelect";
import { GlassTooltip } from "@/components/liquid-glass/GlassTooltip";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { anchorAuditOnDevnet, type AnchorStage } from "@/lib/solana-wallet-anchor";

interface ActionMetadata {
  title: string;
  icon: string;
  description: string;
  label: string;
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

const PRESET_OPTIONS = SHOWCASE_PRESETS.map((p) => ({
  value: p.walletAddress,
  label: p.label,
  badge: p.badge,
  badgeTone: p.badgeTone,
}));

export function AttestationsView() {
  const [wallet, setWallet] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<AuditSnapshot | null>(null);
  const [blinkMeta, setBlinkMeta] = useState<ActionMetadata | null>(null);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [txExplorerUrl, setTxExplorerUrl] = useState<string | null>(null);
  const [txNetworkLabel, setTxNetworkLabel] = useState<string>("Solana Devnet");
  const [txBase64, setTxBase64] = useState<string | null>(null);
  const [txMessage, setTxMessage] = useState<string | null>(null);
  const [anchorStage, setAnchorStage] = useState<AnchorStage | null>(null);
  const [txModalOpen, setTxModalOpen] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
        setError(auditJson.error ?? "Failed to inspect proof.");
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

  async function handleBuildMemoTx() {
    if (!snapshot) return;
    setAnchorStage("connecting");
    setError(null);
    try {
      const result = await anchorAuditOnDevnet({
        walletAddress: snapshot.audit.wallet_address,
        onStage: (stage) => setAnchorStage(stage),
      });
      setTxSignature(result.signature);
      setTxExplorerUrl(result.explorerUrl);
      setTxNetworkLabel(result.networkLabel);
      setTxBase64(result.unsignedTxBase64);
      setTxMessage(
        result.confirmed
          ? "Confirmed on Solana Devnet."
          : "Submitted to Solana Devnet.",
      );
      setTxModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnchorStage(null);
    }
  }

  function copyValue(key: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  }

  function handleCopyBlink() {
    if (!snapshot || typeof window === "undefined") return;
    const actionUrl = `${window.location.origin}/api/actions/voucha/${encodeURIComponent(snapshot.audit.wallet_address)}`;
    const blinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
    copyValue("blink", blinkUrl);
  }

  return (
    <>
      <section className="panel" style={{ marginBottom: "16px", overflow: "visible" }}>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            void inspectWallet(wallet);
          }}
        >
          <input
            className="input mono-copy"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Paste a Solana wallet to generate an onchain proof card..."
            aria-label="Solana wallet address"
          />
          <GlassSelect
            ariaLabel="Pick showcase wallet"
            value={wallet}
            options={PRESET_OPTIONS}
            placeholder="Examples"
            onValueChange={(next) => {
              setWallet(next);
              void inspectWallet(next);
            }}
          />
          <GlassButton variant="primary" type="submit" disabled={loading || wallet.trim().length < 32}>
            {loading ? "Loading..." : "Load Proof"}
          </GlassButton>
        </form>
      </section>

      {error && <div className="error-box">{error}</div>}

      {snapshot && (
        <div className="app-two-col">
          {/* Shareable Blink Card Preview */}
          <section className="panel">
            <div className="panel-heading">
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                Shareable Proof Card (Solana Blink)
                <GlassTooltip
                  label="What is a Solana Blink?"
                  content="A link anyone can paste on X/Twitter or Telegram so traders can verify and anchor this wallet verdict in one click."
                />
              </span>
              <span className="meta-kv">Actions v2.2.1</span>
            </div>

            <div className="flag-card" style={{ padding: "18px", background: "var(--bg)", marginBottom: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                <span className="logo-tile">
                  <img src="/voucha.svg" alt="Voucha" />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "14.5px", fontWeight: 600, color: "var(--ink)" }}>
                    {blinkMeta?.title ?? "Voucha Wallet Proof"}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                    Real Profit Share: {(snapshot.audit.organic_profit_ratio * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              <p style={{ fontSize: "13px", color: "var(--ink-body)", margin: "0 0 14px", lineHeight: 1.55 }}>
                {blinkMeta?.description ??
                  "Save this verified audit permanently on Solana so anyone can check it before copying."}
              </p>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleBuildMemoTx}
                  disabled={anchorStage !== null}
                >
                  {anchorStage === "connecting"
                    ? "Connecting Wallet..."
                    : anchorStage === "building"
                      ? "Building Tx..."
                      : anchorStage === "signing"
                        ? "Approve in Wallet..."
                        : anchorStage === "confirming"
                          ? "Confirming on Devnet..."
                          : "Anchor Proof Onchain"}
                </button>
                <button type="button" className="btn btn-sm" onClick={handleCopyBlink}>
                  {copiedKey === "blink" ? "Link Copied" : "Copy Blink Link"}
                </button>
              </div>
            </div>
          </section>

          {/* Copyable Onchain Identifiers */}
          <section className="panel">
            <div className="panel-heading">
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                Onchain Receipt Hashes
                <GlassTooltip
                  label="About Onchain Receipt Hashes"
                  content="SHA-256 Evidence Merkle Root anchored via Solana Memo v1 transactions, plus an optional Anchor Verdict PDA derivation."
                />
              </span>
              <span className="meta-kv">Solana Mainnet</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "5px" }}>
                  <span>Verdict PDA (Anchor Spec · Offchain Derived)</span>
                  {snapshot.verdictPda && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 8px", height: "auto", fontSize: "11.5px" }}
                      onClick={() => copyValue("pda", snapshot.verdictPda!)}
                    >
                      {copiedKey === "pda" ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                  {snapshot.verdictPda ?? "N/A"}
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "5px" }}>
                  <span>Evidence Merkle Root</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 8px", height: "auto", fontSize: "11.5px" }}
                    onClick={() => copyValue("merkle", snapshot.audit.evidence_merkle_root)}
                  >
                    {copiedKey === "merkle" ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                  {snapshot.audit.evidence_merkle_root}
                </div>
              </div>

              <div>
                <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "5px" }}>
                  Memo Payload ({snapshot.memoReceipt.length} bytes)
                </div>
                <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                  {snapshot.memoReceipt}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      <GlassModal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        size="compact"
        title={`Anchored on ${txNetworkLabel}`}
        description={txMessage ?? `Memo attestation signed and broadcast to ${txNetworkLabel}.`}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setTxModalOpen(false)}>
              Close
            </button>
            {txExplorerUrl && (
              <a
                href={txExplorerUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary btn-sm"
                style={{ textDecoration: "none" }}
              >
                View on Solana Explorer
              </a>
            )}
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {txSignature && (
            <div>
              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "5px" }}>
                Devnet Transaction Signature
              </div>
              <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                {txSignature}
              </div>
            </div>
          )}
          {txBase64 && (
            <div>
              <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "5px" }}>
                Signed Memo Payload (Base64)
              </div>
              <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                {txBase64}
              </div>
            </div>
          )}
        </div>
      </GlassModal>
    </>
  );
}
