import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  listAgentMandates,
  revokeAgentMandate,
  upsertAgentMandate,
} from "@/lib/agent-wallet";
import { resolveWalletAudit } from "@/lib/showcase";

export const dynamic = "force-dynamic";

export async function GET() {
  const mandates = await listAgentMandates();
  return NextResponse.json({ mandates });
}

export async function POST(request: NextRequest) {
  let body: {
    action?: "arm" | "revoke";
    walletAddress?: string;
    maxPerTradeSol?: number;
    dailyCapSol?: number;
    copyLatencySec?: number;
    autoRevokeOnDegrade?: boolean;
    reason?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawWallet = body.walletAddress?.trim() ?? "";
  const wallet = (await resolveWalletFromTextOrRegistry(rawWallet)) ?? rawWallet;
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json({ error: "Valid Solana wallet address required." }, { status: 400 });
  }

  if (body.action === "revoke") {
    const revoked = await revokeAgentMandate(
      wallet,
      body.reason?.trim() || "Revoked by user from Voucha Agent console.",
    );
    return NextResponse.json({ ok: true, mandate: revoked });
  }

  const latencySec = Math.min(60, Math.max(1, Number(body.copyLatencySec ?? 5) || 5));
  try {
    const { audit, mode } = await resolveWalletAudit(wallet, latencySec);
    if (audit.copy_trade_gate !== "ALLOW" || audit.verdict !== "VERIFIED_COPYABLE") {
      return NextResponse.json(
        {
          error: `Cannot arm autonomous mandate: wallet did not pass Safe to Copy verification (${(audit.organic_profit_ratio * 100).toFixed(1)}% real profit share).`,
        },
        { status: 403 },
      );
    }
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    const mandate = await upsertAgentMandate({
      walletAddress: wallet,
      displayName: identity.displayName,
      maxPerTradeSol: Number(body.maxPerTradeSol ?? 0.005) || 0.005,
      dailyCapSol: Number(body.dailyCapSol ?? 0.02) || 0.02,
      copyLatencySec: latencySec,
      autoRevokeOnDegrade: body.autoRevokeOnDegrade !== false,
      lastVerdict: audit.verdict,
      lastOrpr: audit.organic_profit_ratio,
    });
    return NextResponse.json({ ok: true, mandate });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
