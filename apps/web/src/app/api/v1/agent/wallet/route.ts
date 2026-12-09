import { NextRequest, NextResponse } from "next/server";
import {
  getAgentWalletStatus,
  listAgentExecutions,
  listAgentMandates,
} from "@/lib/agent-wallet";
import {
  AGENT_SESSION_COOKIE,
  getUserAgentDashboardState,
} from "@/lib/agent-settings";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const userId = request.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();
  if (userId && userId.startsWith("usr_")) {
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

  const [status, mandates, executions] = await Promise.all([
    getAgentWalletStatus(),
    listAgentMandates(),
    listAgentExecutions(20),
  ]);
  return NextResponse.json({
    status,
    mandates,
    executions,
  });
}
