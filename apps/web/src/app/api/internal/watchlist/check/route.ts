import { NextRequest, NextResponse } from "next/server";
import { resolveSolanaIdentity } from "@voucha/core";
import { resolveWalletAudit } from "@/lib/showcase";
import { escapeHtml, telegramApiCall, verdictBadge } from "@/lib/telegram";
import {
  hasVerdictDegraded,
  listAllWatchedWallets,
  updateWatchedWalletSnapshot,
} from "@/lib/watchlist";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://voucha.incepture.dev").replace(
  /\/+$/,
  "",
);

/**
 * Proactive 24/7 Watchlist Guardian check endpoint.
 * Re-audits all watched wallets via CoinGecko API and pushes Telegram alerts
 * whenever a trader's veracity degrades or real profit share drops by >= 15%.
 */
export async function POST(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const isLocal = host.startsWith("127.0.0.1") || host.startsWith("localhost");
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const providedSecret = request.headers.get("x-voucha-internal-secret")?.trim();

  if (!isLocal && (!expectedSecret || providedSecret !== expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const watched = await listAllWatchedWallets();
  if (watched.length === 0) {
    return NextResponse.json({ ok: true, checked: 0, alertsSent: 0 });
  }

  // Deduplicate wallets so we only audit each unique Solana address once per cycle
  const uniqueWallets = Array.from(new Set(watched.map((w) => w.walletAddress)));
  const freshAudits = new Map<
    string,
    { verdict: Awaited<ReturnType<typeof resolveWalletAudit>>["audit"]["verdict"]; orpr: number; displayName: string; topFlag: string | null }
  >();

  for (const wallet of uniqueWallets) {
    try {
      const { audit, mode } = await resolveWalletAudit(wallet, 5);
      const identity = await resolveSolanaIdentity(wallet, {
        skipRemoteLookup: mode === "showcase",
      });
      freshAudits.set(wallet, {
        verdict: audit.verdict,
        orpr: audit.organic_profit_ratio,
        displayName: identity.displayName,
        topFlag: audit.flags[0]?.code ?? null,
      });
    } catch {
      // Skip transient RPC/API failure for this wallet
    }
  }

  let alertsSent = 0;
  for (const entry of watched) {
    const fresh = freshAudits.get(entry.walletAddress);
    if (!fresh) continue;

    const degraded = hasVerdictDegraded({
      prevVerdict: entry.lastVerdict,
      nextVerdict: fresh.verdict,
      prevOrpr: entry.lastOrpr,
      nextOrpr: fresh.orpr,
    });

    if (degraded && token) {
      const prevBadge = verdictBadge(entry.lastVerdict);
      const nextBadge = verdictBadge(fresh.verdict);
      const proofUrl = `${SITE_URL}/app?wallet=${encodeURIComponent(entry.walletAddress)}`;
      const html = [
        `🚨 <b>Voucha Watchlist Alert — ${escapeHtml(fresh.displayName)}</b>`,
        "",
        `• <b>Status Changed:</b> ${prevBadge.emoji} ${escapeHtml(prevBadge.shortLabel)} → ${nextBadge.emoji} <b>${escapeHtml(nextBadge.label)}</b>`,
        `• <b>Real Profit Share:</b> ${(entry.lastOrpr * 100).toFixed(1)}% → <b>${(fresh.orpr * 100).toFixed(1)}%</b>`,
        "",
        `<i>Review before your copy-bot mirrors any further trades · Data by CoinGecko API</i>`,
      ].join("\n");

      try {
        await telegramApiCall(token, "sendMessage", {
          chat_id: entry.chatId,
          text: html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: {
            inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]],
          },
        });
        alertsSent += 1;
      } catch {
        // Non-fatal if user blocked the bot
      }
    }

    await updateWatchedWalletSnapshot({
      chatId: entry.chatId,
      walletAddress: entry.walletAddress,
      verdict: fresh.verdict,
      orpr: fresh.orpr,
    });
  }

  return NextResponse.json({
    ok: true,
    checked: uniqueWallets.length,
    subscriptions: watched.length,
    alertsSent,
  });
}
