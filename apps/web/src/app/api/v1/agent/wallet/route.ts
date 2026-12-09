import { NextResponse } from "next/server";
import {
  getAgentWalletStatus,
  listAgentExecutions,
  listAgentMandates,
} from "@/lib/agent-wallet";

export const dynamic = "force-dynamic";

export async function GET() {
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
