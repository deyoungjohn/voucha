"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import type { LeaderboardEntry } from "@/lib/leaderboard";

interface LeaderboardApiData {
  verified: LeaderboardEntry[];
  debunked: LeaderboardEntry[];
  totalAudited: number;
}

const LAUNCHPAD_FILTERS = [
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

export function LeaderboardView() {
  const [data, setData] = useState<LeaderboardApiData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<"verified" | "debunked">("verified");
  const [launchpad, setLaunchpad] = useState<string>("all");

  async function fetchBoard(lp: string) {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/leaderboard?launchpad=${encodeURIComponent(lp)}`);
      if (res.ok) {
        setData((await res.json()) as LeaderboardApiData);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchBoard("all");
  }, []);

  const rows = tab === "verified" ? (data?.verified ?? []) : (data?.debunked ?? []);
  const verifiedCount = data?.verified.length ?? 0;
  const debunkedCount = data?.debunked.length ?? 0;
  const totalStagedDeducted = (data?.debunked ?? []).reduce(
    (sum, r) => sum + Math.max(0, r.headlineRealizedPnlUsd - r.organicRealizedPnlUsd),
    0,
  );
  const avgVerifiedOrpr =
    verifiedCount > 0
      ? ((data?.verified ?? []).reduce((s, r) => s + r.organicProfitRatio, 0) / verifiedCount) * 100
      : 0;

  return (
    <>
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Audited Wallets</div>
          <div className="kpi-value">{data?.totalAudited ?? 0}</div>
          <div className="kpi-sub">Indexed across 20 Solana launchpads</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Voucha Verified</div>
          <div className="kpi-value" style={{ color: "#4ade80" }}>
            {verifiedCount}
          </div>
          <div className="kpi-sub">Avg ORPR: {avgVerifiedOrpr.toFixed(1)}%</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Staged PnL Debunked</div>
          <div className="kpi-value" style={{ color: "#f87171" }}>
            {debunkedCount}
          </div>
          <div className="kpi-sub">Transfer-seeded, wash, or sniper</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Staged Profit Deducted</div>
          <div className="kpi-value">{fmtUsd(totalStagedDeducted)}</div>
          <div className="kpi-sub">Headline minus verified organic PnL</div>
        </div>
      </section>

      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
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
              aria-selected={tab === "verified"}
              className={`segmented-tab ${tab === "verified" ? "segmented-tab-active" : ""}`}
              onClick={() => setTab("verified")}
            >
              <span className="status-dot" style={{ background: "var(--verified)" }} />
              Voucha Verified ({verifiedCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "debunked"}
              className={`segmented-tab ${tab === "debunked" ? "segmented-tab-active" : ""}`}
              onClick={() => setTab("debunked")}
            >
              <span className="status-dot" style={{ background: "var(--refuse)" }} />
              Staged PnL Debunked ({debunkedCount})
            </button>
          </div>

          <div className="presets-row" style={{ marginTop: 0 }}>
            {LAUNCHPAD_FILTERS.map((lp) => (
              <button
                key={lp}
                type="button"
                className={`preset-btn mono ${launchpad === lp ? "preset-btn-active" : ""}`}
                onClick={() => {
                  setLaunchpad(lp);
                  void fetchBoard(lp);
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
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ color: "var(--ink-secondary)", textAlign: "center" }}>
                    Loading leaderboard...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ color: "var(--ink-secondary)", textAlign: "center" }}>
                    No wallets in this tab for launchpad filter &quot;{launchpad}&quot;.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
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
                      <Link
                        href={`/app?wallet=${encodeURIComponent(row.walletAddress)}`}
                        className="btn btn-ghost btn-sm"
                      >
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
