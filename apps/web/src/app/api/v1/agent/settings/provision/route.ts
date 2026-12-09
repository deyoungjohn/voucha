import { NextRequest, NextResponse } from "next/server";
import {
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  provisionUserSessionVault,
  type AgentExecutionMode,
  type AgentPresetId,
  type AgentWalletProviderKind,
} from "@/lib/agent-settings";
import { getVerifiedSessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      {
        error:
          "Valid signed session required. Sign in with Email / Passkey or connect @thevouchabot on Telegram first.",
      },
      { status: 401 },
    );
  }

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
    return NextResponse.json({
      ok: true,
      newlyCreated: result.newlyCreated,
      publicKey: result.publicKey,
      ...state,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
