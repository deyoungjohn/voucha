import { NextRequest, NextResponse } from "next/server";
import {
  getKolRegistryStats,
  resolveSolanaIdentityWithRegistry,
} from "@/lib/kol-registry";
import { selectCopyTargetToken } from "@voucha/core";
import { formatGroundedForensicReport } from "@voucha/mcp";
import {
  deriveVouchaVerdictPda,
  encodeSolanaMemoReceipt,
  USDC_MINTS,
} from "@voucha/solana";
import {
  answerGeneralAgentQuestion,
  buildComparisonSnapshot,
  fmtImpactPct,
  planAgentIntent,
  synthesizeAgentReasoning,
  type AgentJupiterQuote,
} from "@/lib/agent-llm";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { resolveWalletAudit } from "@/lib/showcase";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MAINNET = USDC_MINTS["solana-mainnet"];

async function fetchLiveBoundedJupiterQuote(
  requestedSol: number,
  maxSolCap = 0.05,
  slippageBps = 150,
  targetToken?: { mint: string; symbol: string } | null,
): Promise<AgentJupiterQuote | null> {
  if (!targetToken) return null;
  const boundedSol = Math.min(Math.max(0.001, requestedSol), maxSolCap);
  const lamports = Math.round(boundedSol * 1e9);
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(targetToken.mint)}&amount=${lamports}&slippageBps=${slippageBps}`;
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      outAmount?: string;
      priceImpactPct?: string;
      slippageBps?: number;
      routePlan?: unknown[];
    };
    const outAtomic = Number(data.outAmount ?? "0");
    if (!Number.isFinite(outAtomic) || outAtomic <= 0) return null;
    const uiVal = outAtomic / 1e6;
    return {
      requestedSol,
      boundedSol,
      outputMint: targetToken.mint,
      outputSymbol: targetToken.symbol,
      outAmountUi: uiVal >= 1000 ? uiVal.toLocaleString("en-US", { maximumFractionDigits: 2 }) : uiVal.toFixed(4),
      slippageBps: data.slippageBps ?? slippageBps,
      priceImpactLabel: fmtImpactPct(data.priceImpactPct),
      routeCount: Array.isArray(data.routePlan) ? data.routePlan.length : 1,
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  let body: {
    prompt?: string;
    walletAddress?: string;
    activeWallet?: string;
    latencySec?: number;
    maxSol?: number;
    slippageBps?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const cleanPrompt = (body.prompt ?? "").trim();

  // Stage 1: Strict-schema Gemini 2.5 Flash planner (with OpenRouter fallback) + server-side validation
  const plan = await planAgentIntent({
    prompt: cleanPrompt,
    explicitWallet: body.walletAddress,
    activeWallet: body.activeWallet,
    defaultLatencySec: body.latencySec ?? 5,
    defaultMaxSol: body.maxSol ?? 0.05,
    defaultSlippageBps: body.slippageBps ?? 150,
  });

  if (!plan.walletAddress) {
    if (!cleanPrompt) {
      return NextResponse.json(
        {
          error:
            "Enter a question, Solana wallet address, .sol domain, or trader name (e.g. Naruza, toly.sol, Cupsey).",
        },
        { status: 400 },
      );
    }

    const stats = await getKolRegistryStats();
    const general = await answerGeneralAgentQuestion({
      prompt: cleanPrompt,
      kolRegistryCount: stats.total,
    });
    const durationSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));

    return NextResponse.json(
      {
        kind: "chat_answer",
        activeQuestion: cleanPrompt,
        plannerModel: plan.plannerModel,
        reasoningModel: general.model,
        durationSec,
        agentMemo: general.answer,
        agentTrace: [
          {
            id: "intent_plan",
            sourceLabel: "Intent Planner",
            title: "Parsed Natural-Language Request",
            status: "ok",
            detail: plan.planSummary,
          },
          {
            id: "identity_search",
            sourceLabel: "KOL & SNS Lookup",
            title: `Checked ${stats.total} Tracked KOLs & Bonfida .sol SNS`,
            status: "warn",
            detail: "No linked Solana wallet address matched this query; answering conversationally instead.",
          },
          {
            id: "direct_response",
            sourceLabel: "Voucha Agent",
            title: "Generated Grounded Response",
            status: "ok",
            detail: "Responded without fabricating onchain wallet metrics.",
          },
        ],
        suggestedFollowups: general.suggestedFollowups,
      },
      { status: 200 },
    );
  }

  try {
    const shouldCompare = Boolean(
      plan.compareWalletAddress && plan.compareWalletAddress !== plan.walletAddress,
    );

    // Stage 2: Execute verified CoinGecko API forensic audit(s) + Dual-Gate math
    const [primaryResult, secondaryResult] = await Promise.all([
      (async () => {
        const { audit, mode } = await resolveWalletAudit(
          plan.walletAddress!,
          plan.copyLatencySec,
        );
        const identity = await resolveSolanaIdentityWithRegistry(plan.walletAddress!, {
          skipRemoteLookup: mode === "showcase",
        });
        await recordLeaderboardAudit(audit, identity);
        return { audit, mode, identity };
      })(),
      shouldCompare
        ? (async () => {
            const { audit, mode } = await resolveWalletAudit(
              plan.compareWalletAddress!,
              plan.copyLatencySec,
            );
            const identity = await resolveSolanaIdentityWithRegistry(
              plan.compareWalletAddress!,
              { skipRemoteLookup: mode === "showcase" },
            );
            await recordLeaderboardAudit(audit, identity);
            return { audit, mode, identity };
          })()
        : Promise.resolve(null),
    ]);

    const { audit, mode, identity } = primaryResult;
    const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);
    const groundedReport = formatGroundedForensicReport(audit);

    let verdictPda: string | null = null;
    try {
      const [pda] = deriveVouchaVerdictPda(plan.walletAddress);
      verdictPda = pda.toBase58();
    } catch {
      verdictPda = null;
    }

    const copyTarget = audit.copy_trade_gate === "ALLOW" ? selectCopyTargetToken(audit) : null;
    const jupiterQuote =
      audit.copy_trade_gate === "ALLOW" && copyTarget
        ? await fetchLiveBoundedJupiterQuote(
            plan.tradeAmountSol,
            Math.min(0.05, body.maxSol ?? 0.05),
            plan.slippageBps,
            copyTarget,
          )
        : null;

    // Stage 3: Strict-schema Gemini 2.5 Flash grounded reasoning + follow-up actions
    const reasoning = await synthesizeAgentReasoning({
      audit,
      identity,
      plan,
      jupiterQuote,
      comparison: secondaryResult
        ? { audit: secondaryResult.audit, identity: secondaryResult.identity }
        : null,
    });

    const comparisonPayload = secondaryResult
      ? {
          primary: buildComparisonSnapshot(audit, identity.displayName),
          secondary: buildComparisonSnapshot(
            secondaryResult.audit,
            secondaryResult.identity.displayName,
          ),
        }
      : null;

    const durationSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));

    return NextResponse.json(
      {
        kind: "wallet_audit",
        mode,
        paymentMode: "free_tier",
        identity,
        verdictPda,
        audit,
        memoReceipt: memoText,
        receiptHash,
        groundedReport,
        agentAction: plan.action,
        agentPlan: plan.planSummary,
        activeQuestion: plan.focusQuestion,
        plannerModel: plan.plannerModel,
        reasoningModel: reasoning.reasoningModel,
        durationSec,
        agentMemo: reasoning.summary,
        agentTrace: reasoning.logicSteps,
        suggestedFollowups: reasoning.suggestedFollowups,
        comparison: comparisonPayload,
        jupiterQuote,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
