"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface PipelineStep {
  id: string;
  num: string;
  label: string;
  endpoint: string;
  title: string;
  summary: string;
  rows: Array<{ key: string; value: string; tone?: "verified" | "warn" | "refuse" | "default" }>;
}

const PIPELINE_STEPS: readonly PipelineStep[] = [
  {
    id: "intake",
    num: "01",
    label: "Intake",
    endpoint: "POST /api/v1/audit/screenshot",
    title: "Wallet, .sol Domain, or PnL Screenshot",
    summary:
      "Start with a Base58 Solana address, a resolved .sol identity, or a viral PnL screenshot from Axiom, Photon, BullX, Trojan, GMGN, or fomo.family.",
    rows: [
      { key: "Input", value: "kolwhale.sol (DEhkPX...6QKJ)" },
      { key: "Screenshot Platform", value: "Axiom (96% confidence)" },
      { key: "Claimed PnL", value: "+$1,120,450.00" },
    ],
  },
  {
    id: "provenance",
    num: "02",
    label: "Provenance",
    endpoint: "GET /onchain/networks/solana/wallets/{address}/transfers",
    title: "SPL Transfer & Dev Handoff Reconciliation",
    summary:
      "Computes Q_unfunded = max(0, Q_sold - Q_bought), excludes verified bonding-curve PDAs via Solana RPC, and flags direct inbound transfers from token developer_address.",
    rows: [
      { key: "Unfunded Sell Share", value: "100.0% on BAIT", tone: "refuse" },
      { key: "Inbound Sender", value: "4t7dHZ...5BHdu (matches developer)", tone: "refuse" },
      { key: "Staged PnL Deducted", value: "-$1,116,129.85", tone: "refuse" },
    ],
  },
  {
    id: "wash",
    num: "03",
    label: "Wash Filter",
    endpoint: "GET /onchain/networks/solana/wallets/{address}/trades?include_anomalous=true",
    title: "Anomalous Swaps & 3-Block Wash Loops",
    summary:
      "Deducts swaps marked is_anomalous=true by CoinGecko and matching buy/sell pairs executing within 3 blocks with near-identical size.",
    rows: [
      { key: "Anomalous Swaps", value: "1 swap ($418,900 volume)", tone: "refuse" },
      { key: "3-Block Wash Pairs", value: "Checked across 30-day window" },
      { key: "Organic Profit Ratio", value: "0.39% ORPR", tone: "refuse" },
    ],
  },
  {
    id: "copy-window",
    num: "04",
    label: "Copy-Window",
    endpoint: "Dual-Gate Engine (CW_median vs 3x Latency)",
    title: "Human & Bot Copyability Check",
    summary:
      "Computes median elapsed seconds between first buy and first sell across the last 20 profitable positions. Sub-15s snipers are blocked even when organic.",
    rows: [
      { key: "Median Copy Window", value: "4.2s", tone: "warn" },
      { key: "Required Minimum", value: "15.0s (3x 5s latency)" },
      { key: "Flag", value: "UNCOPYABLE_SNIPER", tone: "warn" },
    ],
  },
  {
    id: "pda",
    num: "05",
    label: "Onchain PDA",
    endpoint: "PDA ['voucha_verdict', wallet] + MemoSq4gq...",
    title: "Composable Solana Verdict & Merkle Root",
    summary:
      "Hashes all CoinGecko payload citations and token breakdowns into a deterministic SHA-256 Merkle root and writes a 117-byte VouchaVerdictAccount PDA.",
    rows: [
      { key: "Verdict Code", value: "0 (STAGED_PNL_REFUSE)", tone: "refuse" },
      { key: "Evidence Root", value: "0x4155ec613dabaffe..." },
      { key: "Freshness TTL", value: "86,400s (24h fail-closed)" },
    ],
  },
  {
    id: "gate",
    num: "06",
    label: "Copy Gate",
    endpoint: "GET /api/v1/gate/{wallet} (Solana x402 $0.01 USDC)",
    title: "Fail-Closed Execution for Copy-Trade Bots",
    summary:
      "Autonomous bots pay $0.01 USDC via Solana x402, block staged/sniper wallets with a verifiable refusal receipt, and route verified wallets to bounded Jupiter quotes.",
    rows: [
      { key: "Copy-Trade Gate", value: "BLOCK (Refusal Receipt Logged)", tone: "refuse" },
      { key: "Verified Wallets", value: "ALLOW -> 0.05 SOL Jupiter Quote", tone: "verified" },
      { key: "x402 Settlement", value: "10,000 atomic USDC on Solana" },
    ],
  },
];

export function LandingPipelineStage() {
  const [activeId, setActiveId] = useState<string>(PIPELINE_STEPS[0].id);
  const step = PIPELINE_STEPS.find((s) => s.id === activeId) ?? PIPELINE_STEPS[0];

  return (
    <div className="nomu-stage-card">
      <div className="nomu-stage-tabs" role="tablist" aria-label="Voucha verification pipeline">
        {PIPELINE_STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === activeId}
            className={`nomu-stage-tab ${item.id === activeId ? "nomu-stage-tab-active" : ""}`}
            onClick={() => setActiveId(item.id)}
          >
            <span className="nomu-stage-num mono">{item.num}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div className="nomu-stage-body">
        <div className="nomu-stage-left">
          <div className="meta-kv" style={{ marginBottom: "12px", display: "inline-block" }}>
            {step.endpoint}
          </div>
          <h3 className="panel-h3" style={{ fontSize: "20px", marginBottom: "10px" }}>
            {step.title}
          </h3>
          <p className="panel-p">{step.summary}</p>
        </div>

        <div className="nomu-stage-right">
          {step.rows.map((r) => (
            <div key={r.key} className="nomu-stage-row">
              <span style={{ color: "var(--ink-secondary)", fontSize: "12.5px" }}>{r.key}</span>
              <span
                className="mono tabular"
                style={{
                  fontSize: "12.5px",
                  fontWeight: 500,
                  color:
                    r.tone === "verified"
                      ? "#4ade80"
                      : r.tone === "warn"
                        ? "#fbbf24"
                        : r.tone === "refuse"
                          ? "#f87171"
                          : "var(--ink)",
                }}
              >
                {r.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function QuickAuditJumpForm({
  placeholder = "Enter a Solana wallet address...",
  buttonLabel = "Audit wallet",
  variant = "primary",
}: {
  placeholder?: string;
  buttonLabel?: string;
  variant?: "primary" | "contrast";
}) {
  const router = useRouter();
  const [val, setVal] = useState("");

  return (
    <form
      className="nomu-inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = val.trim();
        router.push(trimmed ? `/app?wallet=${encodeURIComponent(trimmed)}` : "/app");
      }}
    >
      <input
        className={`input ${variant === "contrast" ? "nomu-footer-input" : ""}`}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <button
        type="submit"
        className={variant === "contrast" ? "btn btn-contrast" : "btn btn-primary"}
      >
        {buttonLabel}
      </button>
    </form>
  );
}
