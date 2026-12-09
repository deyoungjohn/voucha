import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import { formatGroundedForensicReport } from "@voucha/mcp";
import {
  createSolanaOnchainX402Verifier,
  deriveVouchaVerdictPda,
  encodeSolanaMemoReceipt,
  verifyX402Payment,
  type SolanaX402Network,
} from "@voucha/solana";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { resolveWalletAudit } from "@/lib/showcase";
import { getCanonicalSiteOrigin } from "@/lib/site-origin";
import { getX402RpcUrl, x402ReplayStore } from "@/lib/x402-replay-store";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ wallet: string }> },
) {
  const { wallet: paramWallet } = await context.params;
  const rawWallet = paramWallet?.trim() ?? "";
  const wallet = (await resolveWalletFromTextOrRegistry(rawWallet)) ?? rawWallet;
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json(
      { error: "Invalid Solana wallet address." },
      { status: 400 },
    );
  }

  const x402Enabled = process.env.X402_ENABLED === "true";
  const x402Network = (process.env.X402_NETWORK ?? "solana-devnet") as SolanaX402Network;
  const payToAddress =
    process.env.X402_PAY_TO_ADDRESS ?? "VouchaTreasury111111111111111111111111111111";
  const priceUsdc = Number(process.env.X402_PRICE_USDC ?? "0.01");

  const onchainVerifier = x402Enabled
    ? createSolanaOnchainX402Verifier(getX402RpcUrl(x402Network))
    : undefined;

  const paymentCheck = await verifyX402Payment({
    paymentHeader: request.headers.get("x-payment"),
    config: {
      enabled: x402Enabled,
      payToAddress,
      priceUsdc: Number.isFinite(priceUsdc) ? priceUsdc : 0.01,
      network: x402Network,
    },
    resourceUrl: `${getCanonicalSiteOrigin()}${request.nextUrl.pathname}${request.nextUrl.search}`,
    replayStore: x402ReplayStore,
    onchainVerifier,
  });

  if (!paymentCheck.allowed) {
    return NextResponse.json(paymentCheck.challengeBody, {
      status: 402,
      headers: paymentCheck.headers,
    });
  }

  const latencyParam = Number(request.nextUrl.searchParams.get("latency") ?? "5");
  const userCopyLatencySec =
    Number.isFinite(latencyParam) && latencyParam > 0 && latencyParam <= 300
      ? latencyParam
      : 5;

  try {
    const { audit, mode } = await resolveWalletAudit(wallet, userCopyLatencySec);
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);
    const groundedReport = formatGroundedForensicReport(audit);

    let verdictPda: string | null = null;
    try {
      const [pda] = deriveVouchaVerdictPda(wallet);
      verdictPda = pda.toBase58();
    } catch {
      verdictPda = null;
    }

    return NextResponse.json(
      {
        mode,
        paymentMode: paymentCheck.mode,
        identity,
        verdictPda,
        audit,
        memoReceipt: memoText,
        receiptHash,
        groundedReport,
      },
      {
        status: 200,
        headers: paymentCheck.headers,
      },
    );
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 },
    );
  }
}
