import { NextRequest, NextResponse } from "next/server";
import { getTwoSidedLeaderboard } from "@/lib/leaderboard";

export async function GET(request: NextRequest) {
  const launchpad = request.nextUrl.searchParams.get("launchpad") ?? "all";
  const data = await getTwoSidedLeaderboard({ launchpad });
  return NextResponse.json(data, { status: 200 });
}
