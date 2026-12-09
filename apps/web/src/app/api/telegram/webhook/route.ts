import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolDomainToAddress,
  type ExtractedScreenshotClaim,
  type ScreenshotReconciliationResult,
  type VouchaAuditResult,
} from "@voucha/core";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { addWatchedWallet, listWatchedWalletsForChat, removeWatchedWallet } from "@/lib/watchlist";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { resolveWalletAudit } from "@/lib/showcase";
import { linkTelegramIdentityForUser } from "@/lib/agent-settings";
import { consumeTelegramLinkToken } from "@/lib/session";
import {
  downloadTelegramImageAsBase64,
  escapeHtml,
  extractImageFileId,
  extractSolDomain,
  extractSolanaWallet,
  formatScreenshotReportHtml,
  formatWalletVerdictHtml,
  telegramApiCall,
  verdictBadge,
  type TelegramInlineQuery,
  type TelegramMessage,
  type TelegramUpdate,
} from "@/lib/telegram";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://voucha.incepture.dev").replace(
  /\/+$/,
  "",
);

function getInternalBaseUrl(): string {
  const port = process.env.PORT ?? "41780";
  return `http://127.0.0.1:${port}`;
}

function isBotMentionedOrCommanded(msg: TelegramMessage, botUsername: string): boolean {
  if (msg.chat.type === "private") return true;
  const combined = `${msg.text ?? ""} ${msg.caption ?? ""}`.toLowerCase();
  if (/^\/(vouch|check|audit|watch|unwatch|watchlist|start|help)(@\w+)?\b/.test(combined.trim())) {
    return true;
  }
  if (botUsername && combined.includes(`@${botUsername.toLowerCase()}`)) {
    return true;
  }
  // If replying directly to a message sent by this bot
  if (
    msg.reply_to_message?.from?.is_bot &&
    botUsername &&
    msg.reply_to_message.from.username?.toLowerCase() === botUsername.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function buildHelpHtml(botUsername: string): string {
  const handle = botUsername ? `@${escapeHtml(botUsername)}` : "@thevouchabot";
  return [
    `<b>Voucha — Solana Smart-Money Veracity Bot</b>`,
    "",
    `Check if a Solana trader's PnL is real and copyable before you follow them:`,
    "",
    `1. <b>Direct Message:</b> Paste any Solana wallet address or forward a PnL screenshot right here.`,
    `2. <b>In Groups:</b> Reply to any PnL screenshot or wallet message with <code>${handle}</code> (or <code>/vouch &lt;wallet&gt;</code>).`,
    `3. <b>Inline in Any Chat:</b> Type <code>${handle} &lt;wallet or .sol&gt;</code> in any personal chat or group and tap the verdict card.`,
    `4. <b>24/7 Watchlist Guardian:</b> Run <code>/watch &lt;wallet or .sol&gt;</code> to get proactive alerts if a Safe-to-Copy trader degrades.`,
    "",
    `<i>Data powered by CoinGecko API · <a href="${SITE_URL}/app">voucha.incepture.dev</a></i>`,
  ].join("\n");
}

async function handleInlineQuery(
  token: string,
  botUsername: string,
  inlineQuery: TelegramInlineQuery,
): Promise<void> {
  const query = inlineQuery.query.trim();
  let wallet = extractSolanaWallet(query);
  if (!wallet) {
    const solDom = extractSolDomain(query);
    if (solDom) {
      wallet = await resolveSolDomainToAddress(solDom);
    } else if (query.length >= 2 && query.length <= 40) {
      wallet = await resolveWalletFromTextOrRegistry(query);
    }
  }

  if (!wallet) {
    // Show instant showcase examples when user hasn't finished typing a wallet
    const examples = SHOWCASE_PRESETS.slice(0, 3).map((preset, idx) => ({
      type: "article",
      id: `preset-${idx}`,
      title: `${preset.label} — ${preset.badge}`,
      description: `Check ${preset.walletAddress.slice(0, 6)}…${preset.walletAddress.slice(-4)} on Voucha`,
      input_message_content: {
        message_text: [
          `${preset.badgeTone === "green" ? "🟢" : preset.badgeTone === "yellow" ? "🟡" : "🔴"} <b>${escapeHtml(preset.label)}</b> — ${escapeHtml(preset.badge)}`,
          `<code>${escapeHtml(preset.walletAddress)}</code>`,
          `<i>Type @${escapeHtml(botUsername || "thevouchabot")} &lt;wallet&gt; to run a live audit.</i>`,
        ].join("\n"),
        parse_mode: "HTML",
      },
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Open Full Proof on Voucha",
              url: `${SITE_URL}/app?wallet=${encodeURIComponent(preset.walletAddress)}`,
            },
          ],
        ],
      },
    }));

    await telegramApiCall(token, "answerInlineQuery", {
      inline_query_id: inlineQuery.id,
      results: examples,
      cache_time: 30,
    });
    return;
  }

  try {
    const { audit, mode } = await resolveWalletAudit(wallet, 5);
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    const badge = verdictBadge(audit.verdict);
    const { html, proofUrl } = formatWalletVerdictHtml({
      audit,
      displayName: identity.displayName,
      siteUrl: SITE_URL,
    });

    await telegramApiCall(token, "answerInlineQuery", {
      inline_query_id: inlineQuery.id,
      results: [
        {
          type: "article",
          id: `audit-${wallet.slice(0, 16)}`,
          title: `${badge.emoji} ${badge.label} (${(audit.organic_profit_ratio * 100).toFixed(0)}% Real PnL)`,
          description: `Tap to send · Real: $${audit.organic_realized_pnl_usd.toLocaleString("en-US", { maximumFractionDigits: 0 })} vs Reported: $${audit.headline_realized_pnl_usd.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
          input_message_content: {
            message_text: html,
            parse_mode: "HTML",
            disable_web_page_preview: true,
          },
          reply_markup: {
            inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]],
          },
        },
      ],
      cache_time: 60,
    });
  } catch (err) {
    await telegramApiCall(token, "answerInlineQuery", {
      inline_query_id: inlineQuery.id,
      results: [
        {
          type: "article",
          id: "audit-error",
          title: "Could not audit wallet right now",
          description: err instanceof Error ? err.message.slice(0, 80) : "Try again in a moment",
          input_message_content: {
            message_text: `Could not audit <code>${escapeHtml(wallet)}</code> right now. Try again on <a href="${SITE_URL}/app?wallet=${encodeURIComponent(wallet)}">voucha.incepture.dev</a>.`,
            parse_mode: "HTML",
          },
        },
      ],
      cache_time: 5,
    });
  }
}

async function handleMessage(
  token: string,
  botUsername: string,
  msg: TelegramMessage,
): Promise<void> {
  if (!isBotMentionedOrCommanded(msg, botUsername)) {
    return;
  }

  const chatId = msg.chat.id;
  const replyToId = msg.message_id;
  const rawText = (msg.text ?? msg.caption ?? "").trim();

  const deepLinkAuthMatch = rawText.match(/^\/start(?:@\w+)?\s+link_([a-f0-9]{32})\b/i);
  if (deepLinkAuthMatch?.[1]) {
    const linkedUserId = await consumeTelegramLinkToken(deepLinkAuthMatch[1]);
    if (!linkedUserId) {
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        text: "<b>Link token expired or already used.</b>\n\nOpen <b>voucha.incepture.dev/app/settings</b> and click <i>Connect via Telegram (@thevouchabot)</i> again for a fresh link.",
        parse_mode: "HTML",
        reply_to_message_id: replyToId,
      });
      return;
    }
    await linkTelegramIdentityForUser(linkedUserId, msg.from?.username ?? null);
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      text: "<b>Telegram Linked to Voucha Agent</b>\n\nYour persistent Agent Settings are now unlocked. Return to <b>voucha.incepture.dev/app/settings</b> and tap <i>Refresh</i> to configure your guardrails and vault.",
      parse_mode: "HTML",
      reply_to_message_id: replyToId,
    });
    return;
  }

  const deepLinkWatchMatch = rawText.match(/^\/start(?:@\w+)?\s+watch_([1-9A-HJ-NP-Za-km-z]{32,44})\b/i);
  if (deepLinkWatchMatch?.[1]) {
    const targetWallet = deepLinkWatchMatch[1];
    await telegramApiCall(token, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => undefined);
    try {
      const { audit, mode } = await resolveWalletAudit(targetWallet, 5);
      const identity = await resolveSolanaIdentityWithRegistry(targetWallet, {
        skipRemoteLookup: mode === "showcase",
      });
      await recordLeaderboardAudit(audit, identity);
      await addWatchedWallet({
        chatId,
        walletAddress: targetWallet,
        displayName: identity.displayName,
        lastVerdict: audit.verdict,
        lastOrpr: audit.organic_profit_ratio,
        lastCheckedIso: new Date().toISOString(),
      });
      const b = verdictBadge(audit.verdict);
      const proofUrl = `${SITE_URL}/app?wallet=${encodeURIComponent(targetWallet)}`;
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: [
          `👁️ <b>Now Watching ${escapeHtml(identity.displayName)}</b>`,
          `Baseline: ${b.emoji} <b>${escapeHtml(b.label)}</b> (${(audit.organic_profit_ratio * 100).toFixed(1)}% real profit share)`,
          "",
          `Alerts are private to this chat. Voucha will notify you automatically if this trader degrades.`,
        ].join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]] },
      });
    } catch (err) {
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: `⚠️ Could not start watching that wallet: ${escapeHtml(err instanceof Error ? err.message : String(err))}`,
        parse_mode: "HTML",
      }).catch(() => undefined);
    }
    return;
  }

  if (/^\/(start|help)(@\w+)?\b/i.test(rawText)) {
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: buildHelpHtml(botUsername),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    return;
  }

  if (/^\/watchlist(@\w+)?\b/i.test(rawText)) {
    const items = await listWatchedWalletsForChat(chatId);
    const listText =
      items.length === 0
        ? "No wallets watched in this chat yet. Run <code>/watch &lt;wallet or .sol&gt;</code> to enable 24/7 degradation alerts."
        : [
            `<b>👁️ Watched Solana Wallets (${items.length})</b>`,
            "",
            ...items.map((item) => {
              const b = verdictBadge(item.lastVerdict);
              return `• ${b.emoji} <b>${escapeHtml(item.displayName)}</b> — ${escapeHtml(b.shortLabel)} (${(item.lastOrpr * 100).toFixed(0)}% real)`;
            }),
            "",
            "<i>Use /unwatch &lt;wallet&gt; to stop alerts · Data by CoinGecko API</i>",
          ].join("\n");
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: listText,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    return;
  }

  let wallet =
    extractSolanaWallet(msg.text) ??
    extractSolanaWallet(msg.caption) ??
    extractSolanaWallet(msg.reply_to_message?.text) ??
    extractSolanaWallet(msg.reply_to_message?.caption);

  if (!wallet) {
    const solDom =
      extractSolDomain(msg.text) ??
      extractSolDomain(msg.caption) ??
      extractSolDomain(msg.reply_to_message?.text) ??
      extractSolDomain(msg.reply_to_message?.caption);
    if (solDom) {
      wallet = await resolveSolDomainToAddress(solDom);
    } else {
      const strippedCmd = rawText.replace(/^\/\w+(@\w+)?\s*/i, "").replace(/@\w+/g, "").trim();
      if (strippedCmd.length >= 2 && strippedCmd.length <= 40) {
        wallet = await resolveWalletFromTextOrRegistry(strippedCmd);
      }
    }
  }

  if (/^\/unwatch(@\w+)?\b/i.test(rawText)) {
    if (!wallet) {
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: "Specify a wallet address or .sol domain to unwatch (e.g. <code>/unwatch toly.sol</code>).",
        parse_mode: "HTML",
      });
      return;
    }
    const removed = await removeWatchedWallet(chatId, wallet);
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: removed
        ? `✅ Stopped watching <code>${escapeHtml(wallet.slice(0, 6))}…${escapeHtml(wallet.slice(-4))}</code>.`
        : `That wallet was not on this chat's watchlist.`,
      parse_mode: "HTML",
    });
    return;
  }

  if (/^\/watch(@\w+)?\b/i.test(rawText)) {
    if (!wallet) {
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: "Include a Solana wallet, .sol domain, or KOL name (e.g. <code>/watch Naruza</code> or <code>/watch toly.sol</code>).",
        parse_mode: "HTML",
      });
      return;
    }
    await telegramApiCall(token, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => undefined);
    try {
      const { audit, mode } = await resolveWalletAudit(wallet, 5);
      const identity = await resolveSolanaIdentityWithRegistry(wallet, { skipRemoteLookup: mode === "showcase" });
      await recordLeaderboardAudit(audit, identity);
      await addWatchedWallet({
        chatId,
        walletAddress: wallet,
        displayName: identity.displayName,
        lastVerdict: audit.verdict,
        lastOrpr: audit.organic_profit_ratio,
        lastCheckedIso: new Date().toISOString(),
      });
      const b = verdictBadge(audit.verdict);
      const proofUrl = `${SITE_URL}/app?wallet=${encodeURIComponent(wallet)}`;
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: [
          `👁️ <b>Now Watching ${escapeHtml(identity.displayName)}</b>`,
          `Baseline: ${b.emoji} <b>${escapeHtml(b.label)}</b> (${(audit.organic_profit_ratio * 100).toFixed(1)}% real profit share)`,
          "",
          `Voucha will alert this chat automatically if this trader degrades or starts wash/transfer-seeded selling.`,
        ].join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]] },
      });
    } catch (err) {
      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: `⚠️ Could not watch wallet: ${escapeHtml(err instanceof Error ? err.message : String(err))}`,
        parse_mode: "HTML",
      }).catch(() => undefined);
    }
    return;
  }

  const image = extractImageFileId(msg) ?? extractImageFileId(msg.reply_to_message);

  if (!wallet && !image) {
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: buildHelpHtml(botUsername),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    return;
  }

  // Show "typing..." indicator while running live audit / OCR
  await telegramApiCall(token, "sendChatAction", {
    chat_id: chatId,
    action: "typing",
  }).catch(() => undefined);

  try {
    if (image) {
      const imageBase64 = await downloadTelegramImageAsBase64(token, image.fileId);
      const ocrResp = await fetch(`${getInternalBaseUrl()}/api/v1/audit/screenshot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64,
          mimeType: image.mimeType,
          ...(wallet ? { walletAddress: wallet } : {}),
        }),
        signal: AbortSignal.timeout(35_000),
      });
      const ocrJson = (await ocrResp.json()) as {
        noClaimDetected?: boolean;
        extractedClaim?: ExtractedScreenshotClaim | null;
        reconciliation?: ScreenshotReconciliationResult | null;
        audit?: VouchaAuditResult | null;
        error?: string;
      };

      if (!ocrResp.ok) {
        throw new Error(ocrJson.error ?? "Could not analyze that screenshot.");
      }

      if (ocrJson.noClaimDetected || !ocrJson.extractedClaim) {
        if (ocrJson.audit) {
          const { html, proofUrl } = formatWalletVerdictHtml({
            audit: ocrJson.audit,
            siteUrl: SITE_URL,
          });
          await telegramApiCall(token, "sendMessage", {
            chat_id: chatId,
            reply_to_message_id: replyToId,
            text: `ℹ️ <i>No PnL claim found in this screenshot — ran a direct wallet audit instead:</i>\n\n${html}`,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: {
              inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]],
            },
          });
          return;
        }
        await telegramApiCall(token, "sendMessage", {
          chat_id: chatId,
          reply_to_message_id: replyToId,
          text: "ℹ️ <b>No PnL claim detected</b> in this screenshot. Send a trading PnL card or paste a Solana wallet address to audit.",
          parse_mode: "HTML",
        });
        return;
      }

      const { html, proofUrl } = formatScreenshotReportHtml({
        claim: ocrJson.extractedClaim,
        reconciliation: ocrJson.reconciliation,
        audit: ocrJson.audit,
        siteUrl: SITE_URL,
      });

      await telegramApiCall(token, "sendMessage", {
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(proofUrl
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]],
              },
            }
          : {}),
      });
      return;
    }

    // Wallet-only audit
    const { audit, mode } = await resolveWalletAudit(wallet!, 5);
    const identity = await resolveSolanaIdentityWithRegistry(wallet!, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    const { html, proofUrl } = formatWalletVerdictHtml({
      audit,
      displayName: identity.displayName,
      siteUrl: SITE_URL,
    });

    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [[{ text: "Open Full Proof on Voucha", url: proofUrl }]],
      },
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await telegramApiCall(token, "sendMessage", {
      chat_id: chatId,
      reply_to_message_id: replyToId,
      text: `⚠️ <b>Audit failed:</b> ${escapeHtml(errMsg.slice(0, 240))}`,
      parse_mode: "HTML",
    }).catch(() => undefined);
  }
}

export async function GET() {
  const configured = Boolean(process.env.TELEGRAM_BOT_TOKEN);
  return NextResponse.json({
    ok: true,
    service: "voucha-telegram-webhook",
    configured,
    botUsername: process.env.TELEGRAM_BOT_USERNAME ?? null,
  });
}

export async function POST(request: NextRequest) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(
      { error: "TELEGRAM_BOT_TOKEN is not configured." },
      { status: 503 },
    );
  }

  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expectedSecret) {
    return NextResponse.json(
      { error: "TELEGRAM_WEBHOOK_SECRET is not configured." },
      { status: 503 },
    );
  }
  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token")?.trim() ?? "";
  const a = Buffer.from(receivedSecret, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Unauthorized webhook request." }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ error: "Invalid JSON update." }, { status: 400 });
  }

  const botUsername = (process.env.TELEGRAM_BOT_USERNAME ?? "thevouchabot").replace(/^@/, "").trim();

  try {
    if (update.inline_query) {
      await handleInlineQuery(token, botUsername, update.inline_query);
    } else if (update.message) {
      await handleMessage(token, botUsername, update.message);
    }
  } catch (err) {
    console.error("[telegram-webhook] error:", err);
  }

  // Always return 200 to Telegram so it does not endlessly retry failed updates
  return NextResponse.json({ ok: true });
}
