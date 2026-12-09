#!/usr/bin/env node
import { loadLocalEnv } from "./load-env.mjs";

loadLocalEnv();

const LOCAL_URL = (process.env.VOUCHA_LOCAL_URL ?? "http://127.0.0.1:41780").replace(/\/+$/, "");

async function main() {
  const resp = await fetch(`${LOCAL_URL}/api/internal/watchlist/check`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...((process.env.VOUCHA_INTERNAL_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET)
        ? { "x-voucha-internal-secret": (process.env.VOUCHA_INTERNAL_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET) }
        : {}),
    },
    signal: AbortSignal.timeout(120_000),
  });
  const json = await resp.json();
  if (!resp.ok) {
    throw new Error(`Watchlist check failed (${resp.status}): ${JSON.stringify(json)}`);
  }
  console.log(
    `[watchlist-guardian] Checked ${json.checked} unique wallet(s) across ${json.subscriptions ?? 0} subscription(s); alerts sent: ${json.alertsSent}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
