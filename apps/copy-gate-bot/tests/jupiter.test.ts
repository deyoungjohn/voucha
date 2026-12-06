import { describe, expect, it, vi } from "vitest";
import { fetchBoundedJupiterQuote } from "../src/jupiter.js";

describe("Bounded Jupiter Quote Client (Upgrade 5)", () => {
  it("caps mirror trade size at 0.05 SOL and enforces 150 bps max slippage", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          inputMint: "So11111111111111111111111111111111111111112",
          outputMint: "MintTarget111",
          inAmount: "50000000",
          outAmount: "123456789",
          priceImpactPct: "0.004",
          slippageBps: 150,
          routePlan: [{}, {}],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const quote = await fetchBoundedJupiterQuote({
      outputMint: "MintTarget111",
      requestedSol: 2.5, // exceeds 0.05 SOL safety cap
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(quote.boundedSolAmount).toBe(0.05);
    expect(quote.inAmountLamports).toBe("50000000");
    expect(quote.slippageBps).toBe(150);
    expect(quote.routeCount).toBe(2);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain("amount=50000000");
    expect(calledUrl).toContain("slippageBps=150");
  });
});
