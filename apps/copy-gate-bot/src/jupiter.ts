export const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface BoundedSwapPolicy {
  maxSolPerTrade: number; // default: 0.05 SOL cap per Upgrade 5
  maxSlippageBps: number; // default: 150 bps (1.5%)
}

export interface JupiterQuoteSummary {
  inputMint: string;
  outputMint: string;
  inAmountLamports: string;
  outAmountAtomic: string;
  priceImpactPct: string;
  slippageBps: number;
  routeCount: number;
  boundedSolAmount: number;
}

/**
 * Fetches a bounded Jupiter v6 swap quote (enforcing max SOL cap and max slippage bps)
 * for a Voucha VERIFIED_COPYABLE mirror trade per Upgrade 5.
 */
export async function fetchBoundedJupiterQuote(params: {
  outputMint: string;
  requestedSol: number;
  policy?: Partial<BoundedSwapPolicy>;
  quoteApiBaseUrl?: string;
  fetchFn?: typeof fetch;
}): Promise<JupiterQuoteSummary> {
  const maxSol = params.policy?.maxSolPerTrade ?? 0.05;
  const maxSlippageBps = params.policy?.maxSlippageBps ?? 150;
  const boundedSol = Math.min(Math.max(0.001, params.requestedSol), maxSol);
  const lamports = Math.round(boundedSol * 1e9);

  const baseUrl = (params.quoteApiBaseUrl ?? "https://lite-api.jup.ag/swap/v1/quote").replace(
    /\/+$/,
    "",
  );
  const url = `${baseUrl}?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(params.outputMint)}&amount=${lamports}&slippageBps=${maxSlippageBps}`;
  const fetchFn = params.fetchFn ?? fetch;

  const resp = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!resp.ok) {
    throw new Error(`Jupiter quote request failed (${resp.status}) for mint ${params.outputMint}`);
  }
  const data = (await resp.json()) as {
    inputMint: string;
    outputMint: string;
    inAmount: string;
    outAmount: string;
    priceImpactPct?: string;
    slippageBps?: number;
    routePlan?: unknown[];
  };

  return {
    inputMint: data.inputMint ?? SOL_MINT,
    outputMint: data.outputMint ?? params.outputMint,
    inAmountLamports: data.inAmount ?? String(lamports),
    outAmountAtomic: data.outAmount ?? "0",
    priceImpactPct: data.priceImpactPct ?? "0",
    slippageBps: data.slippageBps ?? maxSlippageBps,
    routeCount: Array.isArray(data.routePlan) ? data.routePlan.length : 1,
    boundedSolAmount: boundedSol,
  };
}
