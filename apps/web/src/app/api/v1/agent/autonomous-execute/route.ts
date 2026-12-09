import { NextRequest, NextResponse } from "next/server";
import {
  resolveSolanaIdentityWithRegistry,
  resolveWalletFromTextOrRegistry,
} from "@/lib/kol-registry";
import {
  executeAutonomousBoundedSwap,
  executeAutonomousMemoAnchor,
  getAgentWalletStatus,
  getSpentLast24hSol,
} from "@/lib/agent-wallet";
import {
  AGENT_SESSION_COOKIE,
  evaluateUserPolicyGate,
  getEffectiveSignerForUser,
  getUserAgentSettings,
} from "@/lib/agent-settings";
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
  const userId = request.cookies.get(AGENT_SESSION_COOKIE)?.value?.trim();

  try {
    // Load per-user persisted settings & isolated vault signer when session exists
    const userSettings =
      userId && userId.startsWith("usr_") ? await getUserAgentSettings(userId) : null;
    const effectiveSigner =
      userId && userId.startsWith("usr_") ? await getEffectiveSignerForUser(userId) : null;

    const effectiveLatency = userSettings?.veracityRules.minHoldTimeSec ?? latencySec;
    const requestedSol = Number(
      body.amountSol ?? userSettings?.guardrails.maxPerTradeSol ?? 0.005,
    ) || 0.005;
    const effectiveSlippage = Number(
      body.slippageBps ?? userSettings?.guardrails.maxSlippageBps ?? 150,
    ) || 150;

    // Always re-run live CoinGecko Dual-Gate verification server-side before signing anything
    const { audit, mode } = await resolveWalletAudit(wallet, effectiveLatency);
    const identity = await resolveSolanaIdentityWithRegistry(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    // Evaluate user's persisted Agent Settings policy gate
    let policyRefusalReason: string | null = null;
    if (userSettings) {
      const spent24h = await getSpentLast24hSol();
      const gate = evaluateUserPolicyGate({
        settings: userSettings,
        audit,
        requestedSol,
        spentLast24hSol: spent24h,
      });
      if (!gate.allowed) {
        policyRefusalReason = gate.reason;
      }
    }

    const executionMode = userSettings?.executionMode ?? "live";
    const execution =
      action === "anchor"
        ? await executeAutonomousMemoAnchor({
            audit,
            displayName: identity.displayName,
            keypairOverride: effectiveSigner?.keypair ?? null,
            executionMode,
          })
        : await executeAutonomousBoundedSwap({
            audit,
            displayName: identity.displayName,
            requestedSol,
            slippageBps: effectiveSlippage,
            keypairOverride: effectiveSigner?.keypair ?? null,
            executionMode,
            maxPerTradeOverride: userSettings?.guardrails.maxPerTradeSol,
            maxDailyOverride: userSettings?.guardrails.maxDailySol,
            policyRefusalReason,
          });

    const walletStatus = await getAgentWalletStatus();
    return NextResponse.json({
      ok: true,
      executionMode,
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
