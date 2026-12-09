import { NextRequest, NextResponse } from "next/server";
import {
  getUserAgentDashboardState,
  getUserAgentSettings,
  saveUserAgentSettings,
} from "@/lib/agent-settings";
import { recordAgentExecution } from "@/lib/agent-wallet";
import {
  fetchAuthoritativePrivyAccount,
  verifyPrivyAccessToken,
} from "@/lib/privy-server";
import {
  attachSignedSessionCookie,
  createNewSessionUserId,
  getVerifiedSessionUserId,
} from "@/lib/session";

export const dynamic = "force-dynamic";

function extractPrivyToken(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookieToken = request.cookies.get("privy-token")?.value?.trim();
  return cookieToken || null;
}

export async function POST(request: NextRequest) {
  let body: {
    action?: "link" | "delegate" | "revoke" | "disconnect";
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action = body.action ?? "link";

  // Disconnect only requires a verified Voucha session cookie (since Privy client already logged out)
  if (action === "disconnect") {
    const existingUserId = getVerifiedSessionUserId(request);
    if (!existingUserId) {
      return NextResponse.json({ error: "Valid signed session required." }, { status: 401 });
    }
    const current = await getUserAgentSettings(existingUserId);
    await saveUserAgentSettings({
      ...current,
      walletProvider: "session_vault",
      delegationStatus: current.agentPublicKey ? "PAUSED" : "NOT_CONFIGURED",
    });
    const state = await getUserAgentDashboardState(existingUserId);
    return NextResponse.json({ ok: true, ...state });
  }

  // All link/delegate/revoke mutations MUST present a cryptographically verified Privy access token
  const rawToken = extractPrivyToken(request);
  if (!rawToken) {
    return NextResponse.json(
      { error: "Missing Privy access token. Sign in with Privy first." },
      { status: 401 },
    );
  }

  let authoritative: { userId: string; solanaWalletAddress: string | null; delegated: boolean };
  try {
    const claims = await verifyPrivyAccessToken(rawToken);
    authoritative = await fetchAuthoritativePrivyAccount(claims.userId);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid Privy authentication token." },
      { status: 401 },
    );
  }

  const existingUserId = getVerifiedSessionUserId(request);
  const isNew = !existingUserId;
  const userId = existingUserId ?? createNewSessionUserId();

  try {
    const current = await getUserAgentSettings(userId);
    const walletAddr = authoritative.solanaWalletAddress;
    const isDelegated = authoritative.delegated;

    if (action === "revoke") {
      await saveUserAgentSettings({
        ...current,
        delegationStatus: "REVOKED",
        guardrails: { ...current.guardrails, expiresAtIso: null },
      });
      await recordAgentExecution({
        userId,
        actionType: "MANDATE_AUTO_REVOKE",
        walletAddress: walletAddr ?? current.agentPublicKey ?? "privy-wallet",
        displayName: "Privy TEE Delegation Revoked",
        verdict: "STAGED_PNL_REFUSE",
        solAmount: 0,
        outputSummary: "Privy TEE signer revoked immediately",
        status: "CONFIRMED",
        reason: "User revoked Privy TEE wallet delegation from Agent Settings.",
      });
    } else {
      if (!walletAddr) {
        return NextResponse.json(
          { error: "No Solana wallet linked on your verified Privy account yet." },
          { status: 400 },
        );
      }
      const expiresAtIso = new Date(
        Date.now() + current.guardrails.sessionExpiryHours * 3600 * 1000,
      ).toISOString();

      await saveUserAgentSettings({
        ...current,
        onboardingCompleted: true,
        onboardingStep: 4,
        walletProvider: "privy_tee",
        connectedOwnerWallet: walletAddr,
        agentPublicKey: walletAddr,
        delegationStatus: isDelegated || walletAddr ? "ACTIVE" : current.delegationStatus,
        guardrails: {
          ...current.guardrails,
          expiresAtIso: isDelegated || walletAddr ? expiresAtIso : current.guardrails.expiresAtIso,
        },
      });

      if (action === "delegate" || current.agentPublicKey !== walletAddr) {
        await recordAgentExecution({
          userId,
          actionType: "AUTONOMOUS_ANCHOR",
          walletAddress: walletAddr,
          displayName: isDelegated ? "Privy TEE Signer Approved" : "Privy Embedded Wallet Linked",
          verdict: "VERIFIED_COPYABLE",
          solAmount: 0,
          outputSummary: isDelegated
            ? `Privy TEE delegated (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)})`
            : `Privy embedded wallet verified (${walletAddr.slice(0, 6)}...${walletAddr.slice(-4)})`,
          status: "CONFIRMED",
          reason: isDelegated
            ? "User approved scoped Privy TEE delegation for autonomous Solana execution."
            : "User signed in with Privy and provisioned a verified embedded Solana wallet.",
        });
      }
    }

    const state = await getUserAgentDashboardState(userId);
    const res = NextResponse.json({ ok: true, ...state });
    return isNew ? attachSignedSessionCookie(res, userId) : res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
