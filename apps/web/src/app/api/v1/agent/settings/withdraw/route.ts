import { NextRequest, NextResponse } from "next/server";
import {
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  withdrawFromUserVault,
} from "@/lib/agent-settings";
import { getVerifiedSessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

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

  // Restrict withdrawals strictly to the user's bound owner wallet
  if (
    !currentSettings.connectedOwnerWallet ||
    destinationAddress !== currentSettings.connectedOwnerWallet
  ) {
    return NextResponse.json(
      {
        error:
          "Withdrawals are restricted to your verified connected owner wallet. Connect your owner wallet in Agent Settings first.",
      },
      { status: 403 },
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
