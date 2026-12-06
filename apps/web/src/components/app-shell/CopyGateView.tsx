"use client";

import React, { useEffect, useState } from "react";
import { SHOWCASE_PRESETS } from "@/lib/presets";

interface GateResponse {
  wallet_address: string;
  verdict: string;
  copy_trade_gate: "ALLOW" | "BLOCK";
  allow: boolean;
  organic_profit_ratio: number;
  headline_realized_pnl_usd: number;
  organic_realized_pnl_usd: number;
  median_copy_window_sec: number | null;
  required_min_copy_window_sec: number;
  flags: string[];
  verdict_pda: string | null;
  evidence_merkle_root: string;
  payment_mode: string;
}

interface DecisionLogEntry {
  timestamp: string;
  wallet: string;
  latency: number;
  gate: "ALLOW" | "BLOCK";
  verdict: string;
  orpr: number;
  maxSol: number;
  slippageBps: number;
}

export function CopyGateView() {
  const [wallet, setWallet] = useState<string>(SHOWCASE_PRESETS[2].walletAddress);
  const [latency, setLatency] = useState<number>(5);
  const [maxSol, setMaxSol] = useState<number>(0.05);
  const [slippageBps, setSlippageBps] = useState<number>(150);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GateResponse | null>(null);
  const [logs, setLogs] = useState<DecisionLogEntry[]>([]);

  async function evaluateGate(targetWallet: string, copyLatency: number) {
    const trimmed = targetWallet.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/gate/${encodeURIComponent(trimmed)}?latency=${encodeURIComponent(String(copyLatency))}`,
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
          latency: copyLatency,
          gate: parsed.copy_trade_gate,
          verdict: parsed.verdict,
          orpr: parsed.organic_profit_ratio,
          maxSol,
          slippageBps,
        },
        ...prev.slice(0, 9),
      ]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void evaluateGate(SHOWCASE_PRESETS[2].walletAddress, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <section className="panel" style={{ marginBottom: "16px" }}>
        <form
          className="search-row"
          onSubmit={(e) => {
            e.preventDefault();
            void evaluateGate(wallet, latency);
          }}
        >
          <input
            className="input"
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            placeholder="Paste Solana wallet to test pre-trade gate..."
            aria-label="Solana wallet address"
          />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? "Evaluating..." : "Run Gate Check"}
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
                void evaluateGate(preset.walletAddress, latency);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div
          style={{
            marginTop: "14px",
            paddingTop: "14px",
            borderTop: "1px solid var(--border)",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "16px",
          }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            <span>
              Bot Copy Latency: <strong className="mono" style={{ color: "var(--ink)" }}>{latency}s</strong>{" "}
              (min window: {latency * 3}s)
            </span>
            <input
              type="range"
              min={1}
              max={30}
              value={latency}
              onChange={(e) => setLatency(Number(e.target.value))}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            <span>
              Bounded Trade Cap: <strong className="mono" style={{ color: "var(--ink)" }}>{maxSol.toFixed(2)} SOL</strong>
            </span>
            <input
              type="range"
              min={0.01}
              max={0.25}
              step={0.01}
              value={maxSol}
              onChange={(e) => setMaxSol(Number(e.target.value))}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12.5px", color: "var(--ink-secondary)" }}>
            <span>
              Max Jupiter Slippage: <strong className="mono" style={{ color: "var(--ink)" }}>{slippageBps} bps</strong>
            </span>
            <input
              type="range"
              min={50}
              max={300}
              step={10}
              value={slippageBps}
              onChange={(e) => setSlippageBps(Number(e.target.value))}
            />
          </label>
        </div>
      </section>

      {error && <div className="error-box">{error}</div>}

      {result && (
        <>
          <section className={`verdict-banner ${result.allow ? "verdict-allow" : "verdict-block"}`}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span className={`badge ${result.allow ? "badge-allow" : "badge-block"}`}>
                  GATE: {result.copy_trade_gate}
                </span>
                <span className="meta-kv">{result.verdict}</span>
                <span className="meta-kv">x402: {result.payment_mode}</span>
              </div>
              <div style={{ fontSize: "13px", color: "var(--ink-body)", marginTop: "8px" }}>
                {result.allow
                  ? `Jupiter quote authorized up to ${maxSol.toFixed(2)} SOL with ${slippageBps} bps slippage cap.`
                  : "Pre-trade execution blocked. No Jupiter swap quote will be requested for this wallet."}
              </div>
            </div>
            <div className="mono" style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
              GET /api/v1/gate/{result.wallet_address.slice(0, 8)}...
            </div>
          </section>

          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Organic Profit Ratio</div>
              <div className="kpi-value">{(result.organic_profit_ratio * 100).toFixed(1)}%</div>
              <div className="kpi-sub">Gate 1 threshold: &ge; 70.0%</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Median Copy Window</div>
              <div className="kpi-value">
                {result.median_copy_window_sec !== null ? `${result.median_copy_window_sec}s` : "N/A"}
              </div>
              <div className="kpi-sub">Required min: {result.required_min_copy_window_sec}s</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Jupiter Policy Cap</div>
              <div className="kpi-value">{maxSol.toFixed(2)} SOL</div>
              <div className="kpi-sub">Slippage ceiling: {slippageBps} bps</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Active Risk Flags</div>
              <div className="kpi-value">{result.flags.length}</div>
              <div className="kpi-sub">
                {result.flags.length === 0 ? "Clean provenance" : result.flags[0]}
              </div>
            </div>
          </section>

          <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
              <div className="panel-heading" style={{ marginBottom: 0 }}>
                <span>Live Bot Gate Decision Log</span>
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
                    <th>Verdict</th>
                    <th className="num-col">ORPR</th>
                    <th className="num-col">Latency</th>
                    <th className="num-col">Policy Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry, idx) => (
                    <tr key={`${entry.timestamp}-${idx}`}>
                      <td className="mono">{entry.timestamp}</td>
                      <td className="mono">{entry.wallet.slice(0, 8)}...{entry.wallet.slice(-4)}</td>
                      <td>
                        <span className={`badge ${entry.gate === "ALLOW" ? "badge-allow" : "badge-block"}`}>
                          {entry.gate}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: "12px" }}>{entry.verdict}</td>
                      <td className="num-col">{(entry.orpr * 100).toFixed(1)}%</td>
                      <td className="num-col">{entry.latency}s</td>
                      <td className="num-col">
                        {entry.gate === "ALLOW" ? `${entry.maxSol.toFixed(2)} SOL / ${entry.slippageBps}bps` : "Blocked"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
