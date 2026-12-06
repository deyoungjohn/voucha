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
 * Lightweight open registry of showcase & publicly attributed Solana trader wallets.
 * Clearly labeled as "Publicly attributed" unless independently verified via Bonfida SNS.
 */
export const KNOWN_KOL_WALLETS: Readonly<Record<string, KolRegistryEntry>> = {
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

function shortenAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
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
