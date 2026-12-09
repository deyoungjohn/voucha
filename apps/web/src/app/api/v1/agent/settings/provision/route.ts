import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_SESSION_COOKIE,
  createNewSessionUserId,
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  provisionUserSessionVault,
  type AgentExecutionMode,
  type AgentPresetId,
  type AgentWalletProviderKind,
} from "@/lib/agent-settings";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const existing = request.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();
  const isNew = !(existing && existing.startsWith("usr_") && existing.length >= 16);
  const userId = isNew ? createNewSessionUserId() : existing;

  const currentSettings = await getUserAgentSettings(userId);
  if (!hasConnectedPersistentIdentity(currentSettings)) {
    return NextResponse.json(
      {
        error:
          "Sign in with Email / Passkey or connect @thevouchabot on Telegram first before activating your agent.",
      },
      { status: 401 },
    );
  }

  let body: {
    walletProvider?: AgentWalletProviderKind;
    connectedOwnerWallet?: string | null;
    executionMode?: AgentExecutionMode;
    preset?: AgentPresetId;
    sessionExpiryHours?: number;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Allow empty JSON body for 1-click provision
  }

  try {
    const result = await provisionUserSessionVault({
      userId,
      walletProvider: body.walletProvider,
      connectedOwnerWallet: body.connectedOwnerWallet,
      executionMode: body.executionMode,
      preset: body.preset,
      sessionExpiryHours: body.sessionExpiryHours,
    });
    const state = await getUserAgentDashboardState(userId);
    const res = NextResponse.json({
      ok: true,
      newlyCreated: result.newlyCreated,
      publicKey: result.publicKey,
      ...state,
    });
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
