"use client";

import React, { useState } from "react";
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { GlassTabs } from "@/components/liquid-glass/GlassTabs";
import { GlassTooltip } from "@/components/liquid-glass/GlassTooltip";

type DevTab = "mcp" | "rest" | "blinks" | "bot";

const SNIPPETS: Record<DevTab, { title: string; subtitle: string; code: string }> = {
  mcp: {
    title: "Claude Desktop / Cursor MCP Server",
    subtitle: "Give any AI agent native Voucha wallet & screenshot verification tools.",
    code: `{
  "mcpServers": {
    "voucha": {
      "command": "node",
      "args": ["packages/mcp/dist/index.js"],
      "env": {
        "COINGECKO_API_KEY": "CG-your-key-here",
        "SOLANA_RPC_URL": "https://api.mainnet-beta.solana.com"
      }
    }
  }
}`,
  },
  rest: {
    title: "Pre-Trade Bot Gate API (x402 Ready)",
    subtitle: "Returns allow: true/false, Organic Profit Share (ORPR), and SHA-256 Evidence Merkle Root in one call.",
    code: `curl -s "https://voucha.incepture.dev/api/v1/gate/DEhkPX11111111111111111111111111111111116QKJ?latency=5" | jq`,
  },
  blinks: {
    title: "Solana Actions / Blinks v2.2.1",
    subtitle: "Fetch interactive card metadata (GET) or build an unsigned Memo proof transaction (POST).",
    code: `curl -s "https://voucha.incepture.dev/api/actions/voucha/DEhkPX11111111111111111111111111111111116QKJ" | jq

curl -s -X POST "https://voucha.incepture.dev/api/actions/voucha/DEhkPX11111111111111111111111111111111116QKJ" \\
  -H "Content-Type: application/json" \\
  -d '{"account":"11111111111111111111111111111111"}' | jq`,
  },
  bot: {
    title: "Reference Copy-Gate Bot CLI",
    subtitle: "Run the built-in copy-trade gate bot with bounded 0.05 SOL / 150 bps Jupiter quotes.",
    code: `VOUCHA_GATE_URL="https://voucha.incepture.dev/api/v1/gate" \\
  node apps/copy-gate-bot/dist/cli.js --wallet DEhkPX11111111111111111111111111111111116QKJ`,
  },
};

export function DevelopersView() {
  const [tab, setTab] = useState<DevTab>("mcp");
  const [copied, setCopied] = useState<boolean>(false);

  const active = SNIPPETS[tab];

  function handleCopy() {
    void navigator.clipboard?.writeText(active.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <>
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">MCP Tools</div>
          <div className="kpi-value">4</div>
          <div className="kpi-sub">Wallet, screenshot, Blink, leaderboard</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span>x402 Micropayment</span>
            <GlassTooltip
              label="What is x402?"
              content="HTTP 402 pay-per-request protocol allowing AI agents to pay $0.01 USDC on Solana without API keys."
            />
          </div>
          <div className="kpi-value">$0.01</div>
          <div className="kpi-sub">USDC per paid agent call</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">API Cost / Audit</div>
          <div className="kpi-value">~7 calls</div>
          <div className="kpi-sub">CoinGecko Solana wallet API</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Server Port</div>
          <div className="kpi-value">41780</div>
          <div className="kpi-sub">Loopback bind behind reverse proxy</div>
        </div>
      </section>

      <section className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "18px",
          }}
        >
          <GlassTabs
            ariaLabel="Developer integration snippet"
            value={tab}
            onValueChange={setTab}
            options={[
              { value: "mcp", label: "MCP Config" },
              { value: "rest", label: "REST Gate" },
              { value: "blinks", label: "Solana Blinks" },
              { value: "bot", label: "Bot CLI" },
            ]}
          />
          <GlassButton variant="primary" size="sm" onClick={handleCopy}>
            {copied ? "Copied" : "Copy Snippet"}
          </GlassButton>
        </div>

        <div style={{ marginBottom: "12px" }}>
          <div style={{ fontSize: "15px", fontWeight: 600, color: "var(--ink)" }}>
            {active.title}
          </div>
          <div style={{ fontSize: "13px", color: "var(--ink-secondary)", marginTop: "3px" }}>
            {active.subtitle}
          </div>
        </div>

        <div className="code-block mono-copy" style={{ marginBottom: 0 }}>
          {active.code}
        </div>
      </section>
    </>
  );
}
