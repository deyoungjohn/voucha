import { CacheAdapter, MemoryTtlCache } from "./cache.js";
import type { FetchLike } from "./coingecko-client.js";

export type IdentityAttributionSource =
  | "SNS .sol verified"
  | "Publicly attributed"
  | "Address only";

export interface SolanaIdentity {
  walletAddress: string;
  displayName: string;
  snsDomain: string | null;
  kolHandle: string | null;
  attributionSource: IdentityAttributionSource;
}

export interface KolRegistryEntry {
  handle: string;
  snsDomain?: string;
}

/**
 * Open registry of real publicly attributed Solana KOL wallets + showcase test entries.
 * Clearly labeled as "Publicly attributed" unless independently verified via Bonfida SNS.
 */
export const KNOWN_KOL_WALLETS: Readonly<Record<string, KolRegistryEntry>> = {
  "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY": { handle: "toly", snsDomain: "toly.sol" },
  ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk: { handle: "Naruza" },
  DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k: { handle: "Toxic weast" },
  suqh5sHtr8HyJ7q8scBimULPkPpA557prMG47xCHQfK: { handle: "Cupsey" },
  HmBmSYwYEgEZuBUYuDs9xofyqBAkw4ywugB1d7R7sTGh: { handle: "Orangie" },
  XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7: { handle: "Cented" },
  CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o: { handle: "Cented FN" },
  thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H: { handle: "Oracle Dev" },
  ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk: { handle: "+1M Whale" },
  DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt: { handle: "The Doc" },
  "8oQoMhfBQnRZjg7TDboxTvBCc85qV5yS5aC5g7qcvRgs": { handle: "big bags bobby" },
  DEhkPX1111111111111111111111111111111116QKJ: {
    handle: "@kolwhale_demo",
    snsDomain: "kolwhale.sol",
  },
  Sn1pEr2222222222222222222222222222222229Mev: {
    handle: "@flashmev_demo",
    snsDomain: "flashmev.sol",
  },
  "0rgTrd3333333333333333333333333333333337Vch": {
    handle: "@solorganic_demo",
    snsDomain: "solorganic.sol",
  },
};

const DEFAULT_SNS_CACHE = new MemoryTtlCache({ defaultTtlSec: 86_400 }); // 24-hour cache
const SOLANA_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOL_DOMAIN_RE = /^[a-z0-9][a-z0-9-_]{0,62}\.sol$/i;

function shortenAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

/**
 * Forward-resolves a `.sol` SNS domain (e.g. `toly.sol`) to its Solana mainnet public key
 * via Bonfida's SNS SDK proxy, cached for 24 hours.
 */
export async function resolveSolDomainToAddress(
  domainInput: string,
  options: {
    fetchFn?: FetchLike;
    cache?: CacheAdapter;
    snsProxyBaseUrl?: string;
  } = {},
): Promise<string | null> {
  const cleaned = domainInput.trim().toLowerCase().replace(/^@/, "");
  if (!SOL_DOMAIN_RE.test(cleaned)) {
    return null;
  }

  // Check local registry first for offline/test determinism
  for (const [addr, entry] of Object.entries(KNOWN_KOL_WALLETS)) {
    if (entry.snsDomain?.toLowerCase() === cleaned) {
      return addr;
    }
  }

  const cache = options.cache ?? DEFAULT_SNS_CACHE;
  const cacheKey = `sns-forward:${cleaned}`;
  const cached = await cache.get<string>(cacheKey);
  if (cached) return cached;

  const bareDomain = cleaned.replace(/\.sol$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const baseUrls = options.snsProxyBaseUrl
    ? [options.snsProxyBaseUrl.replace(/\/+$/, "")]
    : [
        "https://sdk-proxy.sns.id",
        "https://sns-sdk-proxy.bonfida.workers.dev",
      ];

  for (const baseUrl of baseUrls) {
    try {
      const resp = await fetchFn(
        `${baseUrl}/resolve/${encodeURIComponent(bareDomain)}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(4_000),
        },
      );
      if (!resp.ok) continue;
      const body = (await resp.json()) as { s?: string; result?: string | null };
      const pubkey = typeof body.result === "string" ? body.result.trim() : "";
      if (body.s === "ok" && SOLANA_PUBKEY_RE.test(pubkey)) {
        await cache.set(cacheKey, pubkey, 86_400);
        return pubkey;
      }
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Resolves either a raw Solana base58 wallet address, a `.sol` SNS domain, or a known KOL handle
 * into a canonical base58 Solana wallet address.
 */
export async function resolveWalletOrDomain(
  input: string,
  options: {
    fetchFn?: FetchLike;
    cache?: CacheAdapter;
    snsProxyBaseUrl?: string;
  } = {},
): Promise<string | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (SOLANA_PUBKEY_RE.test(trimmed)) return trimmed;
  if (SOL_DOMAIN_RE.test(trimmed)) {
    return resolveSolDomainToAddress(trimmed, options);
  }
  const lower = trimmed.toLowerCase();
  for (const [addr, entry] of Object.entries(KNOWN_KOL_WALLETS)) {
    if (entry.handle.toLowerCase() === lower) {
      return addr;
    }
  }
  return null;
}

/**
 * Reverse-resolves a Solana wallet's favorite `.sol` domain via Bonfida SNS proxy
 * (cached 24 hours) and pairs it with optional public KOL attribution.
 */
export async function resolveSolanaIdentity(
  walletAddress: string,
  options: {
    fetchFn?: FetchLike;
    cache?: CacheAdapter;
    skipRemoteLookup?: boolean;
    snsProxyBaseUrl?: string;
  } = {},
): Promise<SolanaIdentity> {
  const cache = options.cache ?? DEFAULT_SNS_CACHE;
  const cacheKey = `sns:${walletAddress}`;

  const cached = await cache.get<SolanaIdentity>(cacheKey);
  if (cached) {
    return cached;
  }

  const kolEntry = KNOWN_KOL_WALLETS[walletAddress];
  let snsDomain: string | null = null;
  let verifiedViaSns = false;

  if (!options.skipRemoteLookup && !kolEntry) {
    const fetchFn = options.fetchFn ?? fetch;
    const baseUrl = (
      options.snsProxyBaseUrl ?? "https://sns-sdk-proxy.bonfida.workers.dev"
    ).replace(/\/+$/, "");

    try {
      const resp = await fetchFn(
        `${baseUrl}/favorite-domain/${encodeURIComponent(walletAddress)}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
        },
      );
      if (resp.ok) {
        const body = (await resp.json()) as {
          s?: string;
          result?: { reverse?: string } | string | null;
        };
        const reverse =
          typeof body.result === "string"
            ? body.result
            : body.result && typeof body.result === "object"
              ? body.result.reverse
              : null;
        if (reverse && reverse.trim().length > 0) {
          const clean = reverse.trim().toLowerCase();
          snsDomain = clean.endsWith(".sol") ? clean : `${clean}.sol`;
          verifiedViaSns = true;
        }
      }
    } catch {
      // Fail gracefully to KOL registry or shortened base58
    }
  }

  let identity: SolanaIdentity;
  if (verifiedViaSns && snsDomain) {
    identity = {
      walletAddress,
      displayName: snsDomain,
      snsDomain,
      kolHandle: kolEntry?.handle ?? null,
      attributionSource: "SNS .sol verified",
    };
  } else if (kolEntry) {
    identity = {
      walletAddress,
      displayName: kolEntry.snsDomain ?? kolEntry.handle,
      snsDomain: kolEntry.snsDomain ?? null,
      kolHandle: kolEntry.handle,
      attributionSource: "Publicly attributed",
    };
  } else {
    identity = {
      walletAddress,
      displayName: shortenAddress(walletAddress),
      snsDomain: null,
      kolHandle: null,
      attributionSource: "Address only",
    };
  }

  await cache.set(cacheKey, identity, 86_400);
  return identity;
}
