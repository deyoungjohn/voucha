import { NextRequest, NextResponse } from "next/server";
import { resolveSolanaIdentity } from "@voucha/core";
import {
  deriveVouchaVerdictPda,
  verifyX402Payment,
  type SolanaX402Network,
} from "@voucha/solana";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { resolveWalletAudit } from "@/lib/showcase";

const consumedGateSignatures = new Set<string>();

export async function GET(
  request: NextRequest,
  context: { params: { wallet: string } },
) {
  const wallet = context.params.wallet?.trim();
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  const paymentCheck = await verifyX402Payment({
    paymentHeader: request.headers.get("x-payment"),
    config: {
      enabled: process.env.X402_ENABLED === "true" || request.nextUrl.searchParams.get("x402") === "1",
      payToAddress:
        process.env.X402_PAY_TO_ADDRESS ?? "VouchaTreasury111111111111111111111111111111",
      priceUsdc: Number(process.env.X402_PRICE_USDC ?? "0.01") || 0.01,
      network: (process.env.X402_NETWORK ?? "solana-devnet") as SolanaX402Network,
    },
    resourceUrl: request.url,
    consumedSignatures: consumedGateSignatures,
  });

  if (!paymentCheck.allowed) {
    return NextResponse.json(paymentCheck.challengeBody, {
      status: 402,
      headers: paymentCheck.headers,
    });
  }

  const latency = Number(request.nextUrl.searchParams.get("latency") ?? "5") || 5;
  try {
    const { audit, mode } = await resolveWalletAudit(wallet, latency);
    const identity = await resolveSolanaIdentity(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    let verdictPda: string | null = null;
    try {
      const [pda] = deriveVouchaVerdictPda(wallet);
      verdictPda = pda.toBase58();
    } catch {
      verdictPda = null;
    }

    return NextResponse.json(
      {
        wallet_address: audit.wallet_address,
        identity,
        verdict: audit.verdict,
        copy_trade_gate: audit.copy_trade_gate,
        allow: audit.copy_trade_gate === "ALLOW",
        organic_profit_ratio: audit.organic_profit_ratio,
        headline_realized_pnl_usd: audit.headline_realized_pnl_usd,
        organic_realized_pnl_usd: audit.organic_realized_pnl_usd,
        median_copy_window_sec: audit.median_copy_window_sec,
        required_min_copy_window_sec: audit.required_min_copy_window_sec,
        flags: Array.from(new Set(audit.flags.map((f) => f.code))),
        verdict_pda: verdictPda,
        evidence_merkle_root: audit.evidence_merkle_root,
        payment_mode: paymentCheck.mode,
      },
      { status: 200, headers: paymentCheck.headers },
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
