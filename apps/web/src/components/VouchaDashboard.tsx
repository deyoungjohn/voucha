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
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { GlassMenu } from "@/components/liquid-glass/GlassMenu";
import { GlassModal } from "@/components/liquid-glass/GlassModal";
import { GlassRangeSlider } from "@/components/liquid-glass/GlassRangeSlider";
import { GlassSelect } from "@/components/liquid-glass/GlassSelect";
import { GlassSwitch } from "@/components/liquid-glass/GlassSwitch";
import { GlassTooltip } from "@/components/liquid-glass/GlassTooltip";
import { MotionPagination } from "@/components/MotionPagination";
import { AgentActivity, type VouchaActivityItem, type VouchaTraceKind } from "@/components/AgentActivity";
import {
  Message,
  MessageAvatar,
  MessageBubble,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader,
} from "@/components/AgentMessage";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { anchorAuditOnDevnet, executeBoundedJupiterCopyTrade, type AnchorStage } from "@/lib/solana-wallet-anchor";

interface AgentLogicStep {
  id: string;
  sourceLabel: string;
  title: string;
  status: "ok" | "warn" | "blocked";
  detail: string;
}

interface AgentJupiterQuote {
  requestedSol: number;
  boundedSol: number;
  outputMint: string;
  outputSymbol: string;
  outAmountUi: string;
  slippageBps: number;
  priceImpactLabel: string;
  routeCount: number;
}

interface AgentComparisonSnapshot {
  walletAddress: string;
  displayName: string;
  verdictLabel: string;
  verdict: VouchaAuditResult["verdict"];
  copyTradeGate: VouchaAuditResult["copy_trade_gate"];
  realProfitUsd: string;
  reportedProfitUsd: string;
  realProfitShare: string;
  medianHoldTime: string;
  transferredTokenCount: number;
}

interface AuditApiPayload {
  kind?: "wallet_audit" | "chat_answer";
  mode?: "live" | "showcase";
  paymentMode?: string;
  identity?: SolanaIdentity;
  verdictPda?: string | null;
  audit?: VouchaAuditResult;
  memoReceipt?: string;
  receiptHash?: string;
  groundedReport?: string;
  agentAction?: string;
  agentPlan?: string;
  activeQuestion?: string;
  plannerModel?: string;
  reasoningModel?: string;
  durationSec?: number;
  agentTrace?: AgentLogicStep[];
  agentMemo?: string;
  suggestedFollowups?: string[];
  comparison?: {
    primary: AgentComparisonSnapshot;
    secondary: AgentComparisonSnapshot;
  } | null;
  jupiterQuote?: AgentJupiterQuote | null;
}

const LIVE_WORKING_TRACE: VouchaActivityItem[] = [
  {
    id: "live-plan",
    kind: "thinking",
    label: "Decoding request with strict JSON schema",
    detail: "Parsing intent, trader handles, .sol SNS domains, and policy guardrails.",
    meta: "Intent Planner",
  },
  {
    id: "live-identity",
    kind: "search",
    label: "Resolving trader identity & Bonfida .sol SNS",
    detail: "Checking 380+ attributed Solana KOLs and live SNS domain records.",
    meta: "Identity",
  },
  {
    id: "live-cg",
    kind: "read",
    label: "Querying CoinGecko Solana DEX balances & transfers",
    detail: "Separating genuine open-market DEX buys from free transfers and wash loops.",
    meta: "CoinGecko API",
  },
  {
    id: "live-gate",
    kind: "run",
    label: "Evaluating Dual-Gate policy & Jupiter routing",
    detail: "Checking organic profit ratio, hold-time copy window, and bounded swap quote.",
    meta: "Copy-Trade Gate",
  },
];

interface AgentTurn {
  id: string;
  prompt: string;
  createdAt: string;
  startedAtMs: number;
  status: "working" | "complete" | "error";
  payload?: AuditApiPayload;
  error?: string;
}

function formatTimeNow(): string {
  try {
    return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function mapStepsToBeuiItems(steps: AgentLogicStep[] | undefined): VouchaActivityItem[] {
  if (!steps?.length) return [];
  return steps.map((step): VouchaActivityItem => {
    let kind: VouchaTraceKind = "read";
    if (step.id === "intent_plan" || step.id === "copy_window") kind = "thinking";
    else if (step.id === "policy_action" || step.id === "direct_response") kind = "message";
    else if (step.id === "identity_search") kind = "search";
    else if (step.status === "blocked") kind = "blocked";
    else if (step.status === "warn") kind = "warn";
    return {
      id: step.id,
      kind,
      label: step.title,
      detail: step.detail,
      meta: step.sourceLabel,
    };
  });
}

interface ScopedAgentWalletData {
  status: {
    configured: boolean;
    publicKey: string | null;
    solBalance: number | null;
    network: "solana-mainnet" | "solana-devnet";
    maxPerTradeSol: number;
    maxDailySol: number;
    spentLast24hSol: number;
    remainingDailySol: number;
    activeMandateCount: number;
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
    solAmount: number;
    outputSummary: string;
    status: string;
    explorerUrl?: string;
    reason: string;
  }>;
}

interface AnchorState {
  status: "idle" | AnchorStage | "confirmed" | "error";
  message?: string;
  signature?: string;
  networkLabel?: "Solana Mainnet" | "Solana Devnet";
  explorerUrl?: string;
  signerAccount?: string;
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

function fmtHold(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "N/A";
  if (sec < 60) return `${Number(sec.toFixed(1))}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function humanVerdict(audit: VouchaAuditResult): {
  banner: string;
  badge: string;
  label: string;
  headline: string;
  pnlColor: string;
} {
  if (audit.verdict === "VERIFIED_COPYABLE") {
    return {
      banner: "verdict-allow",
      badge: "badge-allow",
      label: "Safe to Copy",
      headline: `${(audit.organic_profit_ratio * 100).toFixed(0)}% of profits came from real DEX buys, and trades stay open long enough to copy.`,
      pnlColor: "#4ade80",
    };
  }
  if (audit.verdict === "ORGANIC_BUT_UNCOPYABLE") {
    return {
      banner: "verdict-warn",
      badge: "badge-warn",
      label: "Too Fast to Copy (Sniper)",
      headline: `Profits are real, but trades close in ${audit.median_copy_window_sec ?? 0}s — faster than a human or copy-bot can follow.`,
      pnlColor: "#fbbf24",
    };
  }
  if (audit.verdict === "MIXED_PROVENANCE") {
    return {
      banner: "verdict-warn",
      badge: "badge-warn",
      label: "Mixed Signals — Be Careful",
      headline: "Some profits came from real trades, but a meaningful share came from unverified transfers or wash loops.",
      pnlColor: "#fbbf24",
    };
  }
  if (audit.verdict === "INSUFFICIENT_ACTIVITY") {
    return {
      banner: "verdict-neutral",
      badge: "badge-neutral",
      label: "Neutral — Not Enough Activity",
      headline: "Not enough recent Solana DEX trading activity to classify this wallet as copyable or staged.",
      pnlColor: "var(--ink)",
    };
  }
  return {
    banner: "verdict-block",
    badge: "badge-block",
    label: "Fake PnL — Do Not Copy",
    headline: `Only ${(audit.organic_profit_ratio * 100).toFixed(1)}% of reported profits came from real DEX buys. The rest looks staged or seeded.`,
    pnlColor: "#f87171",
  };
}

function humanFlag(flag: VouchaFlag): {
  severity: "danger" | "warn";
  title: string;
  summary: string;
  technical: string;
} {
  switch (flag.code) {
    case "DEV_HANDOFF":
      return {
        severity: "danger",
        title: `Free tokens from the ${flag.token_symbol} creator`,
        summary: `This wallet received ${flag.inbound_amount.toLocaleString("en-US")} ${flag.token_symbol} directly from the token developer before selling.`,
        technical: `DEV_HANDOFF · dev ${shorten(flag.developer_address)} -> mint ${shorten(flag.token_mint)}`,
      };
    case "TRANSFER_SEEDED_SUPPLY":
      return {
        severity: "danger",
        title: `Sold ${flag.token_symbol} without buying it`,
        summary: `${flag.unfunded_sell_pct}% of sold tokens were transferred in instead of bought on a DEX (${fmtUsd(flag.unfunded_pnl_usd)} removed from real profit).`,
        technical: `TRANSFER_SEEDED_SUPPLY · launchpad: ${flag.launchpad ?? "unknown"}`,
      };
    case "ANOMALOUS_TRADES_DETECTED":
      return {
        severity: "danger",
        title: "Suspicious swap activity detected",
        summary: `${flag.anomalous_trade_count} flagged swap(s) totaling ${fmtUsd(flag.anomalous_volume_usd)} (${flag.anomalous_volume_pct}% of volume).`,
        technical: `ANOMALOUS_TRADES_DETECTED · count=${flag.anomalous_trade_count}`,
      };
    case "WASH_LOOP_DETECTED":
      return {
        severity: "danger",
        title: "Self-trading / wash loop detected",
        summary: `${flag.wash_pair_count} matching buy/sell loop(s) within ${flag.max_block_delta} blocks (${fmtUsd(flag.wash_volume_usd)}).`,
        technical: `WASH_LOOP_DETECTED · pairs=${flag.wash_pair_count}, max_blocks=${flag.max_block_delta}`,
      };
    case "UNCOPYABLE_SNIPER":
      return {
        severity: "warn",
        title: "Exits too fast for copy-traders",
        summary: `Typical hold time is ${flag.median_copy_window_sec}s, below the ${flag.required_min_sec}s needed for your copy speed.`,
        technical: `UNCOPYABLE_SNIPER · median=${flag.median_copy_window_sec}s < ${flag.required_min_sec}s`,
      };
    case "HISTORICAL_PNL_OUTSIDE_WINDOW":
      return {
        severity: "warn",
        title: "No recent trades in the last 30 days",
        summary: `Wallet shows ${fmtUsd(flag.headline_realized_pnl_usd)} all-time profit, but hasn't traded in the current 30-day window.`,
        technical: "HISTORICAL_PNL_OUTSIDE_WINDOW · trades_in_window=0",
      };
    case "TRUNCATED_HISTORY":
      return {
        severity: "warn",
        title: "Very high activity wallet",
        summary: "Metrics reflect the most recent transaction pages within our live audit cap.",
        technical: `TRUNCATED_HISTORY · transfers=${flag.transfers_truncated}, trades=${flag.trades_truncated}`,
      };
  }
}

interface GroupedFlagItem {
  key: string;
  severity: "danger" | "warn";
  title: string;
  summary: string;
  technical: string;
}

function groupHumanFlags(flags: VouchaFlag[]): GroupedFlagItem[] {
  const seeded = flags.filter((f): f is Extract<VouchaFlag, { code: "TRANSFER_SEEDED_SUPPLY" }> => f.code === "TRANSFER_SEEDED_SUPPLY");
  const devHandoffs = flags.filter((f): f is Extract<VouchaFlag, { code: "DEV_HANDOFF" }> => f.code === "DEV_HANDOFF");
  const others = flags.filter((f) => f.code !== "TRANSFER_SEEDED_SUPPLY" && f.code !== "DEV_HANDOFF");

  const out: GroupedFlagItem[] = [];

  if (devHandoffs.length === 1) {
    out.push({ key: "dev-0", ...humanFlag(devHandoffs[0]) });
  } else if (devHandoffs.length > 1) {
    const syms = devHandoffs.slice(0, 4).map((f) => f.token_symbol).join(", ");
    out.push({
      key: "dev-grouped",
      severity: "danger",
      title: `Received free tokens from creators on ${devHandoffs.length} tokens`,
      summary: `Direct developer transfers detected before DEX sells (including ${syms}${devHandoffs.length > 4 ? ", ..." : ""}).`,
      technical: `DEV_HANDOFF × ${devHandoffs.length}`,
    });
  }

  if (seeded.length === 1) {
    out.push({ key: "seeded-0", ...humanFlag(seeded[0]) });
  } else if (seeded.length > 1) {
    const totalDeducted = seeded.reduce((acc, f) => acc + f.unfunded_pnl_usd, 0);
    const topSyms = [...seeded]
      .sort((a, b) => b.unfunded_pnl_usd - a.unfunded_pnl_usd)
      .slice(0, 4)
      .map((f) => f.token_symbol)
      .join(", ");
    out.push({
      key: "seeded-grouped",
      severity: "danger",
      title: `Sold ${seeded.length} tokens received via transfer instead of DEX buys`,
      summary: `${fmtUsd(totalDeducted)} removed from real profit across ${seeded.length} transferred tokens (top: ${topSyms}).`,
      technical: `TRANSFER_SEEDED_SUPPLY × ${seeded.length} · deducted ${fmtUsd(totalDeducted)}`,
    });
  }

  for (let i = 0; i < others.length; i++) {
    out.push({ key: `${others[i].code}-${i}`, ...humanFlag(others[i]) });
  }

  return out;
}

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

const PLATFORM_OPTIONS = [
  { value: "axiom", label: "Axiom" },
  { value: "gmgn", label: "GMGN" },
  { value: "photon", label: "Photon" },
  { value: "bullx", label: "BullX" },
  { value: "trojan", label: "Trojan" },
  { value: "unknown", label: "Other / Unknown" },
] as const;

export function VouchaDashboard() {
  const [walletInput, setWalletInput] = useState<string>("");
  const [copyLatencySec, setCopyLatencySec] = useState<number>(5);
  const [strictSniperFilter, setStrictSniperFilter] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<AuditApiPayload | null>(null);
  const [anchor, setAnchor] = useState<AnchorState>({ status: "idle" });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [proofModalOpen, setProofModalOpen] = useState<boolean>(false);
  const [proofMoreOpen, setProofMoreOpen] = useState<boolean>(false);
  const [tokenPage, setTokenPage] = useState<number>(1);
  const [noClaimNotice, setNoClaimNotice] = useState<string | null>(null);
  const [conversation, setConversation] = useState<AgentTurn[]>([]);
  const [selectedPresetWallet, setSelectedPresetWallet] = useState<string>("");
  const [liveTraceCount, setLiveTraceCount] = useState<number>(1);
  const [agentWallet, setAgentWallet] = useState<ScopedAgentWalletData | null>(null);
  const [autoActionBusy, setAutoActionBusy] = useState<string | null>(null);
  const [autoActionResult, setAutoActionResult] = useState<{
    turnId?: string;
    tone: "ok" | "error";
    message: string;
    explorerUrl?: string;
  } | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const [swapState, setSwapState] = useState<{
    status: "idle" | AnchorStage | "sent" | "error";
    message?: string;
    explorerUrl?: string;
  }>({ status: "idle" });

  // Screenshot-to-Audit state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [screenshotLoading, setScreenshotLoading] = useState<boolean>(false);
  const [extractedClaim, setExtractedClaim] = useState<ExtractedScreenshotClaim | null>(null);
  const [claimReconciliation, setClaimReconciliation] =
    useState<ScreenshotReconciliationResult | null>(null);

  async function runAudit(targetWallet: string, latency: number, displayPrompt?: string) {
    const trimmed = targetWallet.trim();
    if (!trimmed) return;
    const turnId = `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const userPrompt = (displayPrompt ?? trimmed).trim();
    const newTurn: AgentTurn = {
      id: turnId,
      prompt: userPrompt,
      createdAt: formatTimeNow(),
      startedAtMs: Date.now(),
      status: "working",
    };
    setConversation((prev) => [...prev, newTurn]);
    setWalletInput("");
    if (composerRef.current) {
      composerRef.current.style.height = "auto";
    }
    setLoading(true);
    setError(null);
    setAnchor({ status: "idle" });
    setSwapState({ status: "idle" });
    setTokenPage(1);
    requestAnimationFrame(() => {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    try {
      const isRawWallet = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed);
      const res = await fetch("/api/v1/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: trimmed,
          ...(isRawWallet ? { walletAddress: trimmed } : {}),
          ...(payload?.audit?.wallet_address ? { activeWallet: payload.audit?.wallet_address } : {}),
          latencySec: latency,
          maxSol: 0.05,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? `Agent investigation failed (${res.status})`;
        setConversation((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, status: "error", error: msg } : t)),
        );
      } else {
        const parsed = data as AuditApiPayload;
        setConversation((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, status: "complete", payload: parsed } : t)),
        );
        if (parsed.audit) {
          setPayload(parsed);
        }
      }
    } catch (err) {
      const msg = (err as Error).message;
      setConversation((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, status: "error", error: msg } : t)),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!loading) {
      setLiveTraceCount(1);
      return;
    }
    setLiveTraceCount(1);
    const timers = [
      window.setTimeout(() => setLiveTraceCount(2), 550),
      window.setTimeout(() => setLiveTraceCount(3), 1300),
      window.setTimeout(() => setLiveTraceCount(4), 2200),
    ];
    return () => timers.forEach(window.clearTimeout);
  }, [loading]);

  async function refreshAgentWallet() {
    try {
      const r = await fetch("/api/v1/agent/wallet", { cache: "no-store" });
      if (r.ok) {
        setAgentWallet((await r.json()) as ScopedAgentWalletData);
      }
    } catch {
      // ignore
    }
  }

  async function handleAutonomousExecute(
    action: "swap" | "anchor",
    targetWalletAddress?: string,
    turnId?: string,
  ) {
    const walletAddr = targetWalletAddress ?? payload?.audit?.wallet_address;
    if (!walletAddr) return;
    setAutoActionBusy(`${turnId ?? "active"}:${action}`);
    setAutoActionResult(null);
    try {
      const resp = await fetch("/api/v1/agent/autonomous-execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: walletAddr,
          action,
          amountSol: 0.005,
          latencySec: strictSniperFilter ? copyLatencySec : 1,
        }),
      });
      const json = (await resp.json()) as {
        error?: string;
        execution?: { outputSummary?: string; reason?: string; explorerUrl?: string; status?: string };
      };
      if (!resp.ok) {
        setAutoActionResult({ turnId, tone: "error", message: json.error ?? "Autonomous execution failed." });
      } else {
        setAutoActionResult({
          turnId,
          tone: json.execution?.status === "REFUSED" ? "error" : "ok",
          message: json.execution?.outputSummary ?? json.execution?.reason ?? "Action completed.",
          explorerUrl: json.execution?.explorerUrl,
        });
        void refreshAgentWallet();
      }
    } catch (err) {
      setAutoActionResult({
        turnId,
        tone: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAutoActionBusy(null);
    }
  }

  async function handleToggleMandate(walletAddress: string, currentlyActive: boolean) {
    setAutoActionBusy("mandate");
    setAutoActionResult(null);
    try {
      const resp = await fetch("/api/v1/agent/mandates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: currentlyActive ? "revoke" : "arm",
          walletAddress,
          maxPerTradeSol: 0.005,
          dailyCapSol: 0.02,
          copyLatencySec: strictSniperFilter ? copyLatencySec : 1,
          autoRevokeOnDegrade: true,
        }),
      });
      const json = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        setAutoActionResult({ tone: "error", message: json.error ?? "Could not update mandate." });
      } else {
        setAutoActionResult({
          tone: "ok",
          message: currentlyActive
            ? "Scoped copy-trade mandate revoked."
            : "Scoped mandate armed (0.005 SOL/trade · 0.02 SOL/24h · auto-revokes on degradation).",
        });
        void refreshAgentWallet();
      }
    } catch (err) {
      setAutoActionResult({
        tone: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAutoActionBusy(null);
    }
  }

  useEffect(() => {
    void refreshAgentWallet();
  }, []);

  useEffect(() => {
    const paramWallet =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("wallet")?.trim()
        : null;
    if (paramWallet && paramWallet.length >= 32) {
      setWalletInput(paramWallet);
      void runAudit(paramWallet, 5);
    }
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
      if (data.noClaimDetected || !data.extractedClaim) {
        setExtractedClaim(null);
        setClaimReconciliation(null);
        if (data.audit?.wallet_address) {
          setWalletInput(data.audit.wallet_address);
          setNoClaimNotice(
            "No PnL claim detected in this screenshot — ran a direct wallet audit on the detected address instead.",
          );
          void runAudit(data.audit.wallet_address, strictSniperFilter ? copyLatencySec : 1);
        } else {
          setNoClaimNotice(
            "No PnL claim detected in this screenshot. Upload a trading PnL card or paste a Solana wallet address above.",
          );
        }
      } else {
        setNoClaimNotice(null);
        setExtractedClaim(data.extractedClaim as ExtractedScreenshotClaim);
        setClaimReconciliation(data.reconciliation as ScreenshotReconciliationResult | null);
      }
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
        setError(data.error ?? "Failed to verify screenshot claim.");
        return;
      }
      setClaimReconciliation(data.reconciliation as ScreenshotReconciliationResult | null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScreenshotLoading(false);
    }
  }

  async function handleCopyTradeSwap(quoteOverride?: AgentJupiterQuote | null) {
    const quote = quoteOverride ?? payload?.jupiterQuote;
    if (!quote) return;
    setSwapState({ status: "connecting" });
    try {
      const res = await executeBoundedJupiterCopyTrade({
        outputMint: quote.outputMint,
        amountSol: quote.boundedSol,
        slippageBps: quote.slippageBps,
        onStage: (stage) => setSwapState({ status: stage }),
      });
      setSwapState({
        status: "sent",
        message: "Bounded Jupiter copy-trade submitted on Solana Mainnet.",
        explorerUrl: res.explorerUrl,
      });
    } catch (err) {
      setSwapState({
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async function handleAnchorOnchain() {
    if (!payload?.audit) return;
    setAnchor({ status: "connecting" });
    try {
      const result = await anchorAuditOnDevnet({
        walletAddress: payload.audit?.wallet_address,
        onStage: (stage) => setAnchor({ status: stage }),
      });
      setProofMoreOpen(false);
      setAnchor({
        status: "confirmed",
        message: result.confirmed
          ? `Confirmed on ${result.networkLabel} via ${shorten(result.signerAccount)}.`
          : `Submitted to ${result.networkLabel} via ${shorten(result.signerAccount)}.`,
        signature: result.signature,
        networkLabel: result.networkLabel,
        explorerUrl: result.explorerUrl,
        signerAccount: result.signerAccount,
        unsignedTxBase64: result.unsignedTxBase64,
      });
    } catch (err) {
      setAnchor({
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function copyValue(key: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  }

  function handleShareAuditLink() {
    if (!payload || typeof window === "undefined") return;
    const auditUrl = `${window.location.origin}/app?wallet=${encodeURIComponent(payload.audit?.wallet_address ?? "")}`;
    copyValue("audit-link", auditUrl);
  }

  const audit = payload?.audit;
  const verdict = audit ? humanVerdict(audit) : null;

  const headlineTotal = audit?.headline_realized_pnl_usd ?? 0;
  const organicPct =
    headlineTotal > 0
      ? Math.min(100, Math.max(0, (audit!.organic_realized_pnl_usd / headlineTotal) * 100))
      : 0;
  const seededTotal =
    audit?.token_breakdowns.reduce((acc, t) => acc + t.transfer_seeded_pnl_usd, 0) ?? 0;
  const seededPct =
    headlineTotal > 0 ? Math.min(100 - organicPct, (seededTotal / headlineTotal) * 100) : 0;
  const washPct = Math.max(0, 100 - organicPct - seededPct);

  return (
    <div>
      {/* Unified Agent Workspace: Appending BeUI Message Thread + Standard Agent Chatbox */}
      <section className="panel agent-workspace-panel" style={{ marginBottom: "16px", overflow: "visible" }}>
        {conversation.length > 0 && (
          <div className="agent-thread-shell">
            <div className="agent-thread-topbar">
              <span className="agent-thread-title">Voucha Agent</span>
              <div className="agent-thread-topbar-right">
                <span className="meta-kv">Data by CoinGecko API</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={loading}
                  onClick={() => {
                    setConversation([]);
                    setPayload(null);
                    setError(null);
                    setAutoActionResult(null);
                  }}
                >
                  New chat
                </button>
              </div>
            </div>

            <MessageGroup spacing="default" className="agent-thread-messages">
              {conversation.map((turn, turnIdx) => {
                const isLastTurn = turnIdx === conversation.length - 1;
                const turnPayload = turn.payload;
                const turnAudit = turnPayload?.audit;
                const turnVerdict = turnAudit ? humanVerdict(turnAudit) : null;
                const turnActionResult =
                  autoActionResult && autoActionResult.turnId === turn.id ? autoActionResult : null;

                return (
                  <div key={turn.id} className="agent-turn-pair">
                    <Message from="user" animateIn={true}>
                      <MessageAvatar from="user" label="You" />
                      <MessageContent>
                        <MessageHeader author="You" timestamp={turn.createdAt} />
                        <MessageBubble from="user" variant="solid">
                          <div className="agent-user-prompt-text">{turn.prompt}</div>
                        </MessageBubble>
                      </MessageContent>
                    </Message>

                    <Message from="assistant" animateIn={true}>
                      <MessageAvatar from="assistant" label="V" />
                      <MessageContent>
                        <MessageHeader
                          author="Voucha Agent"
                          timestamp={turn.status === "complete" ? turn.createdAt : undefined}
                        />

                        {(turn.status === "working" ||
                          (turnPayload?.agentTrace && turnPayload.agentTrace.length > 0)) && (
                          <div className="agent-turn-activity">
                            <AgentActivity
                              items={
                                turn.status === "working"
                                  ? LIVE_WORKING_TRACE.slice(0, liveTraceCount)
                                  : mapStepsToBeuiItems(turnPayload?.agentTrace)
                              }
                              status={turn.status === "working" ? "working" : "complete"}
                              durationSec={turnPayload?.durationSec ?? 0}
                              startedAtMs={turn.startedAtMs}
                              activeLabel="Investigating onchain data…"
                              defaultOpen={false}
                              collapseOnComplete={true}
                              maxHeight={240}
                            />
                          </div>
                        )}

                        {turn.status === "error" && (
                          <MessageBubble from="assistant" variant="soft">
                            <div style={{ color: "#f87171", fontSize: "13.5px" }}>
                              {turn.error ?? "Agent investigation failed."}
                            </div>
                          </MessageBubble>
                        )}

                        {turn.status === "complete" && turnPayload && (
                          <MessageBubble from="assistant" variant="soft">
                            {turnAudit && turnVerdict && (
                              <div className="agent-turn-verdict-row">
                                <span className={`badge ${turnVerdict.badge}`}>
                                  {turnVerdict.label}
                                </span>
                                {turnPayload.identity?.displayName && (
                                  <span className="agent-turn-trader-name">
                                    {turnPayload.identity.displayName}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className="copy-pill mono-copy"
                                  onClick={() => copyValue(`wallet-${turn.id}`, turnAudit.wallet_address)}
                                  title="Copy full wallet address"
                                >
                                  <span>{shorten(turnAudit.wallet_address, 6, 4)}</span>
                                  <span style={{ color: "var(--ink-muted)", fontFamily: "var(--font-sans)" }}>
                                    {copiedKey === `wallet-${turn.id}` ? "Copied" : "Copy"}
                                  </span>
                                </button>
                                {payload?.audit?.wallet_address !== turnAudit.wallet_address && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setPayload(turnPayload)}
                                  >
                                    Inspect Breakdown
                                  </button>
                                )}
                              </div>
                            )}

                            {turnPayload.agentMemo && (
                              <p className="agent-memo-text">{turnPayload.agentMemo}</p>
                            )}

                            {turnPayload.comparison && (
                              <div className="agent-compare-grid">
                                {[turnPayload.comparison.primary, turnPayload.comparison.secondary].map((trader, idx) => (
                                  <div key={trader.walletAddress} className="agent-compare-card">
                                    <div className="agent-compare-head">
                                      <div>
                                        <div className="agent-compare-name">{trader.displayName}</div>
                                        <div className="agent-compare-sub">{trader.verdictLabel}</div>
                                      </div>
                                      {idx === 1 && (
                                        <button
                                          type="button"
                                          className="btn btn-sm"
                                          disabled={loading}
                                          onClick={() =>
                                            void runAudit(
                                              trader.walletAddress,
                                              strictSniperFilter ? copyLatencySec : 1,
                                              `Inspect ${trader.displayName}`,
                                            )
                                          }
                                        >
                                          Inspect
                                        </button>
                                      )}
                                    </div>
                                    <div className="agent-compare-metrics">
                                      <div><span>Real Profit</span><strong>{trader.realProfitUsd}</strong></div>
                                      <div><span>Reported</span><strong>{trader.reportedProfitUsd}</strong></div>
                                      <div><span>Real Share</span><strong>{trader.realProfitShare}</strong></div>
                                      <div><span>Median Hold</span><strong>{trader.medianHoldTime}</strong></div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {turnAudit && turnPayload.jupiterQuote && turnAudit.copy_trade_gate === "ALLOW" && (
                              <div className="agent-action-strip agent-action-allow">
                                <div className="agent-action-flex">
                                  <div>
                                    <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#4ade80" }}>
                                      Bounded Copy-Trade Route Ready
                                    </div>
                                    <div style={{ fontSize: "12px", color: "var(--ink-body)", marginTop: "2px" }}>
                                      {turnPayload.jupiterQuote.boundedSol} SOL →{" "}
                                      <strong>
                                        {turnPayload.jupiterQuote.outAmountUi} {turnPayload.jupiterQuote.outputSymbol}
                                      </strong>{" "}
                                      · Max slippage {(turnPayload.jupiterQuote.slippageBps / 100).toFixed(1)}% · Price impact {turnPayload.jupiterQuote.priceImpactLabel}
                                    </div>
                                  </div>
                                  <div className="agent-action-buttons">
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={Boolean(autoActionBusy)}
                                      onClick={() =>
                                        void handleAutonomousExecute("swap", turnAudit.wallet_address, turn.id)
                                      }
                                      title="Autonomously sign & execute a 0.005 SOL Jupiter swap using Voucha's scoped agent wallet"
                                    >
                                      {autoActionBusy === `${turn.id}:swap`
                                        ? "Agent Signing..."
                                        : "Auto-Execute (0.005 SOL)"}
                                    </button>
                                    {(() => {
                                      const isArmed = Boolean(
                                        agentWallet?.mandates.some(
                                          (m) => m.walletAddress === turnAudit.wallet_address && m.status === "ACTIVE",
                                        ),
                                      );
                                      return (
                                        <button
                                          type="button"
                                          className="btn btn-sm"
                                          disabled={Boolean(autoActionBusy)}
                                          onClick={() => void handleToggleMandate(turnAudit.wallet_address, isArmed)}
                                        >
                                          {autoActionBusy === "mandate"
                                            ? "Saving..."
                                            : isArmed
                                              ? "Revoke Mandate"
                                              : "Arm Mandate"}
                                        </button>
                                      );
                                    })()}
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      disabled={
                                        swapState.status === "connecting" ||
                                        swapState.status === "building" ||
                                        swapState.status === "signing"
                                      }
                                      onClick={() => void handleCopyTradeSwap(turnPayload.jupiterQuote)}
                                    >
                                      {swapState.status === "connecting"
                                        ? "Connecting..."
                                        : swapState.status === "building"
                                          ? "Building..."
                                          : swapState.status === "signing"
                                            ? "Approve..."
                                            : `My Wallet (${turnPayload.jupiterQuote.boundedSol} SOL)`}
                                    </button>
                                  </div>
                                </div>
                                {turnActionResult && (
                                  <div
                                    style={{
                                      marginTop: "8px",
                                      fontSize: "12px",
                                      color: turnActionResult.tone === "ok" ? "#4ade80" : "#f87171",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "10px",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <span>{turnActionResult.message}</span>
                                    {turnActionResult.explorerUrl && (
                                      <a
                                        href={turnActionResult.explorerUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{ color: "#a5b4fc", textDecoration: "underline" }}
                                      >
                                        View Onchain Tx
                                      </a>
                                    )}
                                  </div>
                                )}
                                {isLastTurn && swapState.status === "sent" && swapState.explorerUrl && (
                                  <div style={{ marginTop: "8px", fontSize: "12px", color: "#4ade80", display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                                    <span>{swapState.message}</span>
                                    <a
                                      href={swapState.explorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{ color: "#a5b4fc", textDecoration: "underline" }}
                                    >
                                      View on Solana Explorer
                                    </a>
                                  </div>
                                )}
                                {isLastTurn && swapState.status === "error" && (
                                  <div style={{ marginTop: "8px", fontSize: "12px", color: "#f87171" }}>
                                    {swapState.message}
                                  </div>
                                )}
                              </div>
                            )}

                            {turnAudit && turnAudit.copy_trade_gate === "BLOCK" && (
                              <div className="agent-action-strip agent-action-block">
                                <div className="agent-action-flex">
                                  <div>
                                    <div style={{ fontSize: "12.5px", fontWeight: 600, color: turnAudit.verdict === "INSUFFICIENT_ACTIVITY" ? "#cbd5e1" : "#f87171" }}>
                                      Copy-Trade Blocked — Zero SOL Risked
                                    </div>
                                    <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginTop: "2px" }}>
                                      Execution paused by your copy-trade guardrails. Anchor this refusal proof onchain or ask Voucha a follow-up below.
                                    </div>
                                  </div>
                                  <div className="agent-action-buttons">
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      disabled={Boolean(autoActionBusy)}
                                      onClick={() =>
                                        void handleAutonomousExecute("anchor", turnAudit.wallet_address, turn.id)
                                      }
                                    >
                                      {autoActionBusy === `${turn.id}:anchor`
                                        ? "Anchoring..."
                                        : "Auto-Anchor Refusal (Agent)"}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      onClick={() => {
                                        setPayload(turnPayload);
                                        setProofModalOpen(true);
                                      }}
                                    >
                                      My Wallet Proof
                                    </button>
                                  </div>
                                </div>
                                {turnActionResult && (
                                  <div
                                    style={{
                                      marginTop: "8px",
                                      fontSize: "12px",
                                      color: turnActionResult.tone === "ok" ? "#4ade80" : "#f87171",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "10px",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <span>{turnActionResult.message}</span>
                                    {turnActionResult.explorerUrl && (
                                      <a
                                        href={turnActionResult.explorerUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{ color: "#a5b4fc", textDecoration: "underline" }}
                                      >
                                        View Onchain Tx
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </MessageBubble>
                        )}

                        {turn.status === "complete" &&
                          turnPayload?.suggestedFollowups &&
                          turnPayload.suggestedFollowups.length > 0 && (
                            <MessageFooter>
                              <div className="agent-followup-chips">
                                {turnPayload.suggestedFollowups.map((q) => (
                                  <button
                                    key={q}
                                    type="button"
                                    className="agent-prompt-chip"
                                    disabled={loading}
                                    onClick={() => {
                                      void runAudit(q, strictSniperFilter ? copyLatencySec : 1);
                                    }}
                                  >
                                    {q}
                                  </button>
                                ))}
                              </div>
                            </MessageFooter>
                          )}
                      </MessageContent>
                    </Message>
                  </div>
                );
              })}
              <div ref={threadEndRef} />
            </MessageGroup>
          </div>
        )}

        {/* Standard Agent Chatbox */}
        <form
          className="agent-composer-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (loading || walletInput.trim().length < 2) return;
            void runAudit(walletInput, strictSniperFilter ? copyLatencySec : 1);
          }}
        >
          <div className="agent-composer-box">
            <textarea
              ref={composerRef}
              className="agent-composer-textarea"
              rows={2}
              value={walletInput}
              onChange={(e) => {
                setWalletInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!loading && walletInput.trim().length >= 2) {
                    void runAudit(walletInput, strictSniperFilter ? copyLatencySec : 1);
                  }
                }
              }}
              placeholder="Ask Voucha (e.g. 'Audit Naruza with 0.05 SOL') or paste a Solana wallet… Press Enter to send"
              aria-label="Ask Voucha agent"
            />
            <div className="agent-composer-inline-action">
              <GlassButton
                variant="primary"
                type="submit"
                disabled={loading || walletInput.trim().length < 2}
              >
                {loading ? "Running…" : "Run Agent"}
              </GlassButton>
            </div>
          </div>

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

          <div className="agent-composer-toolbar">
            <div className="agent-composer-toolbar-left">
              <GlassSelect
                ariaLabel="Pick a real Solana trader wallet example"
                placeholder="Select a real Solana wallet..."
                value={selectedPresetWallet}
                options={SHOWCASE_PRESETS.map((p) => ({
                  value: p.walletAddress,
                  label: p.label,
                  badge: p.badge,
                  badgeTone: p.badgeTone,
                }))}
                onValueChange={(addr) => {
                  setSelectedPresetWallet(addr);
                  const preset = SHOWCASE_PRESETS.find((p) => p.walletAddress === addr);
                  void runAudit(
                    addr,
                    strictSniperFilter ? copyLatencySec : 1,
                    preset ? `Audit ${preset.label}` : addr,
                  );
                }}
              />
              <GlassButton
                disabled={screenshotLoading}
                onClick={() => fileInputRef.current?.click()}
              >
                {screenshotLoading ? "Scanning..." : "Upload Screenshot"}
              </GlassButton>
            </div>

            <GlassMenu
              placement="down-right"
              ariaLabel="Audit settings"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  className="btn btn-sm"
                >
                  Settings ({copyLatencySec}s speed)
                </button>
              )}
            >
              {({ close }) => (
                <div className="settings-popover-body">
                  <GlassRangeSlider
                    size="sm"
                    label="Copy Speed"
                    valueLabel={`${copyLatencySec}s (${copyLatencySec * 3}s+ hold)`}
                    min={1}
                    max={30}
                    step={1}
                    value={copyLatencySec}
                    onChange={(val) => setCopyLatencySec(val)}
                  />
                  <GlassSwitch
                    size="sm"
                    checked={strictSniperFilter}
                    onChange={(next) => setStrictSniperFilter(next)}
                    label="Flag Fast Snipers"
                    description="Warn on fast-exit snipers"
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      close();
                      const recheckTarget = payload?.audit?.wallet_address ?? walletInput;
                      if (recheckTarget.trim()) {
                        void runAudit(
                          recheckTarget,
                          strictSniperFilter ? copyLatencySec : 1,
                          `Re-check at ${strictSniperFilter ? copyLatencySec : 1}s copy speed`,
                        );
                      }
                    }}
                  >
                    Apply &amp; Re-Check
                  </button>
                </div>
              )}
            </GlassMenu>
          </div>
        </form>

        {noClaimNotice && (
          <div
            className="flag-card"
            style={{
              marginTop: "14px",
              marginBottom: 0,
              background: "rgba(255, 255, 255, 0.03)",
              borderColor: "var(--border-strong)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <span style={{ fontSize: "13px", color: "var(--ink-body)" }}>{noClaimNotice}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setNoClaimNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Screenshot Claim Check (only appears when user uploads a PnL card) */}
        {extractedClaim && (
          <div
            className="flag-card"
            style={{
              marginTop: "14px",
              marginBottom: 0,
              background: "var(--bg)",
              borderColor: "var(--border-strong)",
            }}
          >
            <div className="flag-header">
              <span style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--ink)" }}>
                Screenshot Claim Check
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setExtractedClaim(null);
                  setClaimReconciliation(null);
                }}
              >
                Dismiss
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                gap: "10px",
                marginTop: "10px",
                alignItems: "end",
              }}
            >
              <GlassSelect
                label="Trading App"
                value={extractedClaim.platform_detected}
                options={PLATFORM_OPTIONS}
                onValueChange={(v) =>
                  setExtractedClaim({
                    ...extractedClaim,
                    platform_detected: v as DetectedTradingPlatform,
                  })
                }
              />
              <label style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                Token
                <input
                  className="input"
                  style={{ height: "36px", marginTop: "5px" }}
                  value={extractedClaim.token_symbol ?? ""}
                  placeholder="e.g. BONK"
                  onChange={(e) =>
                    setExtractedClaim({
                      ...extractedClaim,
                      token_symbol: e.target.value,
                    })
                  }
                />
              </label>
              <label style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                Claimed Profit ($)
                <input
                  type="number"
                  className="input"
                  style={{ height: "36px", marginTop: "5px" }}
                  value={extractedClaim.claimed_pnl_usd ?? ""}
                  placeholder="e.g. 25000"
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
                style={{ height: "36px" }}
                disabled={screenshotLoading}
                onClick={() => void handleReconcileEditedClaim()}
              >
                Verify Claim
              </button>
            </div>

            {claimReconciliation && (
              <div style={{ marginTop: "12px", fontSize: "13px", color: "var(--ink-body)" }}>
                <span
                  className={`badge ${
                    claimReconciliation.claim_verdict === "CLAIM_VERIFIED"
                      ? "badge-allow"
                      : claimReconciliation.claim_verdict === "CLAIM_EXAGGERATED"
                        ? "badge-warn"
                        : "badge-block"
                  }`}
                  style={{ marginRight: "8px" }}
                >
                  {claimReconciliation.claim_verdict.replaceAll("_", " ")}
                </span>
                {claimReconciliation.explanation}
              </div>
            )}
          </div>
        )}
      </section>

      {error && <div className="error-box">{error}</div>}

      {conversation.length === 0 && !loading && !error && (
        <section className="panel" style={{ textAlign: "center", padding: "36px 24px" }}>
          <div style={{ fontSize: "16px", fontWeight: 600, color: "var(--ink)", marginBottom: "8px" }}>
            Ready to check a Solana wallet
          </div>
          <p style={{ fontSize: "13.5px", color: "var(--ink-secondary)", maxWidth: "52ch", margin: "0 auto 14px" }}>
            Ask Voucha in plain English, paste a Solana wallet, or upload a PnL screenshot. Voucha reconciles live CoinGecko data, shows its tool trace, and routes bounded Jupiter quotes or blocks staged PnL.
          </p>
          <div className="agent-quick-prompts">
            {[
              "Audit Naruza with 0.05 SOL",
              "Check if Oracle Dev is safe to copy",
              "Inspect Cupsey at 5s speed",
            ].map((samplePrompt) => (
              <button
                key={samplePrompt}
                type="button"
                className="agent-prompt-chip"
                onClick={() => {
                  void runAudit(samplePrompt, strictSniperFilter ? copyLatencySec : 1);
                }}
              >
                {samplePrompt}
              </button>
            ))}
          </div>
        </section>
      )}

      {payload && audit && verdict && (
        <>
          {/* 3-Second Instant Verdict Hero */}
          <section className={`verdict-banner ${verdict.banner}`}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <span className={`badge ${verdict.badge}`} style={{ fontSize: "12.5px", padding: "4px 11px" }}>
                  {verdict.label}
                </span>
                {payload.identity?.displayName && (
                  <span style={{ fontSize: "15px", fontWeight: 600, color: "var(--ink)" }}>
                    {payload.identity?.displayName}
                  </span>
                )}
              </div>

              <p
                style={{
                  margin: "8px 0 10px",
                  fontSize: "14px",
                  color: "var(--ink-body)",
                  lineHeight: 1.5,
                }}
              >
                {verdict.headline}
              </p>

              <button
                type="button"
                className="copy-pill mono-copy"
                onClick={() => copyValue("wallet", audit.wallet_address)}
                title="Copy full wallet address"
              >
                <span>{shorten(audit.wallet_address, 10, 8)}</span>
                <span style={{ color: "var(--ink-muted)", fontFamily: "var(--font-sans)" }}>
                  {copiedKey === "wallet" ? "Copied" : "Copy"}
                </span>
              </button>
            </div>

            <div className="verdict-actions">
              <a
                className="btn btn-sm"
                href={`https://t.me/thevouchabot?start=watch_${encodeURIComponent(audit.wallet_address)}`}
                target="_blank"
                rel="noopener noreferrer"
                title="Receive private Telegram alerts if this trader degrades"
              >
                Watch in Telegram
              </a>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setProofModalOpen(true)}
              >
                Technical Proof
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleShareAuditLink}>
                {copiedKey === "audit-link" ? "Link Copied" : "Copy Audit Link"}
              </button>
            </div>
          </section>

          {/* 4 Simple Metrics with Liquid Glass "?" Tooltips */}
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span>Reported Profit</span>
                <GlassTooltip
                  label="About Reported Profit"
                  content="Total realized PnL shown on standard trackers before removing free dev tokens or wash trades."
                />
              </div>
              <div className="kpi-value">{fmtUsd(audit.headline_realized_pnl_usd)}</div>
              <div className="kpi-sub">What trackers display</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span>Real Profit</span>
                <GlassTooltip
                  label="About Real Profit"
                  content="Profit verified from tokens actually bought and sold organically on Solana DEXs."
                />
              </div>
              <div className="kpi-value" style={{ color: verdict.pnlColor }}>
                {fmtUsd(audit.organic_realized_pnl_usd)}
              </div>
              <div className="kpi-sub">After removing fake volume</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span>Real Profit Share</span>
                <GlassTooltip
                  label="About Real Profit Share (ORPR)"
                  content="Organic Profit Ratio (ORPR). Wallets need at least 70% real profit to pass our veracity check."
                />
              </div>
              <div className="kpi-value">{(audit.organic_profit_ratio * 100).toFixed(1)}%</div>
              <div
                className="provenance-bar"
                title="Green: Real profit | Red: Free/transferred tokens | Amber: Wash trades"
              >
                <div style={{ width: `${organicPct}%`, background: "var(--verified)" }} />
                <div style={{ width: `${seededPct}%`, background: "var(--refuse)" }} />
                <div style={{ width: `${washPct}%`, background: "var(--warning)" }} />
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span>Time to Copy</span>
                <GlassTooltip
                  label="About Time to Copy"
                  content={`Median time this wallet holds a token before selling. Needs at least ${audit.required_min_copy_window_sec}s for your ${copyLatencySec}s copy speed.`}
                />
              </div>
              <div className="kpi-value">
                {fmtHold(audit.median_copy_window_sec)}
              </div>
              <div className="kpi-sub">Needs {audit.required_min_copy_window_sec}s+ to copy</div>
            </div>
          </section>

          {/* Plain-English Findings */}
          <section className="panel" style={{ marginBottom: "16px" }}>
            {(() => {
              const grouped = groupHumanFlags(audit.flags);
              const isSafe = audit.verdict === "VERIFIED_COPYABLE";
              return (
                <>
                  <div className="panel-heading">
                    <span>What We Found</span>
                    <span className="meta-kv">
                      {isSafe
                        ? "0 blocking flags"
                        : grouped.length === 0
                          ? "All clear"
                          : `${grouped.length} issue${grouped.length > 1 ? "s" : ""}`}
                    </span>
                  </div>

                  {isSafe ? (
                    <>
                      <div
                        className="flag-card"
                        style={{
                          background: "var(--verified-bg)",
                          borderColor: "var(--verified-border)",
                          marginBottom: grouped.length > 0 ? "10px" : 0,
                        }}
                      >
                        <div className="flag-desc" style={{ color: "#4ade80", fontWeight: 500 }}>
                          Passed all copy-trade checks — {(audit.organic_profit_ratio * 100).toFixed(1)}% of profits came from real DEX buys with a copyable hold window.
                        </div>
                      </div>
                      {grouped.length > 0 && (
                        <details className="minor-notes-details">
                          <summary className="minor-notes-summary">
                            Minor non-blocking notes already filtered out ({grouped.length})
                          </summary>
                          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
                            {grouped.map((detail) => (
                              <div key={detail.key} className="flag-card" style={{ marginBottom: 0 }}>
                                <div className="flag-header">
                                  <span style={{ fontSize: "13px", fontWeight: 500, color: "var(--ink-body)" }}>
                                    {detail.title}
                                  </span>
                                  <GlassTooltip label="Technical flag code" content={detail.technical} />
                                </div>
                                <div className="flag-desc" style={{ color: "var(--ink-secondary)" }}>
                                  {detail.summary}
                                </div>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </>
                  ) : audit.verdict === "INSUFFICIENT_ACTIVITY" ? (
                    <div
                      className="flag-card"
                      style={{
                        borderColor: "var(--border-strong)",
                        background: "rgba(255, 255, 255, 0.03)",
                        marginBottom: 0,
                      }}
                    >
                      <div className="flag-desc" style={{ color: "var(--ink-body)", fontWeight: 500 }}>
                        Not enough recent Solana DEX trading volume to classify — this wallet appears to mostly hold assets or make occasional swaps.
                      </div>
                    </div>
                  ) : grouped.length === 0 ? (
                    <div
                      className="flag-card"
                      style={{
                        background: "var(--verified-bg)",
                        borderColor: "var(--verified-border)",
                        marginBottom: 0,
                      }}
                    >
                      <div className="flag-desc" style={{ color: "#4ade80", fontWeight: 500 }}>
                        Clean wallet — no free dev transfers, wash loops, or uncopyable sniper behavior found.
                      </div>
                    </div>
                  ) : (
                    grouped.map((detail) => (
                      <div key={detail.key} className="flag-card">
                        <div className="flag-header">
                          <span
                            className={`flag-title ${detail.severity === "warn" ? "flag-title-warn" : ""}`}
                            style={{ fontSize: "13.5px", fontWeight: 600 }}
                          >
                            {detail.title}
                          </span>
                          <GlassTooltip label="Technical flag code" content={detail.technical} />
                        </div>
                        <div className="flag-desc">{detail.summary}</div>
                      </div>
                    ))
                  )}
                </>
              );
            })()}
          </section>

          {/* Clean Token Breakdown */}
          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
              }}
            >
              <span style={{ fontSize: "14px", fontWeight: 500, color: "var(--ink)" }}>
                Top Tokens Checked ({audit.token_breakdowns.length})
              </span>
              <button
                type="button"
                className="caption-link-btn"
                onClick={() => setProofModalOpen(true)}
              >
                Learn more ›
              </button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Token</th>
                    <th>Launchpad</th>
                    <th className="num-col">Reported</th>
                    <th className="num-col">Real Profit</th>
                    <th className="num-col">Hold Time</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.token_breakdowns.slice((tokenPage - 1) * 10, tokenPage * 10).map((tok) => (
                    <tr key={tok.token_mint}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{tok.symbol}</div>
                        <div className="mono-copy" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                          {shorten(tok.token_mint, 6, 4)}
                        </div>
                      </td>
                      <td style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
                        {tok.launchpad ?? "Solana DEX"}
                      </td>
                      <td className="num-col">{fmtUsd(tok.headline_realized_pnl_usd)}</td>
                      <td
                        className="num-col"
                        style={{
                          color: tok.organic_realized_pnl_usd > 0 ? "#4ade80" : "#f87171",
                          fontWeight: 500,
                        }}
                      >
                        {fmtUsd(tok.organic_realized_pnl_usd)}
                      </td>
                      <td className="num-col">
                        {tok.copy_window_sec !== null ? `${tok.copy_window_sec}s` : "No buy"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <MotionPagination
              currentPage={tokenPage}
              totalItems={audit.token_breakdowns.length}
              pageSize={10}
              onPageChange={setTokenPage}
              ariaLabel="Top tokens pagination"
            />
          </section>

              {agentWallet && (
            <section className="panel agent-wallet-panel" style={{ marginBottom: "16px" }}>
              <div className="panel-heading" style={{ marginBottom: "10px" }}>
                <span>Scoped Autonomous Agent Wallet</span>
                <span className="meta-kv">
                  {agentWallet.status.configured && agentWallet.status.publicKey ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
                      <span>
                        {`${agentWallet.status.publicKey.slice(0, 6)}...${agentWallet.status.publicKey.slice(-4)} · ${agentWallet.status.network === "solana-mainnet" ? "Solana Mainnet" : "Solana Devnet"}`}
                      </span>
                      <a href="/app/settings" style={{ color: "#a5b4fc", textDecoration: "underline" }}>
                        Manage Permissions
                      </a>
                    </span>
                  ) : (
                    <a href="/app/settings" style={{ color: "#a5b4fc", textDecoration: "underline" }}>
                      Set Up Agent in &lt; 2 Mins &rarr;
                    </a>
                  )}
                </span>
              </div>
              <div className="agent-wallet-stats">
                <div className="agent-wallet-stat">
                  <span>Agent Balance</span>
                  <strong>
                    {agentWallet.status.solBalance !== null
                      ? `${agentWallet.status.solBalance.toFixed(4)} SOL`
                      : "—"}
                  </strong>
                </div>
                <div className="agent-wallet-stat">
                  <span>Per-Trade Cap</span>
                  <strong>{agentWallet.status.maxPerTradeSol} SOL</strong>
                </div>
                <div className="agent-wallet-stat">
                  <span>24h Budget Left</span>
                  <strong>
                    {agentWallet.status.remainingDailySol.toFixed(3)} / {agentWallet.status.maxDailySol} SOL
                  </strong>
                </div>
                <div className="agent-wallet-stat">
                  <span>Active Mandates</span>
                  <strong>{agentWallet.status.activeMandateCount}</strong>
                </div>
              </div>
              {agentWallet.executions.length > 0 && (
                <div className="agent-ledger-list">
                  {agentWallet.executions.slice(0, 5).map((ex) => (
                    <div key={ex.id} className="agent-ledger-row">
                      <span>
                        <strong>{ex.displayName}</strong> · {ex.outputSummary}
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ color: "var(--ink-muted)" }}>{ex.status}</span>
                        {ex.explorerUrl && (
                          <a
                            href={ex.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: "#a5b4fc", textDecoration: "underline" }}
                          >
                            Explorer
                          </a>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

      {/* Liquid Glass Technical Proof Modal (morphs into compact Anchored modal after signing) */}
          <GlassModal
            open={proofModalOpen}
            onClose={() => {
              setProofMoreOpen(false);
              setProofModalOpen(false);
              if (anchor.status === "confirmed" || anchor.status === "error") {
                setAnchor({ status: "idle" });
              }
            }}
            size={anchor.status === "confirmed" && anchor.signature ? "compact" : "default"}
            title={
              anchor.status === "confirmed" && anchor.signature
                ? `Anchored on ${anchor.networkLabel ?? "Solana Devnet"}`
                : "Technical Proof & Onchain Receipt"
            }
            description={
              anchor.status === "confirmed" && anchor.signature
                ? anchor.message ?? "Memo attestation signed and confirmed onchain."
                : "Cryptographic hashes and Solana Verdict PDA for this audit."
            }
            overlay={
              proofMoreOpen && anchor.status !== "confirmed" ? (
                <div
                  className="lg-modal-subsheet-wrap"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setProofMoreOpen(false);
                  }}
                >
                  <div className="lg-modal-subsheet">
                    <div className="lg-modal-subsheet-header">
                      <span style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>
                        Memo Payload &amp; Citations
                      </span>
                      <button
                        type="button"
                        onClick={() => setProofMoreOpen(false)}
                        aria-label="Close details"
                        className="shell-icon-btn"
                      >
                        <svg
                          aria-hidden
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        >
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                    <div className="lg-modal-subsheet-body">
                      <div>
                        <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                          <span>Solana Memo Payload</span>
                          <GlassTooltip
                            label="About Solana Memo Payload"
                            content="The compact text receipt written to Solana's Memo program containing the wallet, real profit ratio, hold time, verdict, and Merkle root."
                          />
                        </div>
                        <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                          {payload.memoReceipt}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                          <span>CoinGecko Payload Citations ({audit.citations.length} payloads, {audit.api_calls_made} calls)</span>
                          <GlassTooltip
                            label="About Payload Citations"
                            content="Exact API endpoints fetched for this wallet along with the SHA-256 hash of each raw response so every number is verifiable."
                          />
                        </div>
                        <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                          {audit.citations.length === 0
                            ? "No external payload citations recorded."
                            : audit.citations
                                .map((c) => `${c.endpoint} | sha256:${c.sha256}`)
                                .join("\n")}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : undefined
            }
            footer={
              anchor.status === "confirmed" && anchor.signature ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setProofMoreOpen(false);
                      setProofModalOpen(false);
                      setAnchor({ status: "idle" });
                    }}
                  >
                    Close
                  </button>
                  {anchor.explorerUrl && (
                    <a
                      href={anchor.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-primary btn-sm"
                      style={{ textDecoration: "none" }}
                    >
                      View on Solana Explorer
                    </a>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setProofMoreOpen(false);
                      setProofModalOpen(false);
                    }}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleAnchorOnchain}
                    disabled={
                      anchor.status === "connecting" ||
                      anchor.status === "building" ||
                      anchor.status === "signing" ||
                      anchor.status === "confirming"
                    }
                  >
                    {anchor.status === "connecting"
                      ? "Connecting Wallet..."
                      : anchor.status === "building"
                        ? "Building Tx..."
                        : anchor.status === "signing"
                          ? "Approve in Wallet..."
                          : anchor.status === "confirming"
                            ? "Confirming on Devnet..."
                            : "Anchor Proof Onchain"}
                  </button>
                </>
              )
            }
          >
            {anchor.status === "confirmed" && anchor.signature ? (
              <div
                key="anchored-view"
                className="lg-modal-morph-view"
                style={{ display: "flex", flexDirection: "column", gap: "12px" }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    alignSelf: "flex-start",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    border: "1px solid rgba(74, 222, 128, 0.35)",
                    background: "rgba(74, 222, 128, 0.1)",
                    color: "#4ade80",
                    fontSize: "12px",
                    fontWeight: 500,
                  }}
                >
                  <svg
                    aria-hidden
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span>Onchain Receipt Verified</span>
                </div>
                <div>
                  <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px" }}>
                    Transaction Signature
                  </div>
                  <div className="code-block mono-copy" style={{ marginBottom: 0, fontSize: "11.5px" }}>
                    {anchor.signature}
                  </div>
                </div>
              </div>
            ) : (
              <div
                key="proof-view"
                className="lg-modal-morph-view"
                style={{ display: "flex", flexDirection: "column", gap: "14px" }}
              >
                {anchor.status === "error" && (
                  <div className="error-box" style={{ marginBottom: 0 }}>
                    {anchor.message}
                  </div>
                )}

                <div>
                  <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <span>Solana Verdict PDA</span>
                    <GlassTooltip
                      label="About Solana Verdict PDA"
                      content="A deterministic Solana Program Derived Address keyed to this wallet so smart contracts and bots can verify its Voucha status onchain."
                    />
                  </div>
                  <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                    {payload.verdictPda ?? "N/A"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: "12px", color: "var(--ink-secondary)", marginBottom: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                    <span>SHA-256 Evidence Merkle Root</span>
                    <GlassTooltip
                      label="About Evidence Merkle Root"
                      content="A cryptographic fingerprint of every API payload and token breakdown used in this audit. Any alteration changes this hash."
                    />
                  </div>
                  <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
                    {audit.evidence_merkle_root}
                  </div>
                </div>

                <button
                  type="button"
                  className="proof-see-more-btn"
                  onClick={() => setProofMoreOpen(true)}
                >
                  <span>See more</span>
                  <svg
                    aria-hidden
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
            )}
          </GlassModal>
        </>
      )}
    </div>
  );
}
