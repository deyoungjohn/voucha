import { Connection } from "@solana/web3.js";
import { NextRequest, NextResponse } from "next/server";
import {
  SOLANA_ACTIONS_CORS_HEADERS,
  buildVouchaBlinkGetResponse,
  buildVouchaBlinkPostResponse,
} from "@voucha/solana";
import { resolveWalletAudit } from "@/lib/showcase";

const FALLBACK_BLOCKHASH = "11111111111111111111111111111111";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: SOLANA_ACTIONS_CORS_HEADERS,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: { wallet: string } },
) {
  const wallet = context.params.wallet?.trim();
  if (!wallet) {
    return NextResponse.json(
      { error: "Missing wallet parameter." },
      { status: 400, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }

  try {
    const { audit } = await resolveWalletAudit(wallet);
    const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ??
      (forwardedHost && !forwardedHost.startsWith("localhost") && !forwardedHost.startsWith("127.0.0.1")
        ? `${forwardedProto}://${forwardedHost}`
        : request.nextUrl.origin);
    const payload = buildVouchaBlinkGetResponse({
      audit,
      baseUrl: origin,
    });
    return NextResponse.json(payload, {
      status: 200,
      headers: SOLANA_ACTIONS_CORS_HEADERS,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: { wallet: string } },
) {
  const wallet = context.params.wallet?.trim();
  if (!wallet) {
    return NextResponse.json(
      { error: "Missing wallet parameter." },
      { status: 400, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }

  let account: string | undefined;
  try {
    const body = (await request.json()) as { account?: string };
    account = body.account?.trim();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body; expected { account: '<solana_pubkey>' }." },
      { status: 400, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }

  if (!account) {
    return NextResponse.json(
      { error: "Missing `account` public key in POST body." },
      { status: 400, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }

  try {
    const { audit } = await resolveWalletAudit(wallet);
    let recentBlockhash = FALLBACK_BLOCKHASH;
    try {
      const rpcUrl =
        process.env.SOLANA_ATTESTATION_RPC_URL ?? "https://api.devnet.solana.com";
      const connection = new Connection(rpcUrl, "confirmed");
      const latest = await connection.getLatestBlockhash("confirmed");
      recentBlockhash = latest.blockhash;
    } catch {
      // Keep fallback blockhash if RPC is unreachable in offline environments
    }

    const postResp = buildVouchaBlinkPostResponse({
      audit,
      account,
      recentBlockhash,
    });
    return NextResponse.json(postResp, {
      status: 200,
      headers: SOLANA_ACTIONS_CORS_HEADERS,
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 400, headers: SOLANA_ACTIONS_CORS_HEADERS },
    );
  }
}
