import { resolveSolDomainToAddress, type VouchaAuditResult } from "@voucha/core";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { lookupKolByQuery } from "@/lib/kol-registry";

export type AgentActionType =
  | "audit_wallet"
  | "deep_dive_flags"
  | "prepare_copy_trade"
  | "simulate_policy";

export interface AgentExecutionPlan {
  action: AgentActionType;
  walletAddress: string | null;
  traderName: string | null;
  tradeAmountSol: number;
  copyLatencySec: number;
  slippageBps: number;
  focusQuestion: string;
  planSummary: string;
  plannerModel: string;
}

export interface AgentLogicStep {
  id: string;
  sourceLabel: string;
  title: string;
  status: "ok" | "warn" | "blocked";
  detail: string;
}

export interface AgentJupiterQuote {
  requestedSol: number;
  boundedSol: number;
  outputMint: string;
  outputSymbol: string;
  outAmountUi: string;
  slippageBps: number;
  priceImpactLabel: string;
  routeCount: number;
}

export interface AgentReasoningOutput {
  summary: string;
  logicSteps: AgentLogicStep[];
  suggestedFollowups: string[];
  reasoningModel: string;
}

const SOLANA_ADDR_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];

export function fmtUsdStrict(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `$${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtPctStrict(ratioOrPct: number, isRatio = true): string {
  const pct = isRatio ? ratioOrPct * 100 : ratioOrPct;
  if (!Number.isFinite(pct)) return "0.0%";
  return `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
}

export function fmtImpactPct(rawImpact: string | number | undefined): string {
  const num = Number(rawImpact ?? 0);
  if (!Number.isFinite(num) || num <= 0) return "0.00%";
  if (num < 0.01) return "< 0.01%";
  return `${num.toFixed(2)}%`;
}

export function fmtDurationHuman(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "N/A";
  if (sec < 60) return `${Number(sec.toFixed(1))}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  if (mins < 60) return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function humanVerdictLabel(verdict: VouchaAuditResult["verdict"]): string {
  switch (verdict) {
    case "VERIFIED_COPYABLE":
      return "Safe to Copy";
    case "ORGANIC_BUT_UNCOPYABLE":
      return "Too Fast to Copy";
    case "MIXED_PROVENANCE":
      return "Mixed Signals";
    case "INSUFFICIENT_ACTIVITY":
      return "Neutral — Not Enough Activity";
    default:
      return "Fake PnL — Do Not Copy";
  }
}

async function callGeminiStructuredJson<T>(params: {
  prompt: string;
  responseSchema: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ data: T | null; model: string | null }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { data: null, model: null };

  for (const model of GEMINI_MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: params.prompt }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 700,
              responseMimeType: "application/json",
              responseSchema: params.responseSchema,
            },
          }),
          signal: AbortSignal.timeout(params.timeoutMs ?? 8_000),
        },
      );
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!rawText) continue;
      const parsed = JSON.parse(rawText) as T;
      return { data: parsed, model };
    } catch {
      continue;
    }
  }
  return { data: null, model: null };
}

/**
 * Stage 1: Uses Gemini 2.5 Flash with strict JSON schema output, then validates every field
 * server-side before dispatching any CoinGecko API call.
 */
export async function planAgentIntent(params: {
  prompt: string;
  explicitWallet?: string;
  activeWallet?: string;
  defaultLatencySec: number;
  defaultMaxSol: number;
  defaultSlippageBps: number;
}): Promise<AgentExecutionPlan> {
  const knownTraders = SHOWCASE_PRESETS.map((p) => `${p.label}=${p.walletAddress}`).join(", ");
  const plannerSchema = {
    type: "OBJECT",
    properties: {
      action: {
        type: "STRING",
        enum: ["audit_wallet", "deep_dive_flags", "prepare_copy_trade", "simulate_policy"],
      },
      wallet_address: { type: "STRING", nullable: true },
      trader_name: { type: "STRING", nullable: true },
      trade_amount_sol: { type: "NUMBER" },
      copy_latency_sec: { type: "INTEGER" },
      slippage_bps: { type: "INTEGER" },
      focus_question: { type: "STRING" },
      plan_summary: { type: "STRING" },
    },
    required: [
      "action",
      "trade_amount_sol",
      "copy_latency_sec",
      "slippage_bps",
      "focus_question",
      "plan_summary",
    ],
  };

  const llmPrompt = [
    "You are Voucha's strict request planner for Solana wallet auditing and copy-trade gating.",
    "Parse the user's message into the exact JSON schema.",
    `Known trader directory: ${knownTraders}`,
    params.activeWallet ? `Currently active wallet in session: ${params.activeWallet}` : "No active wallet yet.",
    `Defaults: trade_amount_sol=${params.defaultMaxSol}, copy_latency_sec=${params.defaultLatencySec}, slippage_bps=${params.defaultSlippageBps}.`,
    `User input: ${params.prompt || params.explicitWallet || ""}`,
  ].join("\n");

  const { data: llmPlan, model } = await callGeminiStructuredJson<{
    action?: AgentActionType;
    wallet_address?: string | null;
    trader_name?: string | null;
    trade_amount_sol?: number;
    copy_latency_sec?: number;
    slippage_bps?: number;
    focus_question?: string;
    plan_summary?: string;
  }>({
    prompt: llmPrompt,
    responseSchema: plannerSchema,
    timeoutMs: 7_000,
  });

  // Strict server-side validation before any CoinGecko API call
  let resolvedWallet: string | null = params.explicitWallet?.trim() || null;

  // Support forward .sol SNS domain resolution (e.g. "Audit toly.sol")
  const solDomainMatch = `${params.explicitWallet ?? ""} ${llmPlan?.wallet_address ?? ""} ${params.prompt}`.match(
    /\b([a-z0-9][a-z0-9-_]{0,62}\.sol)\b/i,
  );
  if (resolvedWallet && /\.sol$/i.test(resolvedWallet)) {
    resolvedWallet = await resolveSolDomainToAddress(resolvedWallet);
  }
  if (!resolvedWallet && solDomainMatch?.[1]) {
    resolvedWallet = await resolveSolDomainToAddress(solDomainMatch[1]);
  }

  if (!resolvedWallet && llmPlan?.wallet_address && SOLANA_ADDR_RE.test(llmPlan.wallet_address)) {
    resolvedWallet = llmPlan.wallet_address.match(SOLANA_ADDR_RE)?.[0] ?? null;
  }
  if (!resolvedWallet && params.prompt) {
    resolvedWallet = params.prompt.match(SOLANA_ADDR_RE)?.[0] ?? null;
  }
  if (!resolvedWallet) {
    const searchStr = `${llmPlan?.trader_name ?? ""} ${params.prompt}`.trim();
    const syncedKol = await lookupKolByQuery(searchStr);
    if (syncedKol) {
      resolvedWallet = syncedKol.walletAddress;
    } else {
      const lowerSearch = searchStr.toLowerCase();
      const preset = SHOWCASE_PRESETS.find((p) => lowerSearch.includes(p.label.toLowerCase()));
      if (preset) resolvedWallet = preset.walletAddress;
    }
  }
  if (!resolvedWallet && params.activeWallet && SOLANA_ADDR_RE.test(params.activeWallet)) {
    resolvedWallet = params.activeWallet.trim();
  }

  const rawSol = Number(llmPlan?.trade_amount_sol ?? params.defaultMaxSol);
  const tradeAmountSol = Number.isFinite(rawSol)
    ? Math.min(0.05, Math.max(0.001, rawSol))
    : params.defaultMaxSol;

  const rawLat = Math.round(Number(llmPlan?.copy_latency_sec ?? params.defaultLatencySec));
  const copyLatencySec = Number.isFinite(rawLat)
    ? Math.min(60, Math.max(1, rawLat))
    : params.defaultLatencySec;

  const rawSlip = Math.round(Number(llmPlan?.slippage_bps ?? params.defaultSlippageBps));
  const slippageBps = Number.isFinite(rawSlip)
    ? Math.min(500, Math.max(10, rawSlip))
    : params.defaultSlippageBps;

  const validActions: AgentActionType[] = [
    "audit_wallet",
    "deep_dive_flags",
    "prepare_copy_trade",
    "simulate_policy",
  ];
  const action: AgentActionType =
    llmPlan?.action && validActions.includes(llmPlan.action) ? llmPlan.action : "audit_wallet";

  return {
    action,
    walletAddress: resolvedWallet,
    traderName: llmPlan?.trader_name ?? null,
    tradeAmountSol,
    copyLatencySec,
    slippageBps,
    focusQuestion: llmPlan?.focus_question?.trim() || params.prompt || "Check if this wallet is safe to copy.",
    planSummary:
      llmPlan?.plan_summary?.trim() ||
      "Verifying realized profit provenance, transfer history, and copy-window speed on Solana.",
    plannerModel: model ?? "schema-validator",
  };
}

/**
 * Stage 2: Produces a clean, human-readable Agent Reasoning Summary, Logic Trace, and Follow-Up Actions
 * strictly grounded in verified CoinGecko + Jupiter figures (zero raw variable names or uncapped floats).
 */
export async function synthesizeAgentReasoning(params: {
  audit: VouchaAuditResult;
  displayName: string;
  plan: AgentExecutionPlan;
  jupiterQuote: AgentJupiterQuote | null;
}): Promise<AgentReasoningOutput> {
  const { audit, displayName, plan, jupiterQuote } = params;
  const seededTokens = audit.token_breakdowns.filter((t) => t.transfer_seeded_pnl_usd > 0);
  const hasWash = audit.flags.some(
    (f) => f.code === "WASH_LOOP_DETECTED" || f.code === "ANOMALOUS_TRADES_DETECTED",
  );
  const topSeededSymbols = seededTokens
    .slice(0, 3)
    .map((t) => t.symbol)
    .filter(Boolean)
    .join(", ");

  const baselineSteps: AgentLogicStep[] = [
    {
      id: "balances_pnl",
      sourceLabel: "CoinGecko Balances",
      title: "Scanned Realized Profit Across Solana DEXs",
      status: "ok",
      detail: `Checked ${audit.token_breakdowns.length} tokens with ${fmtUsdStrict(audit.headline_realized_pnl_usd)} in reported profit across ${audit.api_calls_made} live API calls.`,
    },
    {
      id: "transfer_provenance",
      sourceLabel: "Transfer Provenance",
      title: "Separated Organic Buys From Free Transfers",
      status: seededTokens.length > 0 ? "warn" : "ok",
      detail:
        seededTokens.length > 0
          ? `Excluded transfer-seeded gains across ${seededTokens.length} token${seededTokens.length === 1 ? "" : "s"}${topSeededSymbols ? ` including ${topSeededSymbols}` : ""}; verified bonding-curve PDAs were kept clean.`
          : "All profitable exits were backed by genuine open-market DEX purchases.",
    },
    {
      id: "swap_integrity",
      sourceLabel: "Swap Integrity",
      title: "Checked for Wash Loops & Anomalous Swaps",
      status: hasWash ? "warn" : "ok",
      detail: hasWash
        ? "Detected irregular or rapid back-and-forth swaps and deducted them from real profit."
        : "No wash loops or anomalous swap legs found in recent trading history.",
    },
    {
      id: "copy_window",
      sourceLabel: "Copy-Window Gate",
      title: "Verified Real Profit Share & Hold Time",
      status:
        audit.verdict === "VERIFIED_COPYABLE"
          ? "ok"
          : audit.verdict === "INSUFFICIENT_ACTIVITY" || audit.verdict === "MIXED_PROVENANCE"
            ? "warn"
            : "blocked",
      detail: `${fmtPctStrict(audit.organic_profit_ratio)} real profit share with a ${fmtDurationHuman(audit.median_copy_window_sec)} median hold time against your ${audit.required_min_copy_window_sec}s minimum — Verdict: ${humanVerdictLabel(audit.verdict)}.`,
    },
    {
      id: "policy_action",
      sourceLabel: audit.copy_trade_gate === "ALLOW" ? "Jupiter Routing" : "Policy Guardrail",
      title:
        audit.copy_trade_gate === "ALLOW"
          ? "Cleared Copy Policy & Priced Bounded Route"
          : "Blocked Automated Copy Execution",
      status: audit.copy_trade_gate === "ALLOW" ? "ok" : "blocked",
      detail:
        audit.copy_trade_gate === "ALLOW" && jupiterQuote
          ? `Prepared a bounded ${jupiterQuote.boundedSol} SOL swap quote for ${jupiterQuote.outAmountUi} ${jupiterQuote.outputSymbol} with ${jupiterQuote.priceImpactLabel} price impact across ${jupiterQuote.routeCount} route${jupiterQuote.routeCount === 1 ? "" : "s"}.`
          : audit.copy_trade_gate === "ALLOW"
            ? `Approved for bounded execution up to ${plan.tradeAmountSol} SOL.`
            : "Execution blocked before routing with zero SOL risked.",
    },
  ];

  const cleanFallbackSummary = (() => {
    if (audit.verdict === "VERIFIED_COPYABLE") {
      return `${displayName} passed both profit provenance and hold-time checks with ${fmtUsdStrict(audit.organic_realized_pnl_usd)} in verified organic profit out of ${fmtUsdStrict(audit.headline_realized_pnl_usd)} reported. Your copy-trade policy allows execution, and a bounded ${plan.tradeAmountSol} SOL Jupiter route is ready to review and sign.`;
    }
    if (audit.verdict === "INSUFFICIENT_ACTIVITY") {
      return `${displayName} does not have enough recent Solana DEX trading volume to classify as copyable or staged. Automated copy execution stays paused with zero SOL risked until active trading history appears.`;
    }
    if (audit.verdict === "ORGANIC_BUT_UNCOPYABLE") {
      return `${displayName} made ${fmtUsdStrict(audit.organic_realized_pnl_usd)} in real DEX profit, but its ${fmtDurationHuman(audit.median_copy_window_sec)} median hold time is too fast for your ${plan.copyLatencySec}s copy speed. Automated execution is blocked to protect you from sniper exit liquidity.`;
    }
    if (audit.verdict === "MIXED_PROVENANCE") {
      return `${displayName} shows mixed provenance, with ${fmtUsdStrict(audit.organic_realized_pnl_usd)} in real DEX profit out of ${fmtUsdStrict(audit.headline_realized_pnl_usd)} reported. Automated copying is blocked with zero SOL risked.`;
    }
    return `${displayName} failed profit verification, with only ${fmtPctStrict(audit.organic_profit_ratio)} of its ${fmtUsdStrict(audit.headline_realized_pnl_usd)} reported profit coming from real DEX buys. Automated copying is blocked with zero SOL risked.`;
  })();

  const defaultFollowups =
    audit.verdict === "VERIFIED_COPYABLE"
      ? [
          seededTokens.length > 0
            ? `Explain the ${seededTokens.length} transferred tokens`
            : "Show top winning tokens and hold times",
          `Simulate copying with 0.02 SOL at 10s speed`,
          "Compare this wallet with Toxic weast",
        ]
      : audit.verdict === "INSUFFICIENT_ACTIVITY"
        ? [
            "Audit Naruza with 0.05 SOL instead",
            "Check Toxic weast at 5s speed",
            "Why wasn't this wallet classified?",
          ]
        : [
            "Why was this wallet blocked from copying?",
            "Which tokens drove the fake or unverified profit?",
            "Audit Naruza with 0.05 SOL instead",
          ];

  const reasoningSchema = {
    type: "OBJECT",
    properties: {
      summary: { type: "STRING" },
      suggested_followups: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
    },
    required: ["summary", "suggested_followups"],
  };

  const verifiedFacts = {
    user_question: plan.focusQuestion,
    trader: displayName,
    verdict_label: humanVerdictLabel(audit.verdict),
    action_taken: audit.copy_trade_gate === "ALLOW" ? "Allowed" : "Blocked",
    reported_profit: fmtUsdStrict(audit.headline_realized_pnl_usd),
    real_profit: fmtUsdStrict(audit.organic_realized_pnl_usd),
    real_profit_share: fmtPctStrict(audit.organic_profit_ratio),
    median_hold_time: fmtDurationHuman(audit.median_copy_window_sec),
    minimum_required_hold: `${audit.required_min_copy_window_sec}s`,
    transferred_token_count: seededTokens.length,
    top_transferred_tokens: topSeededSymbols || "none",
    jupiter_route_summary: jupiterQuote
      ? `${jupiterQuote.boundedSol} SOL for ${jupiterQuote.outAmountUi} ${jupiterQuote.outputSymbol} with ${jupiterQuote.priceImpactLabel} price impact`
      : "none",
  };

  const synthPrompt = [
    "You are Voucha, an autonomous Solana copy-trade veracity agent.",
    "Write a crisp, natural 2-sentence answer to the user's question based ONLY on the verified facts below.",
    "STRICT FORMATTING RULES:",
    "- Never include raw variable names, snake_case identifiers, ALL_CAPS enum codes (like VERIFIED_COPYABLE or ORPR), or parentheses filled with stats.",
    "- Never output uncapped decimals; use the exact pre-formatted dollar and percentage strings given.",
    "- Provide 3 short, specific follow-up prompts (under 55 chars each) the user can click to go deeper.",
    `Verified facts: ${JSON.stringify(verifiedFacts)}`,
  ].join("\n");

  const { data: llmOut, model } = await callGeminiStructuredJson<{
    summary?: string;
    suggested_followups?: string[];
  }>({
    prompt: synthPrompt,
    responseSchema: reasoningSchema,
    timeoutMs: 7_000,
  });

  const cleanSummary =
    llmOut?.summary && llmOut.summary.trim().length >= 30 && !/[A-Z]{4,}_[A-Z]{3,}/.test(llmOut.summary)
      ? llmOut.summary.trim().replace(/\s+/g, " ")
      : cleanFallbackSummary;

  const followups =
    Array.isArray(llmOut?.suggested_followups) && llmOut.suggested_followups.length >= 2
      ? llmOut.suggested_followups.slice(0, 3).map((s) => s.trim()).filter(Boolean)
      : defaultFollowups;

  return {
    summary: cleanSummary,
    logicSteps: baselineSteps,
    suggestedFollowups: followups,
    reasoningModel: model ?? "voucha-engine",
  };
}
