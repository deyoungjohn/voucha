import { NextResponse } from "next/server";
import { SOLANA_ACTIONS_CORS_HEADERS, buildActionsJson } from "@voucha/solana";

export async function GET() {
  return NextResponse.json(buildActionsJson(), {
    status: 200,
    headers: SOLANA_ACTIONS_CORS_HEADERS,
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: SOLANA_ACTIONS_CORS_HEADERS,
  });
}
