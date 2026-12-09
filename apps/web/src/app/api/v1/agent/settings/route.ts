import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_SESSION_COOKIE,
  createNewSessionUserId,
  getUserAgentDashboardState,
  updateUserAgentSettings,
  type AgentExecutionMode,
  type AgentPresetId,
  type AgentWalletProviderKind,
} from "@/lib/agent-settings";

export const dynamic = "force-dynamic";

function resolveUserId(req: NextRequest): { userId: string; isNew: boolean } {
  const existing = req.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();
  if (existing && existing.startsWith("usr_") && existing.length >= 16) {
    return { userId: existing, isNew: false };
  }
  return { userId: createNewSessionUserId(), isNew: true };
}

function attachSessionCookie(res: NextResponse, userId: string): NextResponse {
  res.cookies.set(AGENT_SESSION_COOKIE, userId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 90, // 90 days
  });
  return res;
}

export async function GET(request: NextRequest) {
  const { userId, isNew } = resolveUserId(request);
  const state = await getUserAgentDashboardState(userId);
  const res = NextResponse.json(state);
  return isNew ? attachSessionCookie(res, userId) : res;
}

export async function PATCH(request: NextRequest) {
  const { userId, isNew } = resolveUserId(request);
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
    const hasPrivy =
      currentState.settings.walletProvider === "privy_tee" &&
      Boolean(currentState.settings.agentPublicKey);
    const hasTelegram = Boolean(currentState.settings.notifications.telegramLinked);
    const isLinkingTelegramNow = body.notifications?.telegramLinked === true;

    if (!hasPrivy && !hasTelegram && !isLinkingTelegramNow) {
      return NextResponse.json(
        {
          error:
            "Sign in with Email/Passkey or connect @thevouchabot on Telegram first to save persistent settings.",
        },
        { status: 401 },
      );
    }

    await updateUserAgentSettings(userId, body);
    const state = await getUserAgentDashboardState(userId);
    const res = NextResponse.json({ ok: true, ...state });
    return isNew ? attachSessionCookie(res, userId) : res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
