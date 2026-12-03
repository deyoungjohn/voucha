import type { VouchaAuditResult, VouchaFlag } from "@voucha/core";

function fmtUsd(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPct(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}

export function describeFlag(flag: VouchaFlag): string {
  switch (flag.code) {
    case "TRANSFER_SEEDED_SUPPLY":
      return `TRANSFER_SEEDED_SUPPLY (${flag.token_symbol}): ${flag.unfunded_sell_pct}% of sold supply was unfunded on DEX (${fmtUsd(flag.unfunded_pnl_usd)} staged PnL)${flag.inbound_transfer_sender ? `, top inbound sender ${flag.inbound_transfer_sender}` : ""}${flag.matches_developer_address ? " [MATCHES DEVELOPER]" : ""}.`;
    case "DEV_HANDOFF":
      return `DEV_HANDOFF (${flag.token_symbol}): direct inbound SPL transfer of ${flag.inbound_amount} tokens from token developer ${flag.developer_address}.`;
    case "ANOMALOUS_TRADES_DETECTED":
      return `ANOMALOUS_TRADES_DETECTED: ${flag.anomalous_trade_count} CoinGecko-flagged anomalous trade(s) totaling ${fmtUsd(flag.anomalous_volume_usd)} (${flag.anomalous_volume_pct}% of trade volume).`;
    case "WASH_LOOP_DETECTED":
      return `WASH_LOOP_DETECTED: ${flag.wash_pair_count} matching buy/sell wash pair(s) within <=${flag.max_block_delta} blocks totaling ${fmtUsd(flag.wash_volume_usd)}.`;
    case "UNCOPYABLE_SNIPER":
      return `UNCOPYABLE_SNIPER: median copy window is ${flag.median_copy_window_sec}s across ${flag.sample_positions} position(s), below required minimum ${flag.required_min_sec}s.`;
    case "HISTORICAL_PNL_OUTSIDE_WINDOW":
      return `HISTORICAL_PNL_OUTSIDE_WINDOW: ${fmtUsd(flag.headline_realized_pnl_usd)} headline realized PnL has 0 trades inside the queried window; copyability cannot be verified.`;
    case "TRUNCATED_HISTORY":
      return `TRUNCATED_HISTORY: pagination cap reached (transfers_truncated=${flag.transfers_truncated}, trades_truncated=${flag.trades_truncated}).`;
  }
}

export function buildCopyGateReason(audit: VouchaAuditResult): string {
  if (audit.copy_trade_gate === "ALLOW") {
    return `ALLOW (${audit.verdict}): Organic profit ratio ${fmtPct(audit.organic_profit_ratio)}, median copy window ${audit.median_copy_window_sec}s (>= ${audit.required_min_copy_window_sec}s), zero dev handoffs, anomalous volume ${fmtPct(audit.anomalous_volume_ratio)}.`;
  }

  const flagCodes = audit.flags.map((f) => f.code);
  const flagSummary = flagCodes.length > 0 ? flagCodes.join(", ") : "FAILED_GATE_THRESHOLDS";
  return `BLOCK (${audit.verdict}): Organic profit ratio ${fmtPct(audit.organic_profit_ratio)}, median copy window ${audit.median_copy_window_sec ?? "N/A"}s (required >= ${audit.required_min_copy_window_sec}s). Flags: ${flagSummary}.`;
}

/**
 * Renders a strictly grounded Markdown forensic report directly from deterministic
 * `VouchaAuditResult` values and CoinGecko payload SHA-256 citations.
 */
export function formatGroundedForensicReport(audit: VouchaAuditResult): string {
  const lines: string[] = [
    `# Voucha Forensic Audit — \`${audit.wallet_address}\``,
    "",
    `- **Verdict:** \`${audit.verdict}\` | **Copy-Trade Gate:** \`${audit.copy_trade_gate}\``,
    `- **Headline Realized PnL:** ${fmtUsd(audit.headline_realized_pnl_usd)}`,
    `- **Voucha Verified Organic PnL:** ${fmtUsd(audit.organic_realized_pnl_usd)} (**ORPR:** ${fmtPct(audit.organic_profit_ratio)})`,
    `- **Median Copy Window:** ${audit.median_copy_window_sec !== null ? `${audit.median_copy_window_sec}s` : "Unverified (no trades in window)"} (required >= ${audit.required_min_copy_window_sec}s)`,
    `- **Anomalous / Wash Volume Ratio:** ${fmtPct(audit.anomalous_volume_ratio)}`,
    `- **Indexed Launchpads Detected:** ${audit.launchpads_detected.length > 0 ? audit.launchpads_detected.join(", ") : "None in window"}`,
    `- **Evidence Merkle Root:** \`${audit.evidence_merkle_root}\``,
  ];

  if (audit.oldest_sol_funding?.funderAddress) {
    lines.push(
      `- **Oldest Native SOL Funder:** \`${audit.oldest_sol_funding.funderAddress}\` (${audit.oldest_sol_funding.solAmount ?? 0} SOL at slot ${audit.oldest_sol_funding.fundingSlot ?? "unknown"})`,
    );
  }

  lines.push("", "## Forensic Flags");
  if (audit.flags.length === 0) {
    lines.push("- None — passed all provenance and copyability checks.");
  } else {
    for (const flag of audit.flags) {
      lines.push(`- ${describeFlag(flag)}`);
    }
  }

  if (audit.token_breakdowns.length > 0) {
    lines.push("", "## Top Profitable Token Provenance");
    for (const tok of audit.token_breakdowns.slice(0, 10)) {
      lines.push(
        `- **${tok.symbol}** (\`${tok.token_mint}\`): Headline ${fmtUsd(tok.headline_realized_pnl_usd)} -> Organic ${fmtUsd(tok.organic_realized_pnl_usd)} (Transfer-seeded: ${fmtUsd(tok.transfer_seeded_pnl_usd)}, Anomalous/Wash: ${fmtUsd(tok.anomalous_wash_pnl_usd)}, Copy Window: ${tok.copy_window_sec !== null ? `${tok.copy_window_sec}s` : "N/A"})`,
      );
    }
  }

  lines.push("", `## CoinGecko Payload Citations (${audit.citations.length} payloads, ${audit.api_calls_made} live API calls)`);
  for (const cite of audit.citations) {
    lines.push(`- \`${cite.endpoint}\` — sha256:\`${cite.sha256.slice(0, 16)}...\`${cite.cached ? " (cached)" : ""}`);
  }

  return lines.join("\n");
}
