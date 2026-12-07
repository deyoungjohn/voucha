#!/usr/bin/env node
/**
 * Credit-safe 6-hour background refresher for Voucha's Two-Sided Leaderboard.
 * Staggers GET /api/audit/<wallet> calls against the local Voucha server so
 * data/leaderboard.json stays fresh with zero CoinGecko calls on visitor page loads.
 */

const BASE_URL = (process.env.VOUCHA_LOCAL_URL || "http://127.0.0.1:41780").replace(/\/$/, "");
const STAGGER_MS = Number(process.env.VOUCHA_REFRESH_STAGGER_MS || "1500");

const WATCHLIST = [
  "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk", // Naruza
  "DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k", // Toxic weast
  "suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK", // Cupsey
  "HmBmSYwYEgEZuBUYuDs9xofyqBAkw4ywugB1d7R7sTGh", // Orangie
  "XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7", // Cented
  "CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o", // Cented FN
  "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H", // Oracle Dev
  "ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk", // +1M Whale
  "DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt", // The Doc
  "8oQoMhfBQnRZjg7TDboxTvBCc85qV5yS5aC5g7qcvRgs", // big bags bobby
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  console.log(`[voucha-refresh] Starting staggered refresh of ${WATCHLIST.length} wallets against ${BASE_URL}`);
  let ok = 0;
  let failed = 0;

  for (const wallet of WATCHLIST) {
    try {
      const res = await fetch(`${BASE_URL}/api/audit/${encodeURIComponent(wallet)}`);
      if (!res.ok) {
        failed += 1;
        console.error(`[voucha-refresh] FAIL ${wallet.slice(0, 8)}.. -> HTTP ${res.status}`);
      } else {
        const data = await res.json();
        ok += 1;
        console.log(
          `[voucha-refresh] OK   ${wallet.slice(0, 8)}.. -> ${data.audit?.verdict ?? "?"} (ORPR ${((data.audit?.organic_profit_ratio ?? 0) * 100).toFixed(1)}%)`,
        );
      }
    } catch (err) {
      failed += 1;
      console.error(`[voucha-refresh] ERR  ${wallet.slice(0, 8)}.. -> ${err.message}`);
    }
    await sleep(STAGGER_MS);
  }

  console.log(`[voucha-refresh] Done: ${ok} refreshed, ${failed} failed.`);
  if (ok === 0) process.exit(1);
}

main();
