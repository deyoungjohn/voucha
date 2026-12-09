#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { loadLocalEnv } from "./load-env.mjs";

const loadedEnvFiles = loadLocalEnv();

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) {
  console.error(
    "Missing TELEGRAM_BOT_TOKEN. Set it in .env / .env.local or your shell environment.",
  );
  process.exit(1);
}

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://voucha.incepture.dev").replace(
  /\/+$/,
  "",
);
const webhookUrl = `${siteUrl}/api/telegram/webhook`;
const envSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const secret = envSecret || randomBytes(24).toString("hex");

async function tg(method, body) {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const json = await resp.json();
  if (!json.ok) {
    throw new Error(`Telegram ${method} failed: ${json.description ?? resp.status}`);
  }
  return json.result;
}

async function main() {
  if (loadedEnvFiles.length > 0) {
    console.log(`Loaded env from: ${loadedEnvFiles.join(", ")}`);
  }

  const me = await tg("getMe");
  console.log(`Bot verified: @${me.username} (id=${me.id})`);
  console.log(`  can_read_all_group_messages: ${me.can_read_all_group_messages}`);
  console.log(`  supports_inline_queries:     ${me.supports_inline_queries}`);

  await tg("setWebhook", {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["message", "inline_query"],
    drop_pending_updates: true,
  });

  await tg("setMyCommands", {
    commands: [
      { command: "vouch", description: "Check a Solana wallet, .sol domain, or replied screenshot" },
      { command: "watch", description: "Watch a trader 24/7 for PnL degradation alerts" },
      { command: "watchlist", description: "List watched traders in this chat" },
      { command: "unwatch", description: "Stop watching a trader" },
      { command: "help", description: "How to use Voucha in DMs, groups, and inline" },
    ],
  });

  const info = await tg("getWebhookInfo");
  console.log(`\nWebhook registered: ${info.url}`);
  console.log(`Pending updates:    ${info.pending_update_count}`);
  console.log(
    `Webhook secret:     ${envSecret ? "loaded from local .env (preserved)" : `generated (${secret}) — save to .env`}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
