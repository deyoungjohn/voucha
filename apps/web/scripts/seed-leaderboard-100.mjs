#!/usr/bin/env node
/**
 * Discovers active real Solana mainnet traders from CoinGecko trending/top Solana pools
 * and audits them staggered through the local Voucha server until the persistent
 * leaderboard reaches TARGET_COUNT (default: 100) classified wallets.
 *
 * Pass `--rescore` (or RESCORE=1) to re-audit all existing leaderboard wallets
 * under the current Dual-Gate detector rules.
 */
import { loadLocalEnv } from "./load-env.mjs";

loadLocalEnv();

const LOCAL_URL = (process.env.VOUCHA_LOCAL_URL ?? "http://127.0.0.1:41780").replace(/\/+$/, "");
const CG_KEY = process.env.COINGECKO_API_KEY?.trim() ?? "";
const CG_BASE = (
  process.env.COINGECKO_API_BASE_URL ??
  (CG_KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3")
).replace(/\/+$/, "");
const TARGET_COUNT = Math.max(20, Number(process.env.LEADERBOARD_TARGET ?? "100") || 100);
const DELAY_MS = Math.max(250, Number(process.env.SEED_DELAY_MS ?? "450") || 450);
const RESCORE = process.argv.includes("--rescore") || process.env.RESCORE === "1";

function cgHeaders() {
  const h = { Accept: "application/json" };
  if (CG_KEY) {
    h["x-cg-pro-api-key"] = CG_KEY;
  }
  return h;
}

async function fetchJson(url, headers = {}) {
  const resp = await fetch(url, { headers, signal: AbortSignal.timeout(25_000) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
  return resp.json();
}

async function waitForLocalServer(maxAttempts = 20, delayMs = 1000) {
  let lastErr = null;
  for (let i = 1; i <= maxAttempts; i += 1) {
    try {
      return await fetchJson(`${LOCAL_URL}/api/v1/leaderboard`);
    } catch (err) {
      lastErr = err;
      if (i === 1) {
        console.log(`[seed100] Waiting for local Voucha server at ${LOCAL_URL}...`);
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  const cause = lastErr?.cause?.message || lastErr?.message || String(lastErr);
  throw new Error(`Could not reach ${LOCAL_URL}/api/v1/leaderboard after ${maxAttempts}s (${cause})`);
}

async function discoverActiveSolanaWallets(needed) {
  const wallets = new Set();
  const poolAddresses = new Set();

  const poolUrls = [
    `${CG_BASE}/onchain/networks/solana/trending_pools?page=1`,
    `${CG_BASE}/onchain/networks/solana/trending_pools?page=2`,
    `${CG_BASE}/onchain/networks/solana/pools?page=1`,
    `${CG_BASE}/onchain/networks/solana/pools?page=2`,
  ];

  for (const url of poolUrls) {
    try {
      const json = await fetchJson(url, cgHeaders());
      for (const item of json?.data ?? []) {
        const addr = item?.attributes?.address;
        if (addr && typeof addr === "string") poolAddresses.add(addr);
      }
    } catch (err) {
      console.warn(`[seed100] pool fetch skipped (${url}): ${err.message}`);
    }
  }

  console.log(`[seed100] Discovered ${poolAddresses.size} active Solana pools. Scanning traders...`);

  for (const pool of poolAddresses) {
    if (wallets.size >= needed * 2) break;
    try {
      const trades = await fetchJson(
        `${CG_BASE}/onchain/networks/solana/pools/${encodeURIComponent(pool)}/trades?trade_volume_in_usd_greater_than=500`,
        cgHeaders(),
      );
      for (const t of trades?.data ?? []) {
        const trader = t?.attributes?.tx_from_address;
        if (
          typeof trader === "string" &&
          trader.length >= 32 &&
          trader.length <= 44
        ) {
          wallets.add(trader);
        }
      }
    } catch {
      // skip rate-limited or empty pool
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  return Array.from(wallets);
}

async function main() {
  const initialBoard = await waitForLocalServer();
  const existingList = [
    ...(initialBoard.verified ?? []).map((r) => r.walletAddress),
    ...(initialBoard.debunked ?? []).map((r) => r.walletAddress),
  ];
  const existing = new Set(existingList);
  console.log(
    `[seed100] Current leaderboard: ${existing.size} classified wallets (target: ${TARGET_COUNT}, rescore: ${RESCORE})`,
  );

  if (RESCORE && existingList.length > 0) {
    console.log(`[seed100] Re-scoring ${existingList.length} existing wallets under calibrated Dual-Gate rules...`);
    let rescored = 0;
    let failed = 0;
    for (let i = 0; i < existingList.length; i += 1) {
      const wallet = existingList[i];
      try {
        const res = await fetchJson(`${LOCAL_URL}/api/audit/${encodeURIComponent(wallet)}?latency=5`);
        const verdict = res?.audit?.verdict ?? "UNKNOWN";
        const orpr = ((res?.audit?.organic_profit_ratio ?? 0) * 100).toFixed(1);
        rescored += 1;
        console.log(
          `[rescore] (${i + 1}/${existingList.length}) ${wallet.slice(0, 6)}...${wallet.slice(-4)} -> ${verdict} (${orpr}%)`,
        );
      } catch (err) {
        failed += 1;
        console.warn(`[rescore] Failed ${wallet.slice(0, 6)}...${wallet.slice(-4)}: ${err.message}`);
      }
      await new Promise((r) => setTimeout(r, DELAY_MS));
    }
    const afterBoard = await fetchJson(`${LOCAL_URL}/api/v1/leaderboard`);
    console.log(
      `\n[rescore] Complete! Re-scored=${rescored}, failed=${failed} | Safe to Copy: ${afterBoard.verified?.length ?? 0}, Gated/Low Organic: ${afterBoard.debunked?.length ?? 0}`,
    );
    return;
  }

  if (existing.size >= TARGET_COUNT) {
    console.log(`[seed100] Already at ${existing.size} >= ${TARGET_COUNT} wallets. Pass --rescore to re-audit existing wallets.`);
    return;
  }

  const remaining = TARGET_COUNT - existing.size;
  const candidates = (await discoverActiveSolanaWallets(remaining + 30)).filter(
    (w) => !existing.has(w),
  );
  console.log(`[seed100] Auditing up to ${candidates.length} newly discovered Solana traders...`);

  let added = 0;
  let skippedNeutral = 0;
  let failed = 0;

  for (const wallet of candidates) {
    if (existing.size + added >= TARGET_COUNT) break;
    try {
      const res = await fetchJson(`${LOCAL_URL}/api/audit/${encodeURIComponent(wallet)}?latency=5`);
      const verdict = res?.audit?.verdict;
      if (verdict && verdict !== "INSUFFICIENT_ACTIVITY") {
        added += 1;
        console.log(
          `[seed100] (${existing.size + added}/${TARGET_COUNT}) ${wallet.slice(0, 6)}...${wallet.slice(-4)} -> ${verdict} (${((res.audit.organic_profit_ratio ?? 0) * 100).toFixed(1)}%)`,
        );
      } else {
        skippedNeutral += 1;
      }
    } catch {
      failed += 1;
    }
    await new Promise((r) => setTimeout(r, DELAY_MS));
  }

  const finalBoard = await fetchJson(`${LOCAL_URL}/api/v1/leaderboard`);
  console.log(
    `\n[seed100] Complete! Total classified: ${finalBoard.totalAudited} (Safe: ${finalBoard.verified?.length ?? 0}, Gated/Low Organic: ${finalBoard.debunked?.length ?? 0}) | skipped neutral=${skippedNeutral}, failed=${failed}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
