import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  executeAutonomousBoundedSwap,
  executeAutonomousMemoAnchor,
  getSpentLast24hSol,
} from "@/lib/agent-wallet";
import {
  evaluateUserPolicyGate,
  getUserAgentDashboardState,
  getUserAgentSettings,
  hasConnectedPersistentIdentity,
  loadUserVaultKeypair,
} from "@/lib/agent-settings";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { getVerifiedSessionUserId } from "@/lib/session";
import { resolveWalletAudit } from "@/lib/showcase";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const userId = getVerifiedSessionUserId(request);
  if (!userId) {
    return NextResponse.json(
      { error: "Authentication required. Sign in before running autonomous execution." },
      { status: 401 },
    );
  }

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
    const userSettings = await getUserAgentSettings(userId);
    if (!hasConnectedPersistentIdentity(userSettings)) {
      return NextResponse.json(
        {
          error:
            "Connected identity required. Sign in with Email / Passkey or link @thevouchabot first.",
        },
        { status: 401 },
      );
    }

    const userKp = await loadUserVaultKeypair(userId);
    const executionMode = userSettings.executionMode ?? "paper";
    if (executionMode === "live" && !userKp) {
      return NextResponse.json(
        {
          error:
            "Provision and fund your isolated Solana vault before running Live Mainnet execution.",
        },
        { status: 403 },
      );
    }

    const effectiveLatency = userSettings.veracityRules.minHoldTimeSec ?? latencySec;
    const requestedSol =
      Number(body.amountSol ?? userSettings.guardrails.maxPerTradeSol ?? 0.01) || 0.01;
    const effectiveSlippage =
      Number(body.slippageBps ?? userSettings.guardrails.maxSlippageBps ?? 150) || 150;

    // Always re-run live CoinGecko Dual-Gate verification server-side before signing anything
    const { audit, mode } = await resolveWalletAudit(wallet, effectiveLatency);
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    // Always enforce user's persisted Agent Settings policy gate with tenant-scoped 24h spend
    let policyRefusalReason: string | null = null;
    const spent24h = await getSpentLast24hSol(userId);
    const gate = evaluateUserPolicyGate({
      settings: userSettings,
      audit,
      requestedSol: action === "anchor" ? 0 : requestedSol,
      spentLast24hSol: spent24h,
    });
    if (!gate.allowed) {
      policyRefusalReason = gate.reason;
    }

    // Never fall back to operator keypair — only pass user's own isolated vault keypair
    const execution =
      action === "anchor"
        ? await executeAutonomousMemoAnchor({
            userId,
            audit,
            displayName: identity.displayName,
            keypairOverride: userKp,
            executionMode,
          })
        : await executeAutonomousBoundedSwap({
            userId,
            audit,
            displayName: identity.displayName,
            requestedSol,
            slippageBps: effectiveSlippage,
            keypairOverride: userKp,
            executionMode,
            maxPerTradeOverride: userSettings.guardrails.maxPerTradeSol,
            maxDailyOverride: userSettings.guardrails.maxDailySol,
            policyRefusalReason,
          });

    const dashboardState = await getUserAgentDashboardState(userId);
    return NextResponse.json({
      ok: true,
      executionMode,
      execution,
      walletStatus: dashboardState.wallet,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
