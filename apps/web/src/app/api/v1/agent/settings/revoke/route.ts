import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_SESSION_COOKIE,
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  setUserDelegationStatus,
} from "@/lib/agent-settings";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const userId = request.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();
  if (!userId || !userId.startsWith("usr_")) {
    return NextResponse.json(
      { error: "Sign in with Email / Passkey or connect @thevouchabot on Telegram first." },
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

  let body: { action?: "pause" | "resume" | "revoke" };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const action = body.action === "pause" || body.action === "resume" ? body.action : "revoke";

  try {
    await setUserDelegationStatus(userId, action);
    const state = await getUserAgentDashboardState(userId);
    return NextResponse.json({ ok: true, action, ...state });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
