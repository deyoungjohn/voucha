import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  createSolanaOnchainX402Verifier,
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
  const rawWallet = context.params.wallet?.trim() ?? "";
  const wallet = (await resolveWalletFromTextOrRegistry(rawWallet)) ?? rawWallet;
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json({ error: "Invalid Solana wallet address." }, { status: 400 });
  }

  const x402Param = request.nextUrl.searchParams.get("x402");
  const isMainnetMode =
    x402Param === "mainnet" || process.env.X402_NETWORK === "solana-mainnet";
  const x402Enabled =
    process.env.X402_ENABLED === "true" ||
    x402Param === "1" ||
    x402Param === "mainnet";
  const payToAddress =
    (process.env.X402_PAY_TO_ADDRESS ?? "").trim() ||
    "VouchaTreasury111111111111111111111111111111";

  if (
    x402Enabled &&
    isMainnetMode &&
    (payToAddress.length < 32 || payToAddress.startsWith("VouchaTreasury111"))
  ) {
    return NextResponse.json(
      {
        error:
          "Mainnet x402 requires a real Solana treasury address in X402_PAY_TO_ADDRESS (.env).",
      },
      { status: 503 },
    );
  }

  const network: SolanaX402Network = isMainnetMode ? "solana-mainnet" : "solana-devnet";
  const onchainVerifier =
    x402Enabled && isMainnetMode
      ? createSolanaOnchainX402Verifier(
          process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com",
        )
      : undefined;

  const paymentCheck = await verifyX402Payment({
    paymentHeader: request.headers.get("x-payment"),
    config: {
      enabled: x402Enabled,
      payToAddress,
      priceUsdc: Number(process.env.X402_PRICE_USDC ?? "0.01") || 0.01,
      network,
    },
    resourceUrl: (() => {
      const fh = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
      const fp = request.headers.get("x-forwarded-proto") ?? "https";
      const base =
        process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ??
        (fh && !fh.startsWith("localhost") && !fh.startsWith("127.0.0.1")
          ? `${fp}://${fh}`
          : request.nextUrl.origin);
      return `${base}${request.nextUrl.pathname}${request.nextUrl.search}`;
    })(),
    consumedSignatures: consumedGateSignatures,
    onchainVerifier,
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
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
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
