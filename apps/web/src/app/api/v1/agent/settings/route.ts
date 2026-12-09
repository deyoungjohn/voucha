import { NextRequest, NextResponse } from "next/server";
import {
  getUserAgentDashboardState,
  hasConnectedPersistentIdentity,
  updateUserAgentSettings,
  type AgentExecutionMode,
  type AgentPresetId,
  type AgentWalletProviderKind,
} from "@/lib/agent-settings";
import {
  attachSignedSessionCookie,
  createNewSessionUserId,
  getVerifiedSessionUserId,
  issueTelegramLinkToken,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const existing = getVerifiedSessionUserId(request);
    const isNew = !existing;
    const userId = existing ?? createNewSessionUserId();

    const state = await getUserAgentDashboardState(userId);
    const telegramLinkToken = state.settings.notifications.telegramLinked
      ? null
      : await issueTelegramLinkToken(userId);

    const res = NextResponse.json({
      ...state,
      telegramLinkToken,
    });
    return isNew ? attachSignedSessionCookie(res, userId) : res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to initialize session." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Valid signed session required. Sign in with Email / Passkey or Telegram first." },
      { status: 401 },
    );
  }

  let body: {
    onboardingCompleted?: boolean;
    onboardingStep?: 1 | 2 | 3 | 4;
    walletProvider?: AgentWalletProviderKind;
    connectedOwnerWallet?: string | null;
    executionMode?: AgentExecutionMode;
    preset?: AgentPresetId;
    guardrails?: {
      maxPerTradeSol?: number;
      maxDailySol?: number;
      maxSlippageBps?: number;
      sessionExpiryHours?: number;
    };
    veracityRules?: {
      minOrganicProfitPct?: number;
      minHoldTimeSec?: number;
      blockWashLoops?: boolean;
      autoRevokeOnDegrade?: boolean;
      requireManualAboveSol?: number | null;
    };
    notifications?: {
      telegramLinked?: boolean;
      telegramHandle?: string | null;
      alertOnExecute?: boolean;
      alertOnBlock?: boolean;
      alertOnDegradeRevoke?: boolean;
      alertOnDailyCap?: boolean;
    };
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const currentState = await getUserAgentDashboardState(userId);
    if (!hasConnectedPersistentIdentity(currentState.settings)) {
      return NextResponse.json(
        {
          error:
            "Authentication required. Sign in with Email / Passkey or complete Telegram linking via @thevouchabot first.",
        },
        { status: 401 },
      );
    }

    // Strip server-controlled identity fields so clients can never self-assert Telegram linking
    if (body.notifications) {
      delete body.notifications.telegramLinked;
      delete body.notifications.telegramHandle;
    }

    await updateUserAgentSettings(userId, body);
    const state = await getUserAgentDashboardState(userId);
    return NextResponse.json({ ok: true, ...state });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
