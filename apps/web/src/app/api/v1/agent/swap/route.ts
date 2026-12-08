import { NextRequest, NextResponse } from "next/server";
import { USDC_MINTS } from "@voucha/solana";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MAINNET = USDC_MINTS["solana-mainnet"];
const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Builds a real unsigned Solana Mainnet Jupiter v6 swap transaction (strictly capped at <= 0.05 SOL)
 * so the user can execute a bounded mirror trade directly from the Voucha Agent console in their wallet.
 */
export async function POST(request: NextRequest) {
  let body: {
    userPublicKey?: string;
    outputMint?: string;
    amountSol?: number;
    slippageBps?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const userPublicKey = body.userPublicKey?.trim() ?? "";
  if (!SOLANA_ADDR_RE.test(userPublicKey)) {
    return NextResponse.json({ error: "Valid Solana wallet public key required." }, { status: 400 });
  }

  const outputMint = body.outputMint?.trim() || USDC_MAINNET;
  const boundedSol = Math.min(0.05, Math.max(0.001, Number(body.amountSol ?? 0.05) || 0.05));
  const slippageBps = Math.min(500, Math.max(10, Math.round(Number(body.slippageBps ?? 150) || 150)));
  const lamports = Math.round(boundedSol * 1e9);

  try {
    const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${lamports}&slippageBps=${slippageBps}`;
    const quoteResp = await fetch(quoteUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!quoteResp.ok) {
      return NextResponse.json(
        { error: `Jupiter quote failed (${quoteResp.status}).` },
        { status: 502 },
      );
    }
    const quoteResponse = await quoteResp.json();

    const swapResp = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        quoteResponse,
        userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: "auto",
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!swapResp.ok) {
      const errText = await swapResp.text();
      return NextResponse.json(
        { error: `Jupiter swap builder failed (${swapResp.status}): ${errText.slice(0, 140)}` },
        { status: 502 },
      );
    }

    const swapData = (await swapResp.json()) as {
      swapTransaction?: string;
      lastValidBlockHeight?: number;
    };
    if (!swapData.swapTransaction) {
      return NextResponse.json({ error: "Jupiter returned no swapTransaction." }, { status: 502 });
    }

    return NextResponse.json(
      {
        swapTransaction: swapData.swapTransaction,
        lastValidBlockHeight: swapData.lastValidBlockHeight ?? null,
        boundedSol,
        slippageBps,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to build Jupiter swap." },
      { status: 500 },
    );
  }
}
