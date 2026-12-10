import type {
  ExtractedScreenshotClaim,
  ScreenshotReconciliationResult,
  VouchaAuditResult,
} from "@voucha/core";

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramDocument {
  file_id: string;
  mime_type?: string;
  file_name?: string;
  file_size?: number;
}

export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  username?: string;
  first_name?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  username?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
  document?: TelegramDocument;
  reply_to_message?: TelegramMessage;
}

export interface TelegramInlineQuery {
  id: string;
  from: TelegramUser;
  query: string;
  offset?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  inline_query?: TelegramInlineQuery;
}

const SOLANA_ADDRESS_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const SOL_DOMAIN_RE = /\b([a-z0-9][a-z0-9-_]{0,62}\.sol)\b/i;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function extractSolanaWallet(text?: string | null): string | null {
  if (!text) return null;
  const matches = text.match(SOLANA_ADDRESS_RE);
  if (!matches) return null;
  // Filter out common non-wallet base58-looking words or tx signatures (>44 chars already excluded)
  for (const candidate of matches) {
    if (candidate.length >= 32 && candidate.length <= 44 && /[A-Z]/.test(candidate) && /[a-z0-9]/.test(candidate)) {
      return candidate;
    }
  }
  return matches[0] ?? null;
}

export function extractSolDomain(text?: string | null): string | null {
  if (!text) return null;
  const m = text.match(SOL_DOMAIN_RE);
  return m?.[1]?.toLowerCase() ?? null;
}

export function extractImageFileId(msg?: TelegramMessage | null): {
  fileId: string;
  mimeType: string;
} | null {
  if (!msg) return null;
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    // Telegram orders photo sizes smallest -> largest; pick largest under ~2MB
    const sorted = [...msg.photo].sort((a, b) => (b.width * b.height) - (a.width * a.height));
    const best = sorted.find((p) => !p.file_size || p.file_size < 2_500_000) ?? sorted[0];
    return { fileId: best.file_id, mimeType: "image/jpeg" };
  }
  if (msg.document?.mime_type?.startsWith("image/")) {
    return { fileId: msg.document.file_id, mimeType: msg.document.mime_type };
  }
  return null;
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

function humanFlagLabel(code: string): string {
  switch (code) {
    case "DEV_HANDOFF":
      return "Dev / deployer token handoff";
    case "UNFUNDED_TRANSFER_SELL":
    case "TRANSFER_SEEDED_SUPPLY":
      return "Sold tokens received via transfer (not DEX buys)";
    case "WASH_LOOP_DETECTED":
      return "Wash / self-trading loop detected";
    case "UNCOPYABLE_SNIPER":
      return "Trades exit too fast to copy";
    case "ANOMALOUS_TRADES_DETECTED":
      return "Flagged anomalous swaps";
    case "HISTORICAL_PNL_OUTSIDE_WINDOW":
      return "Reported profits outside recent 30d window";
    case "TRUNCATED_HISTORY":
      return "High-activity wallet (recent window sampled)";
    default:
      return code.replace(/_/g, " ").toLowerCase();
  }
}

export function verdictBadge(verdict: VouchaAuditResult["verdict"]): {
  emoji: string;
  label: string;
  shortLabel: string;
} {
  if (verdict === "VERIFIED_COPYABLE") {
    return { emoji: "🟢", label: "Safe to Copy", shortLabel: "Safe to Copy" };
  }
  if (verdict === "ORGANIC_BUT_UNCOPYABLE") {
    return { emoji: "🟡", label: "Too Fast to Copy (Sniper)", shortLabel: "Sniper" };
  }
  if (verdict === "MIXED_PROVENANCE") {
    return { emoji: "🟡", label: "Mixed Signals — Be Careful", shortLabel: "Mixed" };
  }
  if (verdict === "INSUFFICIENT_ACTIVITY") {
    return { emoji: "⚪", label: "Neutral — Not Enough Activity", shortLabel: "Neutral" };
  }
  return { emoji: "🔴", label: "Low Organic Share — Copy Blocked", shortLabel: "Low Organic" };
}

export function formatWalletVerdictHtml(params: {
  audit: VouchaAuditResult;
  displayName?: string;
  siteUrl: string;
}): { html: string; proofUrl: string } {
  const { audit, displayName, siteUrl } = params;
  const badge = verdictBadge(audit.verdict);
  const orprPct = (audit.organic_profit_ratio * 100).toFixed(1);
  const holdText =
    audit.median_copy_window_sec !== null
      ? `${audit.median_copy_window_sec}s (min ${audit.required_min_copy_window_sec}s)`
      : "Not enough paired trades";
  const uniqueFlags = Array.from(new Set(audit.flags.map((f) => f.code)));
  const titleName =
    displayName && displayName !== shorten(audit.wallet_address)
      ? `${escapeHtml(displayName)} (<code>${escapeHtml(shorten(audit.wallet_address))}</code>)`
      : `<code>${escapeHtml(shorten(audit.wallet_address))}</code>`;

  const lines = [
    `${badge.emoji} <b>${badge.label}</b> — ${titleName}`,
    "",
    `• <b>Reported Profit:</b> ${fmtUsd(audit.headline_realized_pnl_usd)}`,
    `• <b>Real Profit:</b> ${fmtUsd(audit.organic_realized_pnl_usd)} (<b>${orprPct}%</b> organic)`,
    `• <b>Hold Time:</b> ${escapeHtml(holdText)}`,
  ];

  if (audit.verdict === "INSUFFICIENT_ACTIVITY") {
    lines.push("• <b>Note:</b> Not enough recent Solana DEX trading volume to classify.");
  } else if (audit.verdict === "VERIFIED_COPYABLE") {
    lines.push("• <b>Blocking Flags:</b> None");
  } else if (uniqueFlags.length > 0) {
    const topFlags = uniqueFlags
      .slice(0, 3)
      .map((code) => escapeHtml(humanFlagLabel(code)))
      .join("; ");
    lines.push(`• <b>Flags:</b> ${topFlags}`);
  }

  lines.push("");
  lines.push(`<i>Merkle: ${escapeHtml(audit.evidence_merkle_root.slice(0, 18))}… · Data powered by CoinGecko API</i>`);

  const proofUrl = `${siteUrl.replace(/\/+$/, "")}/app?wallet=${encodeURIComponent(audit.wallet_address)}`;
  return { html: lines.join("\n"), proofUrl };
}

export function formatScreenshotReportHtml(params: {
  claim: ExtractedScreenshotClaim;
  reconciliation?: ScreenshotReconciliationResult | null;
  audit?: VouchaAuditResult | null;
  siteUrl: string;
}): { html: string; proofUrl?: string } {
  const { claim, reconciliation, audit, siteUrl } = params;
  const lines: string[] = [];

  if (reconciliation && audit) {
    const recEmoji =
      reconciliation.claim_verdict === "CLAIM_VERIFIED"
        ? "🟢"
        : reconciliation.claim_verdict === "CLAIM_EXAGGERATED"
          ? "🟡"
          : "🔴";
    const recLabel = reconciliation.claim_verdict.replace(/_/g, " ");
    lines.push(`${recEmoji} <b>Screenshot Check: ${escapeHtml(recLabel)}</b>`);
    lines.push("");
    lines.push(
      `• <b>Card Claimed:</b> ${fmtUsd(claim.claimed_pnl_usd)} on <b>${escapeHtml(claim.token_symbol)}</b> (${escapeHtml(claim.platform_detected)})`,
    );
    lines.push(
      `• <b>Onchain Real Profit:</b> ${fmtUsd(audit.organic_realized_pnl_usd)} (<b>${(audit.organic_profit_ratio * 100).toFixed(1)}%</b> organic)`,
    );
    lines.push(`• <b>Summary:</b> ${escapeHtml(reconciliation.explanation)}`);
    lines.push("");
    lines.push(`<i>Data powered by CoinGecko API</i>`);
    const proofUrl = `${siteUrl.replace(/\/+$/, "")}/app?wallet=${encodeURIComponent(audit.wallet_address)}`;
    return { html: lines.join("\n"), proofUrl };
  }

  lines.push(`🔍 <b>PnL Screenshot Extracted (${escapeHtml(claim.platform_detected)})</b>`);
  lines.push("");
  lines.push(`• <b>Token:</b> ${escapeHtml(claim.token_symbol)}`);
  lines.push(`• <b>Claimed Profit:</b> ${fmtUsd(claim.claimed_pnl_usd)}`);
  if (typeof claim.claimed_roi_pct === "number") {
    lines.push(`• <b>Claimed ROI:</b> ${claim.claimed_roi_pct.toFixed(1)}%`);
  }
  if (claim.wallet_or_handle_if_visible) {
    lines.push(`• <b>Visible Handle/Wallet:</b> <code>${escapeHtml(claim.wallet_or_handle_if_visible)}</code>`);
  }
  lines.push("");
  lines.push(
    "Reply with the trader's <b>Solana wallet address</b> (e.g. <code>@thevouchabot &lt;wallet&gt;</code>) to reconcile this screenshot against real onchain PnL.",
  );
  return { html: lines.join("\n") };
}

export async function telegramApiCall<T = unknown>(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<T> {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await resp.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? resp.status}`);
  }
  return json.result as T;
}

export async function downloadTelegramImageAsBase64(
  token: string,
  fileId: string,
): Promise<string> {
  const fileInfo = await telegramApiCall<{ file_path?: string }>(token, "getFile", {
    file_id: fileId,
  });
  if (!fileInfo.file_path) {
    throw new Error("Telegram getFile returned no file_path.");
  }
  const downloadResp = await fetch(
    `https://api.telegram.org/file/bot${token}/${fileInfo.file_path}`,
    { signal: AbortSignal.timeout(15_000) },
  );
  if (!downloadResp.ok) {
    throw new Error(`Failed to download Telegram file (${downloadResp.status}).`);
  }
  const arrayBuf = await downloadResp.arrayBuffer();
  return Buffer.from(arrayBuf).toString("base64");
}
