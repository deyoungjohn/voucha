import { NextRequest, NextResponse } from "next/server";
import {
  AGENT_SESSION_COOKIE,
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  withdrawFromUserVault,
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

  let body: { destinationAddress?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const destinationAddress = body.destinationAddress?.trim() ?? "";
  if (!destinationAddress || destinationAddress.length < 32 || destinationAddress.length > 64) {
    return NextResponse.json(
      { error: "Provide a valid Solana destination wallet address." },
      { status: 400 },
    );
  }

  try {
    const withdrawal = await withdrawFromUserVault({ userId, destinationAddress });
    const state = await getUserAgentDashboardState(userId);
    return NextResponse.json({ ok: true, withdrawal, ...state });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
