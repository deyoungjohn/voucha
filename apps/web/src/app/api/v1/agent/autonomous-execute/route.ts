import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  executeAutonomousBoundedSwap,
  executeAutonomousMemoAnchor,
  getAgentWalletStatus,
} from "@/lib/agent-wallet";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { resolveWalletAudit } from "@/lib/showcase";

export async function POST(request: NextRequest) {
  let body: {
    walletAddress?: string;
    action?: "swap" | "anchor";
    amountSol?: number;
    latencySec?: number;
    slippageBps?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawWallet = body.walletAddress?.trim() ?? "";
  const wallet = (await resolveWalletFromTextOrRegistry(rawWallet)) ?? rawWallet;
  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json({ error: "Valid Solana wallet address required." }, { status: 400 });
  }

  const latencySec = Math.min(60, Math.max(1, Number(body.latencySec ?? 5) || 5));
  const action = body.action === "anchor" ? "anchor" : "swap";

  try {
    // Always re-run live CoinGecko Dual-Gate verification server-side before signing anything
    const { audit, mode } = await resolveWalletAudit(wallet, latencySec);
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    const execution =
      action === "anchor"
        ? await executeAutonomousMemoAnchor({
            audit,
            displayName: identity.displayName,
          })
        : await executeAutonomousBoundedSwap({
            audit,
            displayName: identity.displayName,
            requestedSol: Number(body.amountSol ?? 0.005) || 0.005,
            slippageBps: Number(body.slippageBps ?? 150) || 150,
          });

    const walletStatus = await getAgentWalletStatus();
    return NextResponse.json({
      ok: true,
      execution,
      walletStatus,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
