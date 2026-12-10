"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { GlassSelect } from "@/components/liquid-glass/GlassSelect";
import { GlassTabs } from "@/components/liquid-glass/GlassTabs";
import { GlassTooltip } from "@/components/liquid-glass/GlassTooltip";
import { MotionPagination } from "@/components/MotionPagination";
import type { LeaderboardEntry } from "@/lib/leaderboard";

interface LeaderboardApiData {
  verified: LeaderboardEntry[];
  debunked: LeaderboardEntry[];
  totalAudited: number;
}

const LAUNCHPAD_OPTIONS = [
  { value: "all", label: "All Launchpads" },
  { value: "pump-fun", label: "Pump.fun" },
  { value: "letsbonk-fun", label: "LetsBonk.fun" },
  { value: "meteora-dbc", label: "Meteora DBC" },
  { value: "bags-fm", label: "Bags.fm" },
  { value: "raydium-launchlab", label: "Raydium LaunchLab" },
] as const;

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
  const [page, setPage] = useState<number>(1);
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
  const gatedCount = data?.debunked.length ?? 0;
  const totalUnverifiedFiltered = (data?.debunked ?? []).reduce(
    (sum, r) => sum + Math.max(0, r.headlineRealizedPnlUsd - r.organicRealizedPnlUsd),
    0,
  );
  const avgRealShare =
    verifiedCount > 0
      ? ((data?.verified ?? []).reduce((s, r) => s + r.organicProfitRatio, 0) / verifiedCount) * 100
      : 0;

  return (
    <>
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Wallets Audited</div>
          <div className="kpi-value">{data?.totalAudited ?? 0}</div>
          <div className="kpi-sub">Across 20 Solana launchpads</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Safe to Copy</div>
          <div className="kpi-value" style={{ color: "#4ade80" }}>
            {verifiedCount}
          </div>
          <div className="kpi-sub">Avg {avgRealShare.toFixed(0)}% organic share</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Gated / Low Organic</div>
          <div className="kpi-value" style={{ color: "#f87171" }}>
            {gatedCount}
          </div>
          <div className="kpi-sub">Unverified, fast, or low organic</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Unverified PnL Filtered</div>
          <div className="kpi-value">{fmtUsd(totalUnverifiedFiltered)}</div>
          <div className="kpi-sub">Reported minus organic profit</div>
        </div>
      </section>

      <section className="panel" style={{ padding: 0, overflow: "visible" }}>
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
          <GlassTabs
            ariaLabel="Leaderboard category"
            value={tab}
            onValueChange={(next) => { setTab(next); setPage(1); }}
            options={[
              { value: "verified", label: `Safe to Copy (${verifiedCount})`, dotColor: "var(--verified)" },
              { value: "debunked", label: `Gated / Low Organic (${gatedCount})`, dotColor: "var(--refuse)" },
            ]}
          />

          <GlassSelect
            ariaLabel="Filter by launchpad"
            value={launchpad}
            options={LAUNCHPAD_OPTIONS}
            onValueChange={(lp) => {
              setLaunchpad(lp);
              setPage(1);
              void fetchBoard(lp);
            }}
          />
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Trader</th>
                <th className="num-col">Reported</th>
                <th className="num-col">Organic Profit</th>
                <th className="num-col">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                    Organic Share
                    <GlassTooltip
                      label="About Organic Share"
                      content="Percentage of reported profits backed by verifiable DEX buys within the audit window (ORPR)."
                    />
                  </span>
                </th>
                <th className="num-col">Hold Time</th>
                <th>Status</th>
                <th className="num-col">Check</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "var(--ink-secondary)", textAlign: "center" }}>
                    Loading leaderboard...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "var(--ink-secondary)", textAlign: "center" }}>
                    No wallets found for this launchpad filter.
                  </td>
                </tr>
              ) : (
                rows.slice((page - 1) * 10, page * 10).map((row) => (
                  <tr key={row.walletAddress}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{row.displayName}</div>
                      <div className="mono-copy" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                        {shorten(row.walletAddress)}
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
                      {row.verdict === "VERIFIED_COPYABLE" ? (
                        <span className="badge badge-allow">Safe to Copy</span>
                      ) : row.verdict === "ORGANIC_BUT_UNCOPYABLE" ? (
                        <span className="badge badge-warn">Too Fast</span>
                      ) : row.verdict === "MIXED_PROVENANCE" ? (
                        <span className="badge badge-warn">Mixed</span>
                      ) : (
                        <span className="badge badge-block">Low Organic Share</span>
                      )}
                    </td>
                    <td className="num-col">
                      <Link
                        href={`/app?wallet=${encodeURIComponent(row.walletAddress)}`}
                        className="btn btn-ghost btn-sm"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <MotionPagination
          currentPage={page}
          totalItems={rows.length}
          pageSize={10}
          onPageChange={setPage}
          ariaLabel="Leaderboard pagination"
        />
      </section>
    </>
  );
}
