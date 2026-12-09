import { NextRequest, NextResponse } from "next/server";
import { getUserAgentDashboardState } from "@/lib/agent-settings";
import { getVerifiedSessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Authentication required. Sign in to view your agent wallet." },
      { status: 401 },
    );
  }

  const state = await getUserAgentDashboardState(userId);
  return NextResponse.json({
    status: {
      configured: state.wallet.configured,
      publicKey: state.wallet.publicKey,
      solBalance: state.wallet.solBalance,
      network: state.wallet.network,
      maxPerTradeSol: state.wallet.maxPerTradeSol,
      maxDailySol: state.wallet.maxDailySol,
      spentLast24hSol: state.wallet.spentLast24hSol,
      remainingDailySol: state.wallet.remainingDailySol,
      activeMandateCount: state.mandates.filter((m) => m.status === "ACTIVE").length,
      recentExecutionsCount: state.executions.length,
      executionMode: state.settings.executionMode,
      delegationStatus: state.settings.delegationStatus,
    },
    mandates: state.mandates,
    executions: state.executions,
  });
}
