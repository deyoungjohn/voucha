import { NextRequest, NextResponse } from "next/server";
import {
  BETA_MAX_SOL_ALLOWANCE,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
} from "@/lib/agent-settings";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  listAgentMandates,
  revokeAgentMandate,
  upsertAgentMandate,
} from "@/lib/agent-wallet";
import { getVerifiedSessionUserId } from "@/lib/session";
import { resolveWalletAudit } from "@/lib/showcase";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Authentication required. Sign in to view your mandates." },
      { status: 401 },
    );
  }
  const mandates = await listAgentMandates(userId);
  return NextResponse.json({ mandates });
}

export async function POST(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Valid signed session required. Sign in with Email / Passkey or Telegram first." },
      { status: 401 },
    );
  }
  const currentSettings = await getUserAgentSettings(userId);
  if (!hasConnectedPersistentIdentity(currentSettings)) {
    return NextResponse.json(
      { error: "Sign in with Email / Passkey or connect @thevouchabot on Telegram first." },
      { status: 401 },
    );
  }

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
      userId,
      wallet,
      body.reason?.trim() || "Revoked by user from Voucha Agent console.",
    );
    if (!revoked) {
      return NextResponse.json(
        { error: "No matching mandate found for your account." },
        { status: 404 },
      );
    }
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
    const maxPerTradeSol = Math.min(
      BETA_MAX_SOL_ALLOWANCE,
      Math.max(0.01, Number(body.maxPerTradeSol ?? 0.02) || 0.02),
    );
    const dailyCapSol = Math.min(
      BETA_MAX_SOL_ALLOWANCE,
      Math.max(maxPerTradeSol, Number(body.dailyCapSol ?? 0.05) || 0.05),
    );
    const mandate = await upsertAgentMandate({
      userId,
      walletAddress: wallet,
      displayName: identity.displayName,
      maxPerTradeSol: Number(maxPerTradeSol.toFixed(2)),
      dailyCapSol: Number(dailyCapSol.toFixed(2)),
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
