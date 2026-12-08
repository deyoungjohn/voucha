"use client";

import React, { useState } from "react";
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { GlassRangeSlider } from "@/components/liquid-glass/GlassRangeSlider";
import { GlassSelect } from "@/components/liquid-glass/GlassSelect";
import { GlassSwitch } from "@/components/liquid-glass/GlassSwitch";
import { GlassTooltip } from "@/components/liquid-glass/GlassTooltip";
import { MotionPagination } from "@/components/MotionPagination";
import { SHOWCASE_PRESETS } from "@/lib/presets";

interface GateResponse {
  wallet_address: string;
  verdict: string;
  copy_trade_gate: "ALLOW" | "BLOCK";
  allow: boolean;
  organic_profit_ratio: number;
  median_copy_window_sec: number | null;
  required_min_copy_window_sec: number;
  flags: string[];
  payment_mode: string;
}

interface DecisionLogEntry {
  timestamp: string;
  wallet: string;
  latency: number;
  gate: "ALLOW" | "BLOCK";
  orpr: number;
  maxSol: number;
  slippageBps: number;
}

const PRESET_OPTIONS = SHOWCASE_PRESETS.map((p) => ({
  value: p.walletAddress,
  label: p.label,
  badge: p.badge,
  badgeTone: p.badgeTone,
}));

export function CopyGateView() {
  const [wallet, setWallet] = useState<string>("");
  const [latency, setLatency] = useState<number>(5);
  const [maxSol, setMaxSol] = useState<number>(0.05);
  const [slippageBps, setSlippageBps] = useState<number>(150);
  const [blockSnipers, setBlockSnipers] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GateResponse | null>(null);
  const [logs, setLogs] = useState<DecisionLogEntry[]>([]);
  const [logPage, setLogPage] = useState<number>(1);

  async function evaluateGate(targetWallet: string, copyLatency: number) {
    const trimmed = targetWallet.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const effectiveLatency = blockSnipers ? copyLatency : 1;
      const res = await fetch(
        `/api/v1/gate/${encodeURIComponent(trimmed)}?latency=${encodeURIComponent(String(effectiveLatency))}`,
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? `Gate check failed (${res.status})`);
        setResult(null);
        return;
      }
      const parsed = data as GateResponse;
      setResult(parsed);
      setLogs((prev) => [
        {
          timestamp: new Date().toLocaleTimeString("en-US", { hour12: false }),
          wallet: parsed.wallet_address,
          latency: effectiveLatency,
          gate: parsed.copy_trade_gate,
          orpr: parsed.organic_profit_ratio,
          maxSol,
          slippageBps,
        },
        ...prev.slice(0, 7),
      ]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section
        className="panel"
        style={{
          marginBottom: "16px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          borderColor: "rgba(74, 222, 128, 0.28)",
          background: "rgba(74, 222, 128, 0.04)",
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 280px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "4px" }}>
            <span className="badge badge-allow" style={{ fontSize: "11.5px" }}>Mainnet x402 Live</span>
            <span style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--ink)" }}>
              Autonomous $0.01 USDC Agent Settlement Verified on Solana Mainnet
            </span>
          </div>
          <div style={{ fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            Agents pay $0.01 Mainnet USDC per gated audit via HTTP 402 → RPC balance-delta verification → bounded Jupiter quote. Data by CoinGecko API.
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <a
            href="https://explorer.solana.com/tx/jPYyqijgXJfkQcSYaKWmDDrJfaSLEKqhfjajCPK6vt91oAZKFJBi4zTSP5X9Gdjii6ownH7XX6Juho6yLMZDSia"
            target="_blank"
            rel="noreferrer"
            className="btn btn-primary btn-sm"
            style={{ textDecoration: "none" }}
          >
            Mainnet x402 Tx
          </a>
          <a
            href="https://t.me/thevouchabot"
            target="_blank"
            rel="noreferrer"
            className="btn btn-sm"
            style={{ textDecoration: "none" }}
          >
            @thevouchabot
          </a>
        </div>
      </section>
      <section className="panel" style={{ marginBottom: "16px", overflow: "visible" }}>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            void evaluateGate(wallet, latency);
          }}
        >
          <input
            className="input mono-copy"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Paste a Solana wallet to test your copy-bot rules..."
            aria-label="Solana wallet address"
          />
          <GlassSelect
            ariaLabel="Pick showcase wallet"
            value={wallet}
            options={PRESET_OPTIONS}
            placeholder="Examples"
            onValueChange={(next) => {
              setWallet(next);
              void evaluateGate(next, latency);
            }}
          />
          <GlassButton variant="primary" type="submit" disabled={loading}>
            {loading ? "Testing..." : "Test Bot Gate"}
          </GlassButton>
        </form>

        <div
          style={{
            marginTop: "18px",
            paddingTop: "16px",
            borderTop: "1px solid var(--border)",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "28px",
            alignItems: "center",
          }}
        >
          <GlassRangeSlider
            label="Bot Copy Speed"
            valueLabel={`${latency}s (needs ${latency * 3}s+ hold)`}
            min={1}
            max={30}
            step={1}
            value={latency}
            onChange={setLatency}
          />

          <GlassRangeSlider
            label="Max Trade Size"
            valueLabel={`${maxSol.toFixed(2)} SOL`}
            min={0.01}
            max={0.25}
            step={0.01}
            value={maxSol}
            onChange={setMaxSol}
          />

          <GlassRangeSlider
            label="Max Slippage"
            valueLabel={`${(slippageBps / 100).toFixed(1)}%`}
            min={50}
            max={300}
            step={10}
            value={slippageBps}
            onChange={setSlippageBps}
          />

          <GlassSwitch
            checked={blockSnipers}
            onChange={setBlockSnipers}
            label="Auto-Block Snipers"
            description="Reject wallets that exit too fast"
          />
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {result && (
        <>
          <section className={`verdict-banner ${result.allow ? "verdict-allow" : "verdict-block"}`}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span className={`badge ${result.allow ? "badge-allow" : "badge-block"}`}>
                  {result.allow ? "BOT ALLOWED TO COPY" : "BOT BLOCKED TRADE"}
                </span>
                <GlassTooltip
                  label="How the Copy-Trade Gate works"
                  content="Before your bot requests a Jupiter swap quote, it calls GET /api/v1/gate/[wallet]. If fake PnL or sniper speed is detected, the trade is blocked automatically."
                />
              </div>
              <div style={{ fontSize: "13.5px", color: "var(--ink-body)", marginTop: "8px" }}>
                {result.allow
                  ? `Safe to execute up to ${maxSol.toFixed(2)} SOL on Jupiter with ${(slippageBps / 100).toFixed(1)}% max slippage.`
                  : "Blocked before execution. Zero SOL spent on this wallet."}
              </div>
            </div>
          </section>

          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
              <div className="panel-heading" style={{ marginBottom: 0 }}>
                <span>Recent Gate Decisions</span>
                <span className="meta-kv">{logs.length} checks</span>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Wallet</th>
                    <th>Decision</th>
                    <th className="num-col">Real Share</th>
                    <th className="num-col">Copy Speed</th>
                    <th className="num-col">Trade Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.slice((logPage - 1) * 10, logPage * 10).map((entry, idx) => (
                    <tr key={`${entry.timestamp}-${idx}`}>
                      <td>{entry.timestamp}</td>
                      <td className="mono-copy">
                        {entry.wallet.slice(0, 8)}...{entry.wallet.slice(-4)}
                      </td>
                      <td>
                        <span className={`badge ${entry.gate === "ALLOW" ? "badge-allow" : "badge-block"}`}>
                          {entry.gate === "ALLOW" ? "Allowed" : "Blocked"}
                        </span>
                      </td>
                      <td className="num-col">{(entry.orpr * 100).toFixed(1)}%</td>
                      <td className="num-col">{entry.latency}s</td>
                      <td className="num-col">
                        {entry.gate === "ALLOW"
                          ? `${entry.maxSol.toFixed(2)} SOL`
                          : "Blocked"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <MotionPagination
              currentPage={logPage}
              totalItems={logs.length}
              pageSize={10}
              onPageChange={setLogPage}
              ariaLabel="Gate decisions pagination"
            />
          </section>
        </>
      )}
    </>
  );
}
