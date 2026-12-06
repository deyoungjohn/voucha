"use client";

import React, { useState } from "react";

const MCP_SNIPPET = `{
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
}`;

const CURL_GATE_SNIPPET = `# Pre-trade bot gate (returns ALLOW / BLOCK + ORPR + Verdict PDA)
curl -s "https://voucha.incepture.dev/api/v1/gate/DEhkPX11111111111111111111111111111111116QKJ?latency=5" | jq`;

const CURL_BLINK_SNIPPET = `# Solana Actions Blink metadata (GET) & unsigned Memo tx (POST)
curl -s "https://voucha.incepture.dev/api/actions/voucha/DEhkPX11111111111111111111111111111111116QKJ" | jq

curl -s -X POST "https://voucha.incepture.dev/api/actions/voucha/DEhkPX11111111111111111111111111111111116QKJ" \\
  -H "Content-Type: application/json" \\
  -d '{"account":"11111111111111111111111111111111"}' | jq`;

const BOT_CLI_SNIPPET = `# Run the reference copy-trade bot against the live Voucha gate
VOUCHA_GATE_URL="https://voucha.incepture.dev/api/v1/gate" \\
  node apps/copy-gate-bot/dist/cli.js --wallet DEhkPX11111111111111111111111111111111116QKJ`;

export function DevelopersView() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function copyBlock(id: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  }

  return (
    <>
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">MCP Tools</div>
          <div className="kpi-value">4</div>
          <div className="kpi-sub">audit, screenshot, blink, leaderboard</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">x402 Micropayment</div>
          <div className="kpi-value">$0.01</div>
          <div className="kpi-sub">USDC on Solana per gated call</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">CoinGecko Budget</div>
          <div className="kpi-value">~7 calls</div>
          <div className="kpi-sub">Per deep wallet provenance audit</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Default Bind</div>
          <div className="kpi-value">:41780</div>
          <div className="kpi-sub">127.0.0.1 loopback behind Caddy/Nginx</div>
        </div>
      </section>

      <div className="app-two-col">
        <section className="panel">
          <div className="panel-heading">
            <span>Claude Desktop / Cursor MCP Config</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyBlock("mcp", MCP_SNIPPET)}
            >
              {copiedId === "mcp" ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <div className="code-block" style={{ marginBottom: 0 }}>
            {MCP_SNIPPET}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <span>REST &amp; x402 Gate Endpoint</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyBlock("gate", CURL_GATE_SNIPPET)}
            >
              {copiedId === "gate" ? "Copied" : "Copy cURL"}
            </button>
          </div>
          <div className="code-block">{CURL_GATE_SNIPPET}</div>

          <div className="panel-heading" style={{ marginTop: "14px" }}>
            <span>Copy-Gate Bot CLI</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyBlock("bot", BOT_CLI_SNIPPET)}
            >
              {copiedId === "bot" ? "Copied" : "Copy CLI"}
            </button>
          </div>
          <div className="code-block" style={{ marginBottom: 0 }}>
            {BOT_CLI_SNIPPET}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <span>Solana Actions / Blinks v2.2.1 Endpoints</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => copyBlock("blink", CURL_BLINK_SNIPPET)}
          >
            {copiedId === "blink" ? "Copied" : "Copy cURL"}
          </button>
        </div>
        <div className="code-block" style={{ marginBottom: 0 }}>
          {CURL_BLINK_SNIPPET}
        </div>
      </section>
    </>
  );
}
