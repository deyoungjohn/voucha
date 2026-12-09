import fs from "node:fs/promises";
import path from "node:path";
import type { VouchaVerdictTier } from "@voucha/core";

export interface WatchedWalletEntry {
  chatId: number;
  walletAddress: string;
  displayName: string;
  lastVerdict: VouchaVerdictTier;
  lastOrpr: number;
  lastCheckedIso: string;
  addedAtIso: string;
}

let loaded = false;
const entriesMap = new Map<string, WatchedWalletEntry>();
let writeQueue: Promise<void> = Promise.resolve();

function entryKey(chatId: number, walletAddress: string): string {
  return `${chatId}:${walletAddress}`;
}

function getWatchlistPath(): string {
  if (process.env.VOUCHA_WATCHLIST_FILE?.trim()) {
    return path.resolve(process.env.VOUCHA_WATCHLIST_FILE.trim());
  }
  return path.resolve(process.cwd(), "data", "watchlist.json");
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await fs.readFile(getWatchlistPath(), "utf8");
    const parsed = JSON.parse(raw) as { entries?: WatchedWalletEntry[] };
    if (Array.isArray(parsed.entries)) {
      for (const e of parsed.entries) {
        if (typeof e?.chatId === "number" && e?.walletAddress) {
          entriesMap.set(entryKey(e.chatId, e.walletAddress), e);
        }
      }
    }
  } catch {
    // First boot before data/watchlist.json exists
  }
}

async function persist(): Promise<void> {
  const storePath = getWatchlistPath();
  const payload = JSON.stringify(
    { updatedAtIso: new Date().toISOString(), entries: Array.from(entriesMap.values()) },
    null,
    2,
  );
  writeQueue = writeQueue
    .then(async () => {
      await fs.mkdir(path.dirname(storePath), { recursive: true });
      const tmp = `${storePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, payload, "utf8");
      await fs.rename(tmp, storePath);
    })
    .catch(() => undefined);
  await writeQueue;
}

export async function addWatchedWallet(entry: Omit<WatchedWalletEntry, "addedAtIso">): Promise<WatchedWalletEntry> {
  await ensureLoaded();
  const key = entryKey(entry.chatId, entry.walletAddress);
  const existing = entriesMap.get(key);
  const record: WatchedWalletEntry = {
    ...entry,
    addedAtIso: existing?.addedAtIso ?? new Date().toISOString(),
  };
  entriesMap.set(key, record);
  await persist();
  return record;
}

export async function removeWatchedWallet(chatId: number, walletAddress: string): Promise<boolean> {
  await ensureLoaded();
  const deleted = entriesMap.delete(entryKey(chatId, walletAddress));
  if (deleted) await persist();
  return deleted;
}

export async function listWatchedWalletsForChat(chatId: number): Promise<WatchedWalletEntry[]> {
  await ensureLoaded();
  return Array.from(entriesMap.values())
    .filter((e) => e.chatId === chatId)
    .sort((a, b) => b.addedAtIso.localeCompare(a.addedAtIso));
}

export async function listAllWatchedWallets(): Promise<WatchedWalletEntry[]> {
  await ensureLoaded();
  return Array.from(entriesMap.values());
}

export async function updateWatchedWalletSnapshot(params: {
  chatId: number;
  walletAddress: string;
  verdict: VouchaVerdictTier;
  orpr: number;
}): Promise<void> {
  await ensureLoaded();
  const key = entryKey(params.chatId, params.walletAddress);
  const existing = entriesMap.get(key);
  if (!existing) return;
  entriesMap.set(key, {
    ...existing,
    lastVerdict: params.verdict,
    lastOrpr: params.orpr,
    lastCheckedIso: new Date().toISOString(),
  });
  await persist();
}

const VERDICT_SEVERITY: Record<VouchaVerdictTier, number> = {
  VERIFIED_COPYABLE: 0,
  INSUFFICIENT_ACTIVITY: 1,
  ORGANIC_BUT_UNCOPYABLE: 2,
  MIXED_PROVENANCE: 3,
  STAGED_PNL_REFUSE: 4,
};

export function hasVerdictDegraded(params: {
  prevVerdict: VouchaVerdictTier;
  nextVerdict: VouchaVerdictTier;
  prevOrpr: number;
  nextOrpr: number;
}): boolean {
  if (VERDICT_SEVERITY[params.nextVerdict] > VERDICT_SEVERITY[params.prevVerdict]) {
    return true;
  }
  if (params.prevOrpr - params.nextOrpr >= 0.15) {
    return true;
  }
  return false;
}
