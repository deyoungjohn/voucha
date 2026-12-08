import { describe, expect, it, vi } from "vitest";
import { MemoryTtlCache } from "../src/cache.js";
import { resolveSolanaIdentity, resolveSolDomainToAddress, resolveWalletOrDomain } from "../src/identity.js";

describe("Solana .sol SNS & KOL Identity Resolver (Upgrade 4)", () => {
  it("resolves and caches Bonfida SNS .sol domain as SNS .sol verified", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ s: "ok", result: { reverse: "toly" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const cache = new MemoryTtlCache({ defaultTtlSec: 86400 });

    const first = await resolveSolanaIdentity("TolyWallet111111111111111111111111111111111", {
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
    });
    expect(first.displayName).toBe("toly.sol");
    expect(first.snsDomain).toBe("toly.sol");
    expect(first.attributionSource).toBe("SNS .sol verified");

    // Second lookup uses 24h cache
    const second = await resolveSolanaIdentity("TolyWallet111111111111111111111111111111111", {
      fetchFn: fetchMock as unknown as typeof fetch,
      cache,
    });
    expect(second.displayName).toBe("toly.sol");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to Publicly attributed KOL registry and Address only gracefully", async () => {
    const kol = await resolveSolanaIdentity("DEhkPX1111111111111111111111111111111116QKJ", {
      cache: new MemoryTtlCache(),
    });
    expect(kol.displayName).toBe("kolwhale.sol");
    expect(kol.attributionSource).toBe("Publicly attributed");

    const unknown = await resolveSolanaIdentity("RandomWallet1111111111111111111111111111111", {
      skipRemoteLookup: true,
      cache: new MemoryTtlCache(),
    });
    expect(unknown.displayName).toBe("Random...1111");
    expect(unknown.attributionSource).toBe("Address only");
  });

  it("forward-resolves .sol SNS domains and known KOL handles to Solana pubkeys", async () => {
    const mockFetch = async (input: string | URL) => {
      expect(String(input)).toContain("/resolve/toly");
      return {
        ok: true,
        status: 200,
        json: async () => ({ s: "ok", result: "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY" }),
        text: async () => "",
      };
    };
    const resolved = await resolveSolDomainToAddress("toly.sol", {
      fetchFn: mockFetch as never,
    });
    expect(resolved).toBe("86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY");

    const naruza = await resolveWalletOrDomain("Naruza");
    expect(naruza).toBe("ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk");
  });
});
