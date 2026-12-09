"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { GlassModal } from "@/components/liquid-glass/GlassModal";
import { GlassRangeSlider } from "@/components/liquid-glass/GlassRangeSlider";
import { GlassSwitch } from "@/components/liquid-glass/GlassSwitch";
import { MotionPagination } from "@/components/MotionPagination";
import { PrivyOnboardingControl } from "@/components/app-shell/PrivyOnboardingControl";
import {
  connectBrowserSolanaWallet,
  fundAgentVaultFromBrowserWallet,
} from "@/lib/solana-wallet-anchor";

interface AgentSettingsPayload {
  settings: {
    userId: string;
    onboardingCompleted: boolean;
    onboardingStep: 1 | 2 | 3 | 4;
    walletProvider: "session_vault" | "privy_tee" | "phantom_connected";
    connectedOwnerWallet: string | null;
    agentPublicKey: string | null;
    delegationStatus: "NOT_CONFIGURED" | "ACTIVE" | "PAUSED" | "REVOKED";
    executionMode: "paper" | "live";
    preset: "conservative" | "balanced" | "custom";
    guardrails: {
      maxPerTradeSol: number;
      maxDailySol: number;
      maxSlippageBps: number;
      sessionExpiryHours: number;
      expiresAtIso: string | null;
      allowedPrograms: string[];
    };
    veracityRules: {
      minOrganicProfitPct: number;
      minHoldTimeSec: number;
      blockWashLoops: boolean;
      autoRevokeOnDegrade: boolean;
      requireManualAboveSol: number | null;
    };
    notifications: {
      telegramLinked: boolean;
      telegramHandle: string | null;
      alertOnExecute: boolean;
      alertOnBlock: boolean;
      alertOnDegradeRevoke: boolean;
      alertOnDailyCap: boolean;
    };
  };
  wallet: {
    configured: boolean;
    signerSource: "user_vault" | "operator_fallback" | "none";
    publicKey: string | null;
    solBalance: number | null;
    network: "solana-mainnet" | "solana-devnet";
    maxPerTradeSol: number;
    maxDailySol: number;
    spentLast24hSol: number;
    remainingDailySol: number;
  };
  privy: {
    configured: boolean;
    appIdPresent: boolean;
    providerLabel: string;
  };
  mandates: Array<{
    walletAddress: string;
    displayName: string;
    status: "ACTIVE" | "REVOKED";
    maxPerTradeSol: number;
    dailyCapSol: number;
    copyLatencySec: number;
    autoRevokeOnDegrade: boolean;
    updatedAtIso: string;
    revokedReason?: string;
  }>;
  executions: Array<{
    id: string;
    timestampIso: string;
    actionType: string;
    walletAddress: string;
    displayName: string;
    verdict: string;
    solAmount: number;
    outputSummary: string;
    status: string;
    txSignature?: string;
    explorerUrl?: string;
    reason: string;
  }>;
}

function shorten(addr: string, head = 6, tail = 4): string {
  if (!addr || addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function formatExpiryCountdown(expiresAtIso: string | null): string {
  if (!expiresAtIso) return "Not active";
  const ms = Date.parse(expiresAtIso) - Date.now();
  if (ms <= 0) return "Expired";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `Expires in ${days}d ${remHours}h`;
  }
  const mins = Math.max(1, Math.floor((ms % 3_600_000) / 60_000));
  return `Expires in ${hours}h ${mins}m`;
}

function formatStatusLabel(status: string): string {
  if (status === "ACTIVE") return "Active";
  if (status === "PAUSED") return "Paused";
  if (status === "REVOKED") return "Revoked";
  return "Setup Needed";
}

function formatExecutionAction(actionType: string): string {
  if (actionType === "AUTONOMOUS_SWAP") return "Swap Executed";
  if (actionType === "AUTONOMOUS_ANCHOR") return "Proof / Vault";
  if (actionType === "POLICY_REFUSAL") return "Blocked";
  if (actionType === "MANDATE_AUTO_REVOKE") return "Revoked / Paused";
  return "Activity";
}

export function AgentSettingsView() {
  const [data, setData] = useState<AgentSettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawDest, setWithdrawDest] = useState("");
  const [fundAmountSol, setFundAmountSol] = useState(0.05);
  const [mandatePage, setMandatePage] = useState(1);
  const [logPage, setLogPage] = useState(1);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/agent/settings", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load agent settings.");
      const json = (await res.json()) as AgentSettingsPayload;
      setData(json);
      if (json.settings.delegationStatus === "NOT_CONFIGURED") {
        setShowWizard(true);
      }
      if (json.settings.connectedOwnerWallet && !withdrawDest) {
        setWithdrawDest(json.settings.connectedOwnerWallet);
      }
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Failed to load settings.",
      });
    } finally {
      setLoading(false);
    }
  }, [withdrawDest]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const patchSettings = async (patch: Record<string, unknown>, toast?: string) => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/v1/agent/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = (await res.json()) as AgentSettingsPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to save settings.");
      setData(json);
      if (toast) setBanner({ kind: "ok", text: toast });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update settings.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleProvisionVault = async (opts?: {
    preset?: "conservative" | "balanced" | "custom";
    executionMode?: "paper" | "live";
    connectedOwnerWallet?: string | null;
  }) => {
    setBusyAction("provision");
    setBanner(null);
    try {
      const res = await fetch("/api/v1/agent/settings/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletProvider: "session_vault",
          preset: opts?.preset ?? data?.settings.preset ?? "balanced",
          executionMode: opts?.executionMode ?? data?.settings.executionMode ?? "paper",
          connectedOwnerWallet:
            opts?.connectedOwnerWallet !== undefined
              ? opts.connectedOwnerWallet
              : data?.settings.connectedOwnerWallet ?? null,
        }),
      });
      const json = (await res.json()) as AgentSettingsPayload & {
        error?: string;
        newlyCreated?: boolean;
        publicKey?: string;
      };
      if (!res.ok) throw new Error(json.error ?? "Failed to provision agent wallet.");
      setData(json);
      setShowWizard(false);
      setBanner({
        kind: "ok",
        text: json.newlyCreated
          ? `Isolated Solana agent vault created (${shorten(json.publicKey ?? "")}) and scoped delegation is now active.`
          : "Scoped agent delegation activated.",
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Provisioning failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConnectPhantom = async () => {
    setBusyAction("phantom");
    setBanner(null);
    try {
      const { publicKey, providerName } = await connectBrowserSolanaWallet();
      setWithdrawDest(publicKey);
      await patchSettings(
        { connectedOwnerWallet: publicKey },
        `Connected ${providerName} (${shorten(publicKey)}) as your owner wallet for 1-click deposits and withdrawals.`,
      );
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not connect browser wallet.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleFundFromPhantom = async () => {
    const dest = data?.wallet.publicKey;
    if (!dest) {
      setBanner({ kind: "err", text: "Create your isolated Solana vault first." });
      return;
    }
    setBusyAction("fund");
    setBanner(null);
    try {
      const result = await fundAgentVaultFromBrowserWallet({
        destinationAddress: dest,
        amountSol: fundAmountSol,
      });
      await loadState();
      setBanner({
        kind: "ok",
        text: `Funded ${fundAmountSol} SOL into your isolated agent vault. Tx confirmed (${shorten(result.signature, 8, 6)}).`,
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Deposit transaction cancelled or failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelegationAction = async (action: "pause" | "resume" | "revoke") => {
    setBusyAction(action);
    setBanner(null);
    try {
      const res = await fetch("/api/v1/agent/settings/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json()) as AgentSettingsPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Action failed.");
      setData(json);
      setBanner({
        kind: "ok",
        text:
          action === "revoke"
            ? "Emergency Kill Switch triggered — signer delegation revoked immediately."
            : action === "pause"
              ? "Autonomous execution paused. Voucha will research and alert only."
              : "Autonomous execution resumed under your active guardrails.",
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not update delegation status.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWithdraw = async () => {
    if (!withdrawDest.trim()) return;
    setBusyAction("withdraw");
    setBanner(null);
    try {
      const res = await fetch("/api/v1/agent/settings/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destinationAddress: withdrawDest.trim() }),
      });
      const json = (await res.json()) as AgentSettingsPayload & {
        error?: string;
        withdrawal?: { withdrawnSol: number; signature: string };
      };
      if (!res.ok) throw new Error(json.error ?? "Withdrawal failed.");
      setData(json);
      setWithdrawModalOpen(false);
      setBanner({
        kind: "ok",
        text: `Withdrew ${json.withdrawal?.withdrawnSol ?? 0} SOL back to ${shorten(withdrawDest.trim())}.`,
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Withdrawal failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeMandate = async (walletAddress: string) => {
    setBusyAction(`revoke-${walletAddress}`);
    try {
      const res = await fetch("/api/v1/agent/mandates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          walletAddress,
          reason: "Revoked manually from Agent Settings",
        }),
      });
      if (!res.ok) throw new Error("Failed to revoke mandate.");
      await loadState();
      setBanner({ kind: "ok", text: `Revoked copy mandate for ${shorten(walletAddress)}.` });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not revoke mandate.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportAuditLog = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data.executions, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voucha-agent-audit-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const spendPct = useMemo(() => {
    if (!data) return 0;
    const max = data.wallet.maxDailySol || 0.05;
    return Math.min(100, Math.round((data.wallet.spentLast24hSol / max) * 100));
  }, [data]);

  const mandates = data?.mandates ?? [];
  const executions = data?.executions ?? [];
  const mandatesTotalPages = Math.max(1, Math.ceil(mandates.length / 10));
  const pagedMandates = mandates.slice((mandatePage - 1) * 10, mandatePage * 10);
  const logTotalPages = Math.max(1, Math.ceil(executions.length / 10));
  const pagedLogs = executions.slice((logPage - 1) * 10, logPage * 10);

  if (loading || !data) {
    return (
      <div className="app-content-container">
        <AppPageHeader
          title="Agent Settings & Permissions"
          description="Loading your scoped Solana agent wallet, guardrails, and audit history..."
        />
        <div className="card" style={{ padding: "28px", color: "var(--muted)" }}>
          Loading Agent Settings...
        </div>
      </div>
    );
  }

  const { settings, wallet, privy } = data;
  const isActive = settings.delegationStatus === "ACTIVE";
  const isPaused = settings.delegationStatus === "PAUSED";

  return (
    <div className="app-content-container">
      <AppPageHeader
        title="Agent Settings & Permissions"
        description="Configure Voucha to research, monitor, decide, and act within hard Solana guardrails—zero CLI required."
        action={
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <GlassButton
              variant="default"
              size="sm"
              onClick={() => setShowWizard((v) => !v)}
            >
              {showWizard ? "Hide Quick Setup" : "2-Min Guided Setup"}
            </GlassButton>
            <Link href="/app">
              <GlassButton variant="primary" size="sm">
                Open Voucha Agent
              </GlassButton>
            </Link>
          </div>
        }
      />

      {banner && (
        <div
          className={`settings-banner ${banner.kind === "err" ? "settings-banner-err" : "settings-banner-ok"}`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            className="settings-banner-close"
            onClick={() => setBanner(null)}
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* GUIDED <2-MINUTE NORMIE ONBOARDING FLOW */}
      {showWizard && (
        <section className="card settings-wizard-card">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-section-title">Set Up Your Autonomous Agent in Under 2 Minutes</h2>
              <p className="settings-section-sub">
                Four simple steps—no seed phrases, no terminal commands, and revocable in 1 click.
              </p>
            </div>
            <span className="settings-pill settings-pill-accent">
              {settings.executionMode === "paper" ? "Paper Mode ($0 required)" : "Live Mainnet"}
            </span>
          </div>

          <div className="settings-wizard-grid">
            {/* Step 1 */}
            <div className={`settings-step-card ${wallet.configured ? "is-done" : ""}`}>
              <div className="settings-step-num">Step 1 · 25s</div>
              <h3>Provision Agent Wallet</h3>
              <p>
                Create an isolated, encrypted Solana vault just for your agent—or connect Phantom/Solflare for 1-click deposits.
              </p>
              <div className="settings-step-actions">
                <PrivyOnboardingControl onSynced={loadState} onBanner={setBanner} />
                <GlassButton
                  variant={wallet.configured ? "default" : "primary"}
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => handleProvisionVault()}
                >
                  {busyAction === "provision"
                    ? "Provisioning..."
                    : wallet.configured
                      ? `Vault Ready (${shorten(wallet.publicKey ?? "")})`
                      : "Create Isolated Solana Vault"}
                </GlassButton>
                <GlassButton
                  variant="default"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={handleConnectPhantom}
                >
                  {settings.connectedOwnerWallet
                    ? `Owner: ${shorten(settings.connectedOwnerWallet)}`
                    : "Connect Phantom / Solflare"}
                </GlassButton>
              </div>
            </div>

            {/* Step 2 */}
            <div className="settings-step-card">
              <div className="settings-step-num">Step 2 · 20s</div>
              <h3>Pick Guardrail Preset</h3>
              <p>
                Hard spending caps and CoinGecko organic profit floors enforced before any trade signs.
              </p>
              <div className="settings-preset-row">
                <button
                  type="button"
                  className={`settings-preset-btn ${settings.preset === "conservative" ? "is-selected" : ""}`}
                  onClick={() =>
                    patchSettings({ preset: "conservative" }, "Applied Conservative guardrails (0.01 SOL/tx, 80% organic floor).")
                  }
                >
                  <strong>Conservative</strong>
                  <span>0.01 SOL/tx · 0.03/day · 80% floor</span>
                </button>
                <button
                  type="button"
                  className={`settings-preset-btn ${settings.preset === "balanced" ? "is-selected" : ""}`}
                  onClick={() =>
                    patchSettings({ preset: "balanced" }, "Applied Balanced guardrails (0.02 SOL/tx, 70% organic floor).")
                  }
                >
                  <strong>Balanced</strong>
                  <span>0.02 SOL/tx · 0.05/day · 70% floor</span>
                </button>
              </div>
            </div>

            {/* Step 3 */}
            <div className="settings-step-card">
              <div className="settings-step-num">Step 3 · 30s</div>
              <h3>Choose Execution Mode</h3>
              <p>
                Test the full loop with live Jupiter quotes at $0 cost in Paper Mode, or switch to Live Mainnet with a small cap.
              </p>
              <div className="settings-step-actions">
                <GlassButton
                  variant={settings.executionMode === "paper" ? "primary" : "default"}
                  size="sm"
                  onClick={() =>
                    patchSettings(
                      { executionMode: "paper" },
                      "Switched to Paper / Simulation Mode (live quotes, 0 SOL spent).",
                    )
                  }
                >
                  Paper Mode ($0)
                </GlassButton>
                <GlassButton
                  variant={settings.executionMode === "live" ? "primary" : "default"}
                  size="sm"
                  onClick={() =>
                    patchSettings(
                      { executionMode: "live" },
                      "Switched to Live Mainnet Execution (enforces your SOL caps).",
                    )
                  }
                >
                  Live Mainnet
                </GlassButton>
              </div>
            </div>

            {/* Step 4 */}
            <div className="settings-step-card">
              <div className="settings-step-num">Step 4 · 20s</div>
              <h3>Link Alerts & Activate</h3>
              <p>
                Connect Telegram for proactive degradation alerts, then approve your scoped session.
              </p>
              <div className="settings-step-actions">
                <a
                  href="https://t.me/thevouchabot?start=settings"
                  target="_blank"
                  rel="noreferrer"
                  onClick={() =>
                    void patchSettings({
                      notifications: { telegramLinked: true },
                    })
                  }
                >
                  <GlassButton variant="default" size="sm">
                    Link @thevouchabot
                  </GlassButton>
                </a>
                <GlassButton
                  variant="primary"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => handleProvisionVault()}
                >
                  {isActive ? "Active & Ready" : "Approve & Activate"}
                </GlassButton>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 1: AGENT WALLET & STATUS HEADER (TRUST BAR) */}
      <section className="card settings-trust-bar">
        <div className="settings-trust-top">
          <div className="settings-trust-identity">
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span
                className={`settings-status-badge ${
                  isActive ? "is-active" : isPaused ? "is-paused" : "is-revoked"
                }`}
              >
                {formatStatusLabel(settings.delegationStatus)}
              </span>
              <span className="settings-pill">{privy.providerLabel}</span>
              <span className="settings-pill">
                {wallet.network === "solana-devnet" ? "Solana Devnet" : "Solana Mainnet"}
              </span>
              <span className="settings-expiry-text">
                {formatExpiryCountdown(settings.guardrails.expiresAtIso)}
              </span>
            </div>

            <div className="settings-wallet-address-row">
              {wallet.publicKey ? (
                <>
                  <span className="settings-wallet-key">{wallet.publicKey}</span>
                  <button
                    type="button"
                    className="settings-inline-btn"
                    onClick={() => {
                      void navigator.clipboard.writeText(wallet.publicKey ?? "");
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 1800);
                    }}
                  >
                    {copiedKey ? "Copied" : "Copy"}
                  </button>
                  <a
                    href={`https://solscan.io/account/${wallet.publicKey}`}
                    target="_blank"
                    rel="noreferrer"
                    className="settings-inline-btn"
                  >
                    Solscan
                  </a>
                </>
              ) : (
                <span style={{ color: "var(--muted)", fontSize: "13px" }}>
                  No agent vault provisioned yet — click &ldquo;Create Isolated Solana Vault&rdquo; above.
                </span>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px" }}>
            <PrivyOnboardingControl onSynced={loadState} onBanner={setBanner} />
            <div className="settings-mode-toggle">
            <button
              type="button"
              className={`settings-mode-btn ${settings.executionMode === "paper" ? "is-active" : ""}`}
              onClick={() =>
                patchSettings({ executionMode: "paper" }, "Paper / Simulation Mode enabled (0 SOL risked).")
              }
            >
              Paper Mode
            </button>
            <button
              type="button"
              className={`settings-mode-btn ${settings.executionMode === "live" ? "is-active" : ""}`}
              onClick={() =>
                patchSettings({ executionMode: "live" }, "Live Mainnet Execution enabled.")
              }
            >
              Live Mainnet
            </button>
            </div>
          </div>
        </div>

        <div className="settings-telemetry-grid">
          <div className="settings-metric-box">
            <div className="settings-metric-label">Vault Balance</div>
            <div className="settings-metric-value">
              {wallet.solBalance !== null ? `${wallet.solBalance.toFixed(4)} SOL` : "0.0000 SOL"}
            </div>
            <div className="settings-metric-sub">
              {settings.connectedOwnerWallet
                ? `Owner: ${shorten(settings.connectedOwnerWallet)}`
                : "Deposit SOL or run Paper Mode"}
            </div>
          </div>

          <div className="settings-metric-box settings-metric-wide">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <div className="settings-metric-label">24-Hour Rolling Spend Meter</div>
              <div className="settings-metric-sub">
                {wallet.spentLast24hSol.toFixed(4)} / {settings.guardrails.maxDailySol.toFixed(3)} SOL used
              </div>
            </div>
            <div className="settings-meter-track">
              <div className="settings-meter-fill" style={{ width: `${spendPct}%` }} />
            </div>
            <div className="settings-metric-sub">
              Remaining today: {wallet.remainingDailySol.toFixed(4)} SOL · Per-trade ceiling:{" "}
              {settings.guardrails.maxPerTradeSol.toFixed(3)} SOL
            </div>
          </div>
        </div>

        <div className="settings-kill-row">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <GlassButton
              variant="default"
              size="sm"
              disabled={!wallet.publicKey || busyAction !== null}
              onClick={handleFundFromPhantom}
            >
              {busyAction === "fund" ? "Funding..." : `Fund ${fundAmountSol} SOL via Wallet`}
            </GlassButton>
            <select
              aria-label="Deposit amount"
              className="settings-mini-select"
              value={fundAmountSol}
              onChange={(e) => setFundAmountSol(Number(e.target.value))}
            >
              <option value={0.02}>0.02 SOL</option>
              <option value={0.05}>0.05 SOL</option>
              <option value={0.1}>0.10 SOL</option>
            </select>
            <GlassButton
              variant="default"
              size="sm"
              disabled={!wallet.publicKey || busyAction !== null}
              onClick={() => setWithdrawModalOpen(true)}
            >
              Withdraw All SOL
            </GlassButton>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {isActive ? (
              <GlassButton
                variant="default"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => handleDelegationAction("pause")}
              >
                Pause Agent
              </GlassButton>
            ) : (
              <GlassButton
                variant="primary"
                size="sm"
                disabled={busyAction !== null}
                onClick={() =>
                  wallet.configured ? handleDelegationAction("resume") : handleProvisionVault()
                }
              >
                {wallet.configured ? "Resume Agent" : "Activate Agent"}
              </GlassButton>
            )}
            <button
              type="button"
              className="settings-danger-btn"
              disabled={busyAction !== null || settings.delegationStatus === "REVOKED"}
              onClick={() => handleDelegationAction("revoke")}
            >
              Revoke Signer Immediately
            </button>
          </div>
        </div>
      </section>

      {/* SECTION 2 & 3: SPENDING PERMISSIONS + VERACITY DECISION RULES */}
      <div className="settings-two-col">
        <section className="card settings-panel">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-section-title">Spending & Execution Guardrails</h2>
              <p className="settings-section-sub">
                Enforced server-side before any transaction is built or signed.
              </p>
            </div>
            {saving && <span className="settings-saving-tag">Saving...</span>}
          </div>

          <div className="settings-control-stack">
            <GlassRangeSlider
              label="Max Trade Size (SOL)"
              valueLabel={`${settings.guardrails.maxPerTradeSol.toFixed(3)} SOL`}
              min={0.005}
              max={0.1}
              step={0.005}
              value={settings.guardrails.maxPerTradeSol}
              onChange={(val) =>
                void patchSettings({ guardrails: { maxPerTradeSol: Number(val.toFixed(3)) } })
              }
            />

            <GlassRangeSlider
              label="24-Hour Rolling Budget Cap (SOL)"
              valueLabel={`${settings.guardrails.maxDailySol.toFixed(3)} SOL`}
              min={0.01}
              max={0.25}
              step={0.01}
              value={settings.guardrails.maxDailySol}
              onChange={(val) =>
                void patchSettings({ guardrails: { maxDailySol: Number(val.toFixed(3)) } })
              }
            />

            <div className="settings-pill-group">
              <div className="settings-control-label">Max Slippage Ceiling</div>
              <div className="settings-pill-row">
                {[50, 100, 150, 300].map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    className={`settings-choice-pill ${
                      settings.guardrails.maxSlippageBps === bps ? "is-selected" : ""
                    }`}
                    onClick={() => void patchSettings({ guardrails: { maxSlippageBps: bps } })}
                  >
                    {(bps / 100).toFixed(1)}%
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-pill-group">
              <div className="settings-control-label">Session Auto-Expiry</div>
              <div className="settings-pill-row">
                {[
                  { h: 24, label: "24 Hours" },
                  { h: 168, label: "7 Days" },
                  { h: 720, label: "30 Days" },
                ].map((opt) => (
                  <button
                    key={opt.h}
                    type="button"
                    className={`settings-choice-pill ${
                      settings.guardrails.sessionExpiryHours === opt.h ? "is-selected" : ""
                    }`}
                    onClick={() =>
                      void patchSettings({ guardrails: { sessionExpiryHours: opt.h } })
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-programs-box">
              <div className="settings-control-label">Allowed Onchain Programs</div>
              <div className="settings-program-row">
                <span>Jupiter Aggregator v6</span>
                <span className="settings-prog-allow">Allowed</span>
              </div>
              <div className="settings-program-row">
                <span>SPL Memo v2 (Audit Receipts)</span>
                <span className="settings-prog-allow">Allowed</span>
              </div>
              <div className="settings-program-row">
                <span>Arbitrary SOL / Token Transfers</span>
                <span className="settings-prog-block">Blocked by Policy</span>
              </div>
            </div>
          </div>
        </section>

        <section className="card settings-panel">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-section-title">Veracity & Copy-Trade Decision Rules</h2>
              <p className="settings-section-sub">
                Live CoinGecko Dual-Gate thresholds Voucha enforces before acting.
              </p>
            </div>
          </div>

          <div className="settings-control-stack">
            <GlassRangeSlider
              label="Minimum Organic Profit Share"
              valueLabel={`${settings.veracityRules.minOrganicProfitPct}%`}
              min={50}
              max={95}
              step={5}
              value={settings.veracityRules.minOrganicProfitPct}
              onChange={(val) =>
                void patchSettings({
                  veracityRules: { minOrganicProfitPct: Math.round(val) },
                })
              }
            />

            <div className="settings-pill-group">
              <div className="settings-control-label">Minimum Copy-Window Hold Time</div>
              <div className="settings-pill-row">
                {[5, 15, 30, 60].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`settings-choice-pill ${
                      settings.veracityRules.minHoldTimeSec === sec ? "is-selected" : ""
                    }`}
                    onClick={() =>
                      void patchSettings({ veracityRules: { minHoldTimeSec: sec } })
                    }
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-switch-list">
              <GlassSwitch
                label="Block Wash Loops & Anomalous Swaps"
                description="Automatically refuse traders showing rapid self-trading or circular wash swaps."
                checked={settings.veracityRules.blockWashLoops}
                onChange={(checked) =>
                  void patchSettings({ veracityRules: { blockWashLoops: checked } })
                }
              />

              <GlassSwitch
                label="Auto-Revoke Mandate on Degradation"
                description="If a Safe to Copy trader flips to Mixed or Staged, revoke their mandate and alert Telegram."
                checked={settings.veracityRules.autoRevokeOnDegrade}
                onChange={(checked) =>
                  void patchSettings({ veracityRules: { autoRevokeOnDegrade: checked } })
                }
              />

              <GlassSwitch
                label="Require Manual Confirmation Above 0.02 SOL"
                description="Auto-execute small trades under 0.02 SOL; require manual approval above it."
                checked={settings.veracityRules.requireManualAboveSol !== null}
                onChange={(checked) =>
                  void patchSettings({
                    veracityRules: { requireManualAboveSol: checked ? 0.02 : null },
                  })
                }
              />
            </div>
          </div>
        </section>
      </div>

      {/* SECTION 4: TELEGRAM ALERTS & ACTIVE MANDATES */}
      <div className="settings-two-col">
        <section className="card settings-panel">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-section-title">Telegram Guardian Alerts</h2>
              <p className="settings-section-sub">
                Push notifications via @thevouchabot when your agent acts or blocks a scam.
              </p>
            </div>
            <a
              href="https://t.me/thevouchabot?start=settings"
              target="_blank"
              rel="noreferrer"
              onClick={() =>
                void patchSettings({ notifications: { telegramLinked: true } })
              }
            >
              <GlassButton variant="default" size="sm">
                {settings.notifications.telegramLinked ? "Linked · Open Bot" : "Connect @thevouchabot"}
              </GlassButton>
            </a>
          </div>

          <div className="settings-switch-list">
            <GlassSwitch
              label="Trade Executed Receipts"
              description="Send Solscan link and swap summary after every bounded trade."
              checked={settings.notifications.alertOnExecute}
              onChange={(checked) =>
                void patchSettings({ notifications: { alertOnExecute: checked } })
              }
            />
            <GlassSwitch
              label="Staged PnL & Scam Blocks"
              description="Notify whenever Voucha blocks a transfer-seeded or wash-trading wallet."
              checked={settings.notifications.alertOnBlock}
              onChange={(checked) =>
                void patchSettings({ notifications: { alertOnBlock: checked } })
              }
            />
            <GlassSwitch
              label="Trader Degraded & Auto-Revoked"
              description="Immediate alert when a watched trader loses Safe to Copy status."
              checked={settings.notifications.alertOnDegradeRevoke}
              onChange={(checked) =>
                void patchSettings({ notifications: { alertOnDegradeRevoke: checked } })
              }
            />
            <GlassSwitch
              label="Daily Budget Cap Reached"
              description="Alert when your 24-hour rolling SOL limit pauses further buys."
              checked={settings.notifications.alertOnDailyCap}
              onChange={(checked) =>
                void patchSettings({ notifications: { alertOnDailyCap: checked } })
              }
            />
          </div>
        </section>

        <section className="card settings-panel">
          <div className="settings-section-head">
            <div>
              <h2 className="settings-section-title">Active Copy Mandates ({mandates.length})</h2>
              <p className="settings-section-sub">
                Traders authorized under your policy rules with 1-click revocation.
              </p>
            </div>
            <Link href="/app/leaderboard">
              <GlassButton variant="default" size="sm">
                Browse Verified Traders
              </GlassButton>
            </Link>
          </div>

          {pagedMandates.length === 0 ? (
            <div className="settings-empty-box">
              No active copy mandates yet. Audit any trader in Voucha Agent (like Naruza) and tap
              &ldquo;Enable Copy Mandate&rdquo; to monitor and act automatically.
            </div>
          ) : (
            <div className="settings-list">
              {pagedMandates.map((m) => (
                <div key={m.walletAddress} className="settings-list-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "14px" }}>{m.displayName}</div>
                    <div className="settings-metric-sub">
                      {shorten(m.walletAddress)} · Cap {m.maxPerTradeSol} SOL/tx · {m.copyLatencySec}s window
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <span
                      className={`settings-status-badge ${
                        m.status === "ACTIVE" ? "is-active" : "is-revoked"
                      }`}
                    >
                      {m.status === "ACTIVE" ? "Active" : "Revoked"}
                    </span>
                    {m.status === "ACTIVE" && (
                      <button
                        type="button"
                        className="settings-inline-btn"
                        disabled={busyAction === `revoke-${m.walletAddress}`}
                        onClick={() => handleRevokeMandate(m.walletAddress)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {mandatesTotalPages > 1 && (
                <MotionPagination
                  currentPage={mandatePage}
                  totalItems={mandates.length}
                  pageSize={10}
                  onPageChange={setMandatePage}
                />
              )}
            </div>
          )}
        </section>
      </div>

      {/* SECTION 5: VERIFIABLE AUDIT LOG */}
      <section className="card settings-panel">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-section-title">Verifiable Action & Refusal Audit Log</h2>
            <p className="settings-section-sub">
              Every autonomous swap, Paper Mode simulation, policy refusal, and kill-switch event.
            </p>
          </div>
          <GlassButton
            variant="default"
            size="sm"
            disabled={executions.length === 0}
            onClick={handleExportAuditLog}
          >
            Export JSON
          </GlassButton>
        </div>

        {pagedLogs.length === 0 ? (
          <div className="settings-empty-box">
            No executions or refusals logged yet. Run an audit in Voucha Agent to test Paper Mode or Live execution.
          </div>
        ) : (
          <div className="settings-list">
            {pagedLogs.map((ex) => (
              <div key={ex.id} className="settings-list-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <span
                      className={`settings-status-badge ${
                        ex.status === "REFUSED"
                          ? "is-revoked"
                          : ex.actionType === "MANDATE_AUTO_REVOKE"
                            ? "is-paused"
                            : "is-active"
                      }`}
                    >
                      {formatExecutionAction(ex.actionType)}
                    </span>
                    <strong style={{ fontSize: "14px" }}>{ex.displayName}</strong>
                    <span className="settings-metric-sub">
                      {new Date(ex.timestampIso).toLocaleString()}
                    </span>
                  </div>
                  <div className="settings-metric-sub" style={{ marginTop: "4px" }}>
                    {ex.outputSummary} — {ex.reason}
                  </div>
                </div>
                {ex.explorerUrl && (
                  <a
                    href={ex.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="settings-inline-btn"
                  >
                    Explorer
                  </a>
                )}
              </div>
            ))}
            {logTotalPages > 1 && (
              <MotionPagination
                currentPage={logPage}
                totalItems={executions.length}
                pageSize={10}
                onPageChange={setLogPage}
              />
            )}
          </div>
        )}
      </section>

      {/* WITHDRAWAL MODAL */}
      <GlassModal
        open={withdrawModalOpen}
        onClose={() => setWithdrawModalOpen(false)}
        title="Withdraw All SOL From Isolated Vault"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <p style={{ color: "var(--muted)", fontSize: "13px", margin: 0 }}>
            Sweep your remaining vault balance ({wallet.solBalance?.toFixed(4) ?? "0.0000"} SOL minus network fee) back to your main Solana wallet.
          </p>
          <input
            type="text"
            className="input"
            placeholder="Destination Solana wallet address..."
            value={withdrawDest}
            onChange={(e) => setWithdrawDest(e.target.value)}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <GlassButton variant="default" size="sm" onClick={() => setWithdrawModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton
              variant="primary"
              size="sm"
              disabled={busyAction === "withdraw" || withdrawDest.trim().length < 32}
              onClick={handleWithdraw}
            >
              {busyAction === "withdraw" ? "Withdrawing..." : "Confirm Withdrawal"}
            </GlassButton>
          </div>
        </div>
      </GlassModal>
    </div>
  );
}
