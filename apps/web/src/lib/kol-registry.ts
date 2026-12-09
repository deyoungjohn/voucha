import fs from "node:fs/promises";
import path from "node:path";
import {
  KNOWN_KOL_WALLETS,
  resolveSolDomainToAddress,
  resolveSolanaIdentity,
  type SolanaIdentity,
} from "@voucha/core";

export interface KolRegistryRecord {
  walletAddress: string;
  handle: string;
  snsDomain?: string;
  twitter?: string;
  aliases?: string[];
  source?: string;
}

interface RegistryCacheState {
  loadedMtimeMs: number;
  updatedAtIso: string | null;
  byAddress: Map<string, KolRegistryRecord>;
  byLowerTerm: Map<string, KolRegistryRecord>;
  sortedTermsDesc: Array<{ term: string; record: KolRegistryRecord }>;
}

const SOLANA_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOL_DOMAIN_RE = /^[a-z0-9][a-z0-9-_]{0,62}\.sol$/i;

let cacheState: RegistryCacheState | null = null;
let lastStatCheckMs = 0;

function getRegistryPath(): string {
  if (process.env.VOUCHA_KOL_REGISTRY_FILE?.trim()) {
    return path.resolve(process.env.VOUCHA_KOL_REGISTRY_FILE.trim());
  }
  return path.resolve(process.cwd(), "data", "kol-registry.json");
}

function buildState(records: KolRegistryRecord[], mtimeMs: number, updatedAtIso: string | null): RegistryCacheState {
  const byAddress = new Map<string, KolRegistryRecord>();
  const byLowerTerm = new Map<string, KolRegistryRecord>();

  const register = (rec: KolRegistryRecord) => {
    if (!rec.walletAddress || !SOLANA_PUBKEY_RE.test(rec.walletAddress)) return;
    const existing = byAddress.get(rec.walletAddress);
    const merged: KolRegistryRecord = existing
      ? {
          ...existing,
          snsDomain: existing.snsDomain ?? rec.snsDomain,
          twitter: existing.twitter ?? rec.twitter,
          aliases: Array.from(
            new Set([
              ...(existing.aliases ?? []),
              ...(rec.aliases ?? []),
              ...(rec.handle !== existing.handle ? [rec.handle] : []),
            ]),
          ),
        }
      : { ...rec };

    byAddress.set(rec.walletAddress, merged);

    const terms = [
      merged.handle,
      merged.handle.replace(/^@/, ""),
      merged.snsDomain,
      merged.snsDomain?.replace(/\.sol$/i, ""),
      merged.twitter,
      ...(merged.aliases ?? []),
    ];
    for (const raw of terms) {
      const t = raw?.trim().toLowerCase();
      if (!t || t.length < 2) continue;
      if (!byLowerTerm.has(t)) {
        byLowerTerm.set(t, merged);
      }
    }
  };

  // Seed curated KNOWN_KOL_WALLETS first
  for (const [walletAddress, entry] of Object.entries(KNOWN_KOL_WALLETS)) {
    register({
      walletAddress,
      handle: entry.handle,
      snsDomain: entry.snsDomain,
      source: "curated",
    });
  }

  for (const rec of records) {
    register(rec);
  }

  const sortedTermsDesc = Array.from(byLowerTerm.entries())
    .map(([term, record]) => ({ term, record }))
    .sort((a, b) => b.term.length - a.term.length);

  return {
    loadedMtimeMs: mtimeMs,
    updatedAtIso,
    byAddress,
    byLowerTerm,
    sortedTermsDesc,
  };
}

async function getRegistryState(): Promise<RegistryCacheState> {
  const now = Date.now();
  // Re-stat at most once every 10 seconds to hot-reload after `voucha.sh --sync-kols`
  if (cacheState && now - lastStatCheckMs < 10_000) {
    return cacheState;
  }
  lastStatCheckMs = now;

  const filePath = getRegistryPath();
  try {
    const stat = await fs.stat(filePath);
    if (cacheState && cacheState.loadedMtimeMs === stat.mtimeMs) {
      return cacheState;
    }
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as {
      updatedAtIso?: string;
      entries?: KolRegistryRecord[];
    };
    cacheState = buildState(
      Array.isArray(parsed.entries) ? parsed.entries : [],
      stat.mtimeMs,
      parsed.updatedAtIso ?? null,
    );
    return cacheState;
  } catch {
    if (!cacheState) {
      cacheState = buildState([], 0, null);
    }
    return cacheState;
  }
}

export async function lookupKolByAddress(walletAddress: string): Promise<KolRegistryRecord | null> {
  const state = await getRegistryState();
  return state.byAddress.get(walletAddress) ?? null;
}

export async function lookupAllKolsInQuery(
  query: string,
  limit = 2,
): Promise<KolRegistryRecord[]> {
  const cleaned = query.trim().toLowerCase().replace(/^@/, "");
  if (!cleaned || cleaned.length < 2) return [];
  const state = await getRegistryState();

  const exact = state.byLowerTerm.get(cleaned);
  if (exact) return [exact];

  const found: Array<{ index: number; record: KolRegistryRecord }> = [];
  const seenAddrs = new Set<string>();

  // Word-boundary scan across natural language prompt (longest handle first)
  for (const { term, record } of state.sortedTermsDesc) {
    if (term.length < 3 || seenAddrs.has(record.walletAddress)) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[\\s@'"(\\[,/])(${escaped})(?:$|[\\s'".,!?)\\]/])`, "i");
    const match = re.exec(cleaned);
    if (match) {
      seenAddrs.add(record.walletAddress);
      found.push({ index: match.index, record });
      if (found.length >= limit) break;
    }
  }

  return found.sort((a, b) => a.index - b.index).map((item) => item.record);
}

export async function lookupKolByQuery(query: string): Promise<KolRegistryRecord | null> {
  const matches = await lookupAllKolsInQuery(query, 1);
  return matches[0] ?? null;
}

export async function resolveWalletFromTextOrRegistry(input: string): Promise<string | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (SOLANA_PUBKEY_RE.test(trimmed)) return trimmed;
  if (SOL_DOMAIN_RE.test(trimmed)) {
    const snsResolved = await resolveSolDomainToAddress(trimmed);
    if (snsResolved) return snsResolved;
  }
  const kol = await lookupKolByQuery(trimmed);
  if (kol) return kol.walletAddress;
  return null;
}

export async function resolveSolanaIdentityWithRegistry(
  walletAddress: string,
  options: { skipRemoteLookup?: boolean } = {},
): Promise<SolanaIdentity> {
  const base = await resolveSolanaIdentity(walletAddress, options);
  if (base.attributionSource !== "Address only") {
    return base;
  }
  const synced = await lookupKolByAddress(walletAddress);
  if (!synced) return base;
  return {
    walletAddress,
    displayName: synced.snsDomain ?? synced.handle,
    snsDomain: synced.snsDomain ?? null,
    kolHandle: synced.handle,
    attributionSource: synced.snsDomain ? "SNS .sol verified" : "Publicly attributed",
  };
}

export async function getKolRegistryStats(): Promise<{ total: number; updatedAtIso: string | null }> {
  const state = await getRegistryState();
  return {
    total: state.byAddress.size,
    updatedAtIso: state.updatedAtIso,
  };
}
