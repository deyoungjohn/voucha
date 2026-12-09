import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { VouchaAuditResult } from "@voucha/core";
import { resolveSolanaIdentityWithRegistry } from "@/lib/kol-registry";
import {
  executeAutonomousMemoAnchor,
  listAllActiveAgentMandatesInternal,
  loadScopedAgentKeypair,
  recordAgentExecution,
  revokeAgentMandate,
} from "@/lib/agent-wallet";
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
 * Proactive 24/7 Watchlist & Mandate Guardian check endpoint.
 * Re-audits all watched wallets and active autonomous mandates via CoinGecko API:
 * - Pushes private Telegram alerts when a watched trader degrades
 * - Autonomously revokes active copy-trade mandates on degradation and anchors a revocation receipt onchain
 */
function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export async function POST(request: NextRequest) {
  const expectedSecret =
    process.env.VOUCHA_INTERNAL_SECRET?.trim() ||
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { error: "Internal watchlist secret is not configured." },
      { status: 503 },
    );
  }
  const providedSecret = request.headers.get("x-voucha-internal-secret")?.trim() ?? "";
  if (!providedSecret || !safeEqual(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const [watched, activeMandates] = await Promise.all([
    listAllWatchedWallets(),
    listAllActiveAgentMandatesInternal(),
  ]);

  const uniqueWallets = Array.from(
    new Set([
      ...watched.map((w) => w.walletAddress),
      ...activeMandates.map((m) => m.walletAddress),
    ]),
  );

  if (uniqueWallets.length === 0) {
    return NextResponse.json({
      ok: true,
      checked: 0,
      subscriptions: 0,
      alertsSent: 0,
      mandatesRevoked: 0,
    });
  }

  const freshAudits = new Map<
    string,
    { audit: VouchaAuditResult; displayName: string }
  >();

  for (const wallet of uniqueWallets) {
    try {
      const { audit, mode } = await resolveWalletAudit(wallet, 5);
      const identity = await resolveSolanaIdentityWithRegistry(wallet, {
        skipRemoteLookup: mode === "showcase",
      });
      freshAudits.set(wallet, { audit, displayName: identity.displayName });
    } catch {
      // Skip transient RPC/API failure for this wallet
    }
  }

  // Autonomous Action: revoke any active mandate whose trader degraded
  let mandatesRevoked = 0;
  const revokedWalletSet = new Set<string>();
  const hasAgentKeypair = Boolean(loadScopedAgentKeypair());

  for (const mandate of activeMandates) {
    if (!mandate.autoRevokeOnDegrade) continue;
    const fresh = freshAudits.get(mandate.walletAddress);
    if (!fresh) continue;

    const degraded =
      fresh.audit.copy_trade_gate !== "ALLOW" ||
      hasVerdictDegraded({
        prevVerdict: mandate.lastVerdict,
        nextVerdict: fresh.audit.verdict,
        prevOrpr: mandate.lastOrpr,
        nextOrpr: fresh.audit.organic_profit_ratio,
      });

    if (degraded) {
      const reason = `Auto-revoked by Voucha Guardian: trader degraded to ${fresh.audit.verdict} (${(fresh.audit.organic_profit_ratio * 100).toFixed(1)}% real profit share).`;
      let revTxSig: string | undefined;
      if (hasAgentKeypair) {
        try {
          const rec = await executeAutonomousMemoAnchor({
            userId: mandate.userId,
            audit: fresh.audit,
            displayName: fresh.displayName,
            actionType: "MANDATE_AUTO_REVOKE",
            reason,
            allowOperatorKeypairForInternalCron: true,
          });
          revTxSig = rec.txSignature;
        } catch {
          await recordAgentExecution({
            userId: mandate.userId,
            actionType: "MANDATE_AUTO_REVOKE",
            walletAddress: mandate.walletAddress,
            displayName: fresh.displayName,
            verdict: fresh.audit.verdict,
            solAmount: 0,
            outputSummary: "Mandate auto-revoked — 0 SOL risked",
            status: "CONFIRMED",
            reason,
          });
        }
      } else {
        await recordAgentExecution({
          userId: mandate.userId,
          actionType: "MANDATE_AUTO_REVOKE",
          walletAddress: mandate.walletAddress,
          displayName: fresh.displayName,
          verdict: fresh.audit.verdict,
          solAmount: 0,
          outputSummary: "Mandate auto-revoked — 0 SOL risked",
          status: "CONFIRMED",
          reason,
        });
      }
      await revokeAgentMandate(mandate.userId, mandate.walletAddress, reason, revTxSig);
      revokedWalletSet.add(mandate.walletAddress);
      mandatesRevoked += 1;
    }
  }

  let alertsSent = 0;
  for (const entry of watched) {
    const fresh = freshAudits.get(entry.walletAddress);
    if (!fresh) continue;

    const degraded = hasVerdictDegraded({
      prevVerdict: entry.lastVerdict,
      nextVerdict: fresh.audit.verdict,
      prevOrpr: entry.lastOrpr,
      nextOrpr: fresh.audit.organic_profit_ratio,
    });

    if (degraded && token) {
      const prevBadge = verdictBadge(entry.lastVerdict);
      const nextBadge = verdictBadge(fresh.audit.verdict);
      const proofUrl = `${SITE_URL}/app?wallet=${encodeURIComponent(entry.walletAddress)}`;
      const wasRevoked = revokedWalletSet.has(entry.walletAddress);
      const html = [
        `🚨 <b>Voucha Watchlist Alert — ${escapeHtml(fresh.displayName)}</b>`,
        "",
        `• <b>Status Changed:</b> ${prevBadge.emoji} ${escapeHtml(prevBadge.shortLabel)} → ${nextBadge.emoji} <b>${escapeHtml(nextBadge.label)}</b>`,
        `• <b>Real Profit Share:</b> ${(entry.lastOrpr * 100).toFixed(1)}% → <b>${(fresh.audit.organic_profit_ratio * 100).toFixed(1)}%</b>`,
        ...(wasRevoked
          ? [`• <b>Autonomous Action:</b> Copy-trade mandate auto-revoked (0 SOL risked).`]
          : []),
        "",
        `<i>Review before mirroring any further trades · Data by CoinGecko API</i>`,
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
      verdict: fresh.audit.verdict,
      orpr: fresh.audit.organic_profit_ratio,
    });
  }

  return NextResponse.json({
    ok: true,
    checked: uniqueWallets.length,
    subscriptions: watched.length,
    alertsSent,
    mandatesRevoked,
  });
}
