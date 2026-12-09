import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_SESSION_COOKIE,
  createNewSessionUserId,
  getUserAgentDashboardState,
  getUserAgentSettings,
  saveUserAgentSettings,
} from "@/lib/agent-settings";
import { recordAgentExecution } from "@/lib/agent-wallet";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const existing = request.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();
  const isNew = !(existing && existing.startsWith("usr_") && existing.length >= 16);
  const userId = isNew ? createNewSessionUserId() : existing;

  let body: {
    privyWalletAddress?: string | null;
    privyEmail?: string | null;
    delegated?: boolean;
    action?: "link" | "delegate" | "revoke" | "disconnect";
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const current = await getUserAgentSettings(userId);
    const action = body.action ?? "link";

    if (action === "disconnect") {
      await saveUserAgentSettings({
        ...current,
        walletProvider: "session_vault",
        delegationStatus: current.agentPublicKey ? "PAUSED" : "NOT_CONFIGURED",
      });
    } else if (action === "revoke") {
      await saveUserAgentSettings({
        ...current,
        delegationStatus: "REVOKED",
        guardrails: { ...current.guardrails, expiresAtIso: null },
      });
      await recordAgentExecution({
        actionType: "MANDATE_AUTO_REVOKE",
        walletAddress: body.privyWalletAddress ?? current.agentPublicKey ?? "privy-wallet",
        displayName: "Privy TEE Delegation Revoked",
        verdict: "STAGED_PNL_REFUSE",
        solAmount: 0,
        outputSummary: "Privy TEE signer revoked immediately",
        status: "CONFIRMED",
        reason: "User revoked Privy TEE wallet delegation from Agent Settings.",
      });
    } else {
      const walletAddr = body.privyWalletAddress?.trim() || null;
      const isDelegated = Boolean(body.delegated);
      const expiresAtIso = new Date(
        Date.now() + current.guardrails.sessionExpiryHours * 3600 * 1000,
      ).toISOString();

      await saveUserAgentSettings({
        ...current,
        onboardingCompleted: true,
        onboardingStep: 4,
        walletProvider: "privy_tee",
        connectedOwnerWallet: walletAddr ?? current.connectedOwnerWallet,
        agentPublicKey: walletAddr ?? current.agentPublicKey,
        delegationStatus: isDelegated || walletAddr ? "ACTIVE" : current.delegationStatus,
        guardrails: {
          ...current.guardrails,
          expiresAtIso: isDelegated || walletAddr ? expiresAtIso : current.guardrails.expiresAtIso,
        },
      });

      if (walletAddr && (action === "delegate" || current.agentPublicKey !== walletAddr)) {
        await recordAgentExecution({
          actionType: "AUTONOMOUS_ANCHOR",
          walletAddress: walletAddr,
          displayName: isDelegated ? "Privy TEE Signer Approved" : "Privy Embedded Wallet Linked",
          verdict: "VERIFIED_COPYABLE",
          solAmount: 0,
          outputSummary: isDelegated
            ? `Privy TEE delegated (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)})`
            : `Privy wallet linked (${body.privyEmail ?? "Passkey / Email"})`,
          status: "CONFIRMED",
          reason: isDelegated
            ? "User approved scoped Privy TEE delegation for autonomous Solana execution."
            : "User signed in with Privy and provisioned a non-custodial embedded Solana wallet.",
        });
      }
    }

    const state = await getUserAgentDashboardState(userId);
    const res = NextResponse.json({ ok: true, ...state });
    if (isNew) {
      res.cookies.set(AGENT_SESSION_COOKIE, userId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 90,
      });
    }
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
