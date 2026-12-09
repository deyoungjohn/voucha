#!/usr/bin/env node
/**
 * Syncs 100–1,000 real Solana KOL and named-trader wallets into apps/web/data/kol-registry.json
 * without fabricating any addresses.
 *
 * Sources (deduplicated by canonical Solana base58 address):
 *  1. Curated mainnet KOL seed (KNOWN_KOL_WALLETS minus synthetic demo entries)
 *  2. Kolscan public leaderboard (if reachable without Cloudflare challenge)
 *  3. Existing Voucha leaderboard (apps/web/data/leaderboard.json) named/.sol wallets
 *  4. CoinGecko Solana trending/top DEX pools -> active traders -> Bonfida SNS reverse lookup
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./load-env.mjs";

loadLocalEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const OUTPUT_FILE = process.env.VOUCHA_KOL_REGISTRY_FILE?.trim()
  ? path.resolve(process.env.VOUCHA_KOL_REGISTRY_FILE.trim())
  : path.join(WEB_ROOT, "data", "kol-registry.json");
const LEADERBOARD_FILE = path.join(WEB_ROOT, "data", "leaderboard.json");

const TARGET_COUNT = Math.max(25, Math.min(1000, Number(process.env.KOL_TARGET ?? "500") || 500));
const CG_KEY = process.env.COINGECKO_API_KEY?.trim() ?? "";
const CG_BASE = (
  process.env.COINGECKO_API_BASE_URL ??
  (CG_KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3")
).replace(/\/+$/, "");
const SNS_PROXY = (
  process.env.SNS_PROXY_BASE_URL ?? "https://sns-sdk-proxy.bonfida.workers.dev"
).replace(/\/+$/, "");

const SOLANA_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const CURATED_SEED = [
  { walletAddress: "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk", handle: "Naruza", source: "curated" },
  { walletAddress: "DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k", handle: "Toxic weast", source: "curated" },
  { walletAddress: "suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK", handle: "Cupsey", source: "curated" },
  { walletAddress: "HmBmSYwYEgEZuBUYuDs9xofyqBAkw4ywugB1d7R7sTGh", handle: "Orangie", source: "curated" },
  { walletAddress: "XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7", handle: "Cented", source: "curated" },
  { walletAddress: "CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o", handle: "Cented FN", source: "curated" },
  { walletAddress: "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H", handle: "Oracle Dev", source: "curated" },
  { walletAddress: "ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk", handle: "+1M Whale", source: "curated" },
  { walletAddress: "DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt", handle: "The Doc", source: "curated" },
  { walletAddress: "8oQoMhfBQnRZjg7TDboxTvBCc85qV5yS5aC5g7qcvRgs", handle: "big bags bobby", source: "curated" },
];

function cgHeaders() {
  const h = { Accept: "application/json" };
  if (CG_KEY) h["x-cg-pro-api-key"] = CG_KEY;
  return h;
}

async function fetchJson(url, headers = {}, timeoutMs = 15_000) {
  const resp = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
  return resp.json();
}

function upsertEntry(registry, entry) {
  if (!entry?.walletAddress || !SOLANA_PUBKEY_RE.test(entry.walletAddress)) return false;
  const cleanHandle = String(entry.handle ?? "").trim();
  if (!cleanHandle || cleanHandle.includes("...") || cleanHandle.includes("…")) return false;

  const existing = registry.get(entry.walletAddress);
  if (!existing) {
    registry.set(entry.walletAddress, {
      walletAddress: entry.walletAddress,
      handle: cleanHandle,
      ...(entry.snsDomain ? { snsDomain: entry.snsDomain.toLowerCase() } : {}),
      ...(entry.twitter ? { twitter: entry.twitter.replace(/^@/, "") } : {}),
      ...(entry.aliases?.length ? { aliases: Array.from(new Set(entry.aliases)) } : {}),
      source: entry.source ?? "synced",
    });
    return true;
  }

  // Merge extra metadata without clobbering curated handle
  if (!existing.snsDomain && entry.snsDomain) {
    existing.snsDomain = entry.snsDomain.toLowerCase();
  }
  if (!existing.twitter && entry.twitter) {
    existing.twitter = entry.twitter.replace(/^@/, "");
  }
  if (cleanHandle.toLowerCase() !== existing.handle.toLowerCase()) {
    const aliasSet = new Set(existing.aliases ?? []);
    aliasSet.add(cleanHandle);
    existing.aliases = Array.from(aliasSet);
  }
  return false;
}

async function loadExistingRegistry(registry) {
  let count = 0;
  try {
    const raw = await fs.readFile(OUTPUT_FILE, "utf8");
    const parsed = JSON.parse(raw);
    for (const item of parsed?.entries ?? []) {
      if (upsertEntry(registry, item)) count += 1;
    }
  } catch {
    // First run
  }
  return count;
}

async function importFromKolscan(registry) {
  let added = 0;
  const urls = [
    "https://kolscan.io/leaderboard",
    "https://kolscan.io/leaderboard?timeframe=7d",
    "https://kolscan.io/leaderboard?timeframe=30d",
  ];

  for (const url of urls) {
    try {
      const resp = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (!resp.ok) continue;
      const html = await resp.text();
      if (!html || html.includes("Just a moment...")) continue;

      // Extract JSON objects containing wallet_address / address + name / username from RSC or __NEXT_DATA__
      const unescaped = html.replace(/\\"/g, '"');
      const pairRe =
        /"(?:wallet_address|walletAddress|address)"\s*:\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"[^}]{0,300}?"(?:name|username|handle|label)"\s*:\s*"([^"\\]{2,36})"/g;
      let m;
      while ((m = pairRe.exec(unescaped)) !== null) {
        const [, addr, name] = m;
        if (upsertEntry(registry, { walletAddress: addr, handle: name, source: "kolscan" })) {
          added += 1;
        }
      }
      const reverseRe =
        /"(?:name|username|handle|label)"\s*:\s*"([^"\\]{2,36})"[^}]{0,300}?"(?:wallet_address|walletAddress|address)"\s*:\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"/g;
      while ((m = reverseRe.exec(unescaped)) !== null) {
        const [, name, addr] = m;
        if (upsertEntry(registry, { walletAddress: addr, handle: name, source: "kolscan" })) {
          added += 1;
        }
      }
    } catch {
      // Kolscan unavailable or rate-limited; proceed to CoinGecko + SNS
    }
  }
  return added;
}

async function importFromLeaderboard(registry) {
  let added = 0;
  try {
    const raw = await fs.readFile(LEADERBOARD_FILE, "utf8");
    const parsed = JSON.parse(raw);
    for (const row of parsed?.entries ?? []) {
      const addr = row?.walletAddress;
      const name = row?.displayName ?? row?.kolHandle ?? row?.snsDomain;
      if (!addr || !name) continue;
      const snsDomain =
        row?.snsDomain ?? (String(name).toLowerCase().endsWith(".sol") ? String(name) : undefined);
      const handle = snsDomain ? snsDomain.replace(/\.sol$/i, "") : String(name);
      if (upsertEntry(registry, { walletAddress: addr, handle, snsDomain, source: "leaderboard" })) {
        added += 1;
      }
    }
  } catch {
    // No leaderboard file yet
  }
  return added;
}

async function reverseLookupSns(walletAddress) {
  try {
    const resp = await fetch(
      `${SNS_PROXY}/favorite-domain/${encodeURIComponent(walletAddress)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) },
    );
    if (!resp.ok) return null;
    const body = await resp.json();
    const rev =
      typeof body?.result === "string"
        ? body.result
        : body?.result && typeof body.result === "object"
          ? body.result.reverse
          : null;
    if (!rev || typeof rev !== "string" || !rev.trim()) return null;
    const clean = rev.trim().toLowerCase();
    return clean.endsWith(".sol") ? clean : `${clean}.sol`;
  } catch {
    return null;
  }
}

async function discoverNamedSolanaTraders(registry, targetCount) {
  if (registry.size >= targetCount) return 0;

  const poolAddresses = new Set();
  const poolUrls = [
    `${CG_BASE}/onchain/networks/solana/trending_pools?page=1`,
    `${CG_BASE}/onchain/networks/solana/trending_pools?page=2`,
    `${CG_BASE}/onchain/networks/solana/trending_pools?page=3`,
    `${CG_BASE}/onchain/networks/solana/pools?page=1`,
    `${CG_BASE}/onchain/networks/solana/pools?page=2`,
    `${CG_BASE}/onchain/networks/solana/pools?page=3`,
    `${CG_BASE}/onchain/networks/solana/pools?page=4`,
    `${CG_BASE}/onchain/networks/solana/pools?page=5`,
  ];

  for (const url of poolUrls) {
    try {
      const json = await fetchJson(url, cgHeaders());
      for (const item of json?.data ?? []) {
        const addr = item?.attributes?.address;
        if (addr && typeof addr === "string") poolAddresses.add(addr);
      }
    } catch (err) {
      console.warn(`[kols:sync] pool fetch skipped (${url}): ${err.message}`);
    }
  }

  console.log(
    `[kols:sync] Discovered ${poolAddresses.size} active Solana DEX pools. Collecting unique active traders...`,
  );

  const candidateWallets = new Set();
  for (const pool of poolAddresses) {
    if (candidateWallets.size >= Math.max(1500, targetCount * 6)) break;
    try {
      const trades = await fetchJson(
        `${CG_BASE}/onchain/networks/solana/pools/${encodeURIComponent(pool)}/trades?trade_volume_in_usd_greater_than=250`,
        cgHeaders(),
      );
      for (const t of trades?.data ?? []) {
        const trader = t?.attributes?.tx_from_address;
        if (typeof trader === "string" && SOLANA_PUBKEY_RE.test(trader) && !registry.has(trader)) {
          candidateWallets.add(trader);
        }
      }
    } catch {
      // Skip empty or rate-limited pool
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  const candidates = Array.from(candidateWallets);
  console.log(
    `[kols:sync] Resolving Bonfida .sol SNS identities across ${candidates.length} active mainnet traders (target: ${targetCount})...`,
  );

  let added = 0;
  const BATCH_SIZE = 10;
  for (let i = 0; i < candidates.length && registry.size < targetCount; i += BATCH_SIZE) {
    const batch = candidates.slice(i, i + BATCH_SIZE);
    const resolved = await Promise.all(
      batch.map(async (addr) => ({ addr, sns: await reverseLookupSns(addr) })),
    );
    for (const { addr, sns } of resolved) {
      if (!sns || registry.size >= targetCount) continue;
      const bare = sns.replace(/\.sol$/i, "");
      if (
        upsertEntry(registry, {
          walletAddress: addr,
          handle: bare,
          snsDomain: sns,
          aliases: [sns],
          source: "coingecko-sns",
        })
      ) {
        added += 1;
      }
    }
    if (i % 100 === 0 && i > 0) {
      console.log(
        `[kols:sync] Scanned ${i}/${candidates.length} traders -> ${registry.size}/${targetCount} named KOL/SNS wallets`,
      );
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  return added;
}

async function main() {
  const registry = new Map();

  for (const seed of CURATED_SEED) {
    upsertEntry(registry, seed);
  }
  const existingCount = await loadExistingRegistry(registry);
  const kolscanAdded = await importFromKolscan(registry);
  const boardAdded = await importFromLeaderboard(registry);
  const snsAdded = await discoverNamedSolanaTraders(registry, TARGET_COUNT);

  const entries = Array.from(registry.values()).sort((a, b) =>
    a.handle.localeCompare(b.handle, "en", { sensitivity: "base" }),
  );

  const bySource = {};
  for (const e of entries) {
    bySource[e.source ?? "unknown"] = (bySource[e.source ?? "unknown"] ?? 0) + 1;
  }

  const payload = JSON.stringify(
    {
      updatedAtIso: new Date().toISOString(),
      count: entries.length,
      sources: bySource,
      entries,
    },
    null,
    2,
  );

  await fs.mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  const tmp = `${OUTPUT_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, payload, "utf8");
  await fs.rename(tmp, OUTPUT_FILE);

  console.log(
    `[kols:sync] Saved ${entries.length} real Solana KOL/SNS wallets to ${OUTPUT_FILE} (existing=${existingCount}, kolscan=+${kolscanAdded}, leaderboard=+${boardAdded}, coingecko-sns=+${snsAdded})`,
  );
}

main().catch((err) => {
  console.error("[kols:sync] fatal:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
