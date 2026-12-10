import {
  resolveSolDomainToAddress,
  type SolanaIdentity,
  type VouchaAuditResult,
} from "@voucha/core";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { lookupAllKolsInQuery } from "@/lib/kol-registry";

export type AgentActionType =
  | "audit_wallet"
  | "wallet_profile"
  | "compare_wallets"
  | "explain_tokens"
  | "deep_dive_flags"
  | "prepare_copy_trade"
  | "simulate_policy";

export interface AgentExecutionPlan {
  action: AgentActionType;
  walletAddress: string | null;
  traderName: string | null;
  compareWalletAddress: string | null;
  compareTraderName: string | null;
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

export interface AgentComparisonSnapshot {
  walletAddress: string;
  displayName: string;
  verdictLabel: string;
  verdict: VouchaAuditResult["verdict"];
  copyTradeGate: VouchaAuditResult["copy_trade_gate"];
  realProfitUsd: string;
  reportedProfitUsd: string;
  realProfitShare: string;
  medianHoldTime: string;
  transferredTokenCount: number;
}

export interface AgentReasoningOutput {
  summary: string;
  logicSteps: AgentLogicStep[];
  suggestedFollowups: string[];
  reasoningModel: string;
}

const SOLANA_ADDR_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;
const SOLANA_ADDR_GLOBAL_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const SOL_DOMAIN_GLOBAL_RE = /\b([a-z0-9][a-z0-9-_]{0,62}\.sol)\b/gi;
const DEFAULT_OPENROUTER_MODELS = [
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen3-32b:free",
  "openai/gpt-4o-mini",
  "google/gemma-3-27b-it:free",
];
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
      return "Low Organic Share — Copy Blocked";
  }
}

export function buildComparisonSnapshot(
  audit: VouchaAuditResult,
  displayName: string,
): AgentComparisonSnapshot {
  const transferredTokenCount = audit.token_breakdowns.filter(
    (t) => t.transfer_seeded_pnl_usd > 0,
  ).length;
  return {
    walletAddress: audit.wallet_address,
    displayName,
    verdictLabel: humanVerdictLabel(audit.verdict),
    verdict: audit.verdict,
    copyTradeGate: audit.copy_trade_gate,
    realProfitUsd: fmtUsdStrict(audit.organic_realized_pnl_usd),
    reportedProfitUsd: fmtUsdStrict(audit.headline_realized_pnl_usd),
    realProfitShare: fmtPctStrict(audit.organic_profit_ratio),
    medianHoldTime: fmtDurationHuman(audit.median_copy_window_sec),
    transferredTokenCount,
  };
}

function parseJsonSafe<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callOpenAiCompatibleJson<T>(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  labelPrefix: string;
  prompt: string;
  responseSchema: Record<string, unknown>;
  timeoutMs: number;
  temperature: number;
  extraHeaders?: Record<string, string>;
}): Promise<{ data: T | null; model: string | null }> {
  const endpoint = `${params.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const systemPrompt = `Return ONLY a single valid JSON object (no markdown fences, no commentary) matching this schema: ${JSON.stringify(params.responseSchema)}`;

  // Some free-tier models reject response_format: json_object with HTTP 400; retry cleanly without it.
  for (const useResponseFormat of [true, false]) {
    try {
      const payload: Record<string, unknown> = {
        model: params.model,
        temperature: params.temperature,
        max_tokens: 1100,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: params.prompt },
        ],
      };
      if (useResponseFormat) {
        payload.response_format = { type: "json_object" };
      }

      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
          ...(params.extraHeaders ?? {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(params.timeoutMs),
      });

      if (!resp.ok) {
        if (useResponseFormat && resp.status === 400) {
          continue;
        }
        const errSnippet = await resp.text().catch(() => "");
        console.error(
          `[agent-llm] ${params.labelPrefix}:${params.model} HTTP ${resp.status}: ${errSnippet.slice(0, 180)}`,
        );
        return { data: null, model: null };
      }

      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content?.trim();
      if (!rawText) return { data: null, model: null };
      const parsed = parseJsonSafe<T>(rawText);
      if (parsed) {
        return { data: parsed, model: `${params.labelPrefix}:${params.model}` };
      }
      return { data: null, model: null };
    } catch (err) {
      console.error(
        `[agent-llm] ${params.labelPrefix}:${params.model} error:`,
        err instanceof Error ? err.message : String(err),
      );
      return { data: null, model: null };
    }
  }
  return { data: null, model: null };
}

async function callGeminiStructuredJson<T>(params: {
  prompt: string;
  responseSchema: Record<string, unknown>;
  timeoutMs?: number;
  temperature?: number;
}): Promise<{ data: T | null; model: string | null }> {
  const timeoutMs = params.timeoutMs ?? 12_000;
  const temperature = params.temperature ?? 0.15;

  // Primary: OpenRouter (supports OPENROUTER_AGENT_MODELS comma-separated override)
  const orKey = process.env.OPENROUTER_API_KEY?.trim();
  if (orKey) {
    const customOrModels = (process.env.OPENROUTER_AGENT_MODELS?.trim() || "")
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    const orModels = customOrModels.length > 0 ? customOrModels : DEFAULT_OPENROUTER_MODELS;
    for (const model of orModels) {
      const res = await callOpenAiCompatibleJson<T>({
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: orKey,
        model,
        labelPrefix: "openrouter",
        prompt: params.prompt,
        responseSchema: params.responseSchema,
        timeoutMs,
        temperature,
        extraHeaders: {
          "HTTP-Referer": "https://voucha.incepture.dev",
          "X-Title": "Voucha Agent",
        },
      });
      if (res.data) return res;
    }
  }

  // Secondary: Optional OpenAI / Groq / Together OpenAI-compatible endpoint
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (openAiKey) {
    const baseUrl = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
    const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
    const res = await callOpenAiCompatibleJson<T>({
      baseUrl,
      apiKey: openAiKey,
      model,
      labelPrefix: "openai",
      prompt: params.prompt,
      responseSchema: params.responseSchema,
      timeoutMs,
      temperature,
    });
    if (res.data) return res;
  }

  // Last-resort fallback: Google AI Studio only if no OpenRouter/OpenAI key succeeded
  const geminiKey = (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY)?.trim();
  if (geminiKey && process.env.DISABLE_GEMINI_API !== "true") {
    for (const model of GEMINI_MODELS) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: params.prompt }] }],
              generationConfig: {
                temperature,
                maxOutputTokens: 1200,
                responseMimeType: "application/json",
                responseSchema: params.responseSchema,
                thinkingConfig: { thinkingBudget: 0 },
              },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!resp.ok) continue;
        const json = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("")
          .trim();
        if (!rawText) continue;
        const parsed = parseJsonSafe<T>(rawText);
        if (parsed) {
          return { data: parsed, model };
        }
      } catch {
        continue;
      }
    }
  }

  return { data: null, model: null };
}

/**
 * Stage 1: Uses Gemini 2.5 Flash (with OpenRouter fallback) and strict JSON schema output,
 * then validates every field server-side before dispatching any CoinGecko API call.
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
        enum: [
          "audit_wallet",
          "wallet_profile",
          "compare_wallets",
          "explain_tokens",
          "deep_dive_flags",
          "prepare_copy_trade",
          "simulate_policy",
        ],
      },
      wallet_address: { type: "STRING", nullable: true },
      trader_name: { type: "STRING", nullable: true },
      compare_wallet_address: { type: "STRING", nullable: true },
      compare_trader_name: { type: "STRING", nullable: true },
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
    "You are Voucha's strict request planner for Solana wallet auditing, trader profiling, side-by-side comparison, and copy-trade gating.",
    "Parse the user's message into the exact JSON schema.",
    "Action selection rules:",
    "- 'wallet_profile': user asks 'who is <trader>', 'tell me about <trader>', or asks about a trader's identity/background/track record.",
    "- 'compare_wallets': user asks to compare two traders/wallets (e.g. 'compare this wallet with Toxic weast', 'Naruza vs Cupsey'). Set compare_trader_name / compare_wallet_address to the second trader.",
    "- 'explain_tokens': user asks about transferred tokens, winning tokens, or specific token PnL.",
    "- 'deep_dive_flags': user asks why a wallet was flagged, blocked, or not classified.",
    "- 'simulate_policy': user asks what happens at a different copy speed (seconds) or SOL size.",
    "- 'prepare_copy_trade': user asks to copy trade or quote a Jupiter swap.",
    "- 'audit_wallet': general wallet verification or raw address lookup.",
    `Featured trader directory (380+ more exist in server registry): ${knownTraders}`,
    params.activeWallet
      ? `Currently active wallet in session: ${params.activeWallet}`
      : "No active wallet yet.",
    `Defaults: trade_amount_sol=${params.defaultMaxSol}, copy_latency_sec=${params.defaultLatencySec}, slippage_bps=${params.defaultSlippageBps}.`,
    `User input: ${params.prompt || params.explicitWallet || ""}`,
  ].join("\n");

  const { data: llmPlan, model } = await callGeminiStructuredJson<{
    action?: AgentActionType;
    wallet_address?: string | null;
    trader_name?: string | null;
    compare_wallet_address?: string | null;
    compare_trader_name?: string | null;
    trade_amount_sol?: number;
    copy_latency_sec?: number;
    slippage_bps?: number;
    focus_question?: string;
    plan_summary?: string;
  }>({
    prompt: llmPrompt,
    responseSchema: plannerSchema,
    timeoutMs: 10_000,
  });

  // Strict server-side extraction & validation before any CoinGecko API call
  const promptText = params.prompt ?? "";
  const lowerPrompt = promptText.toLowerCase();
  const isCompareIntent =
    llmPlan?.action === "compare_wallets" ||
    /\b(compare|versus|vs\.?|against)\b/i.test(lowerPrompt);

  // Collect all candidate wallets from explicitWallet, raw addresses, .sol domains, and dynamic KOL registry
  const discoveredWallets: string[] = [];
  const pushUnique = (addr: string | null | undefined) => {
    if (addr && SOLANA_ADDR_RE.test(addr) && !discoveredWallets.includes(addr)) {
      discoveredWallets.push(addr);
    }
  };

  if (params.explicitWallet?.trim()) {
    const exp = params.explicitWallet.trim();
    if (/\.sol$/i.test(exp)) {
      pushUnique(await resolveSolDomainToAddress(exp));
    } else {
      pushUnique(exp);
    }
  }

  for (const m of promptText.matchAll(SOL_DOMAIN_GLOBAL_RE)) {
    if (m[1]) pushUnique(await resolveSolDomainToAddress(m[1]));
  }
  for (const m of promptText.matchAll(SOLANA_ADDR_GLOBAL_RE)) {
    pushUnique(m[0]);
  }

  const kolMatches = await lookupAllKolsInQuery(
    `${promptText} ${llmPlan?.trader_name ?? ""} ${llmPlan?.compare_trader_name ?? ""}`,
    3,
  );
  for (const k of kolMatches) {
    pushUnique(k.walletAddress);
  }

  if (llmPlan?.wallet_address && SOLANA_ADDR_RE.test(llmPlan.wallet_address)) {
    pushUnique(llmPlan.wallet_address.match(SOLANA_ADDR_RE)?.[0]);
  }
  if (llmPlan?.compare_wallet_address && SOLANA_ADDR_RE.test(llmPlan.compare_wallet_address)) {
    pushUnique(llmPlan.compare_wallet_address.match(SOLANA_ADDR_RE)?.[0]);
  }

  // Auto-probe Bonfida .sol SNS for bare handles (e.g. "who is toly" -> toly.sol)
  const bareCandidates = new Set<string>();
  if (llmPlan?.trader_name) bareCandidates.add(llmPlan.trader_name);
  if (llmPlan?.compare_trader_name) bareCandidates.add(llmPlan.compare_trader_name);
  const nameHintMatch = promptText.match(
    /(?:who\s+is|tell\s+me\s+about|check|audit|lookup|inspect|about)\s+@?([a-z0-9][a-z0-9-_]{1,30})\b/i,
  );
  if (nameHintMatch?.[1]) bareCandidates.add(nameHintMatch[1]);

  const STOP_WORDS = new Set([
    "this", "that", "the", "a", "an", "wallet", "trader", "voucha", "solana",
    "me", "my", "you", "your", "it", "them", "they", "here", "there", "safe",
    "real", "fake", "copy", "best", "top", "good", "bad",
  ]);
  for (const rawCand of bareCandidates) {
    if (discoveredWallets.length >= 2) break;
    const cleanCand = rawCand.trim().toLowerCase().replace(/^@/, "").replace(/\.sol$/i, "");
    if (
      cleanCand.length >= 2 &&
      cleanCand.length <= 30 &&
      /^[a-z0-9][a-z0-9-_]*$/.test(cleanCand) &&
      !STOP_WORDS.has(cleanCand)
    ) {
      const snsAddr = await resolveSolDomainToAddress(`${cleanCand}.sol`);
      if (snsAddr) pushUnique(snsAddr);
    }
  }

  let resolvedWallet: string | null = null;
  let compareWalletAddress: string | null = null;

  if (isCompareIntent) {
    if (discoveredWallets.length >= 2) {
      resolvedWallet = discoveredWallets[0];
      compareWalletAddress = discoveredWallets[1];
    } else if (
      discoveredWallets.length === 1 &&
      params.activeWallet &&
      SOLANA_ADDR_RE.test(params.activeWallet) &&
      discoveredWallets[0] !== params.activeWallet.trim()
    ) {
      resolvedWallet = params.activeWallet.trim();
      compareWalletAddress = discoveredWallets[0];
    } else {
      resolvedWallet = discoveredWallets[0] ?? (params.activeWallet?.trim() || null);
    }
  } else {
    resolvedWallet = discoveredWallets[0] ?? (params.activeWallet?.trim() || null);
  }

  // Fallback regex for SOL amount and copy latency in case LLM fell back
  const solMatch = promptText.match(/(\d+(?:\.\d+)?)\s*sol\b/i);
  const latMatch = promptText.match(/(\d+)\s*(?:s|sec|seconds?)\b/i);

  const rawSol = Number(
    llmPlan?.trade_amount_sol ?? (solMatch ? Number(solMatch[1]) : params.defaultMaxSol),
  );
  const tradeAmountSol = Number.isFinite(rawSol)
    ? Math.min(0.05, Math.max(0.001, rawSol))
    : params.defaultMaxSol;

  const rawLat = Math.round(
    Number(
      llmPlan?.copy_latency_sec ?? (latMatch ? Number(latMatch[1]) : params.defaultLatencySec),
    ),
  );
  const copyLatencySec = Number.isFinite(rawLat)
    ? Math.min(60, Math.max(1, rawLat))
    : params.defaultLatencySec;

  const rawSlip = Math.round(Number(llmPlan?.slippage_bps ?? params.defaultSlippageBps));
  const slippageBps = Number.isFinite(rawSlip)
    ? Math.min(500, Math.max(10, rawSlip))
    : params.defaultSlippageBps;

  const validActions: AgentActionType[] = [
    "audit_wallet",
    "wallet_profile",
    "compare_wallets",
    "explain_tokens",
    "deep_dive_flags",
    "prepare_copy_trade",
    "simulate_policy",
  ];

  let action: AgentActionType =
    llmPlan?.action && validActions.includes(llmPlan.action) ? llmPlan.action : "audit_wallet";
  if (isCompareIntent && compareWalletAddress) {
    action = "compare_wallets";
  } else if (action === "audit_wallet") {
    if (/^\s*(who\s+is|tell\s+me\s+about|what\s+is)\b/i.test(lowerPrompt)) {
      action = "wallet_profile";
    } else if (/\b(transfer|transferred|tokens?|winners?|seeded)\b/i.test(lowerPrompt)) {
      action = "explain_tokens";
    } else if (/\b(why|flag|blocked|refuse|classified)\b/i.test(lowerPrompt)) {
      action = "deep_dive_flags";
    } else if (/\b(simulate|what if|speed|latency)\b/i.test(lowerPrompt)) {
      action = "simulate_policy";
    }
  }

  return {
    action,
    walletAddress: resolvedWallet,
    traderName: llmPlan?.trader_name ?? kolMatches[0]?.handle ?? null,
    compareWalletAddress,
    compareTraderName: llmPlan?.compare_trader_name ?? kolMatches[1]?.handle ?? null,
    tradeAmountSol,
    copyLatencySec,
    slippageBps,
    focusQuestion:
      llmPlan?.focus_question?.trim() || promptText || "Check if this wallet is safe to copy.",
    planSummary:
      llmPlan?.plan_summary?.trim() ||
      "Verifying realized profit provenance, transfer history, and copy-window speed on Solana.",
    plannerModel: model ?? "schema-validator",
  };
}

function pickDifferentComparisonTarget(activeWallet: string, activeDisplayName: string): string {
  const lowerActive = activeDisplayName.toLowerCase();
  const candidates = ["Toxic weast", "Naruza", "Cupsey", "Orangie", "Cented"];
  for (const name of candidates) {
    const preset = SHOWCASE_PRESETS.find((p) => p.label.toLowerCase() === name.toLowerCase());
    if (
      name.toLowerCase() !== lowerActive &&
      (!preset || preset.walletAddress !== activeWallet)
    ) {
      return name;
    }
  }
  return "Cupsey";
}

function humanizeFlagCode(code: string): string {
  switch (code) {
    case "TRANSFER_SEEDED_EXIT":
      return "Sold tokens received via free transfers rather than DEX buys";
    case "WASH_LOOP_DETECTED":
      return "Detected rapid back-and-forth wash swaps";
    case "ANOMALOUS_TRADES_DETECTED":
      return "Flagged irregular or anomalous swap legs";
    case "SUB_COPY_WINDOW_HOLD":
      return "Median hold time is shorter than your copy-trade reaction speed";
    case "INSUFFICIENT_DEX_ACTIVITY":
      return "Too few recent Solana DEX trades to verify profitability";
    default:
      return code.toLowerCase().replace(/_/g, " ");
  }
}

/**
 * Stage 2: Produces a clean, human-readable Agent Reasoning Summary, Logic Trace, and Follow-Up Actions
 * strictly grounded in verified CoinGecko + Jupiter figures and directly answering the user's question.
 */
export async function synthesizeAgentReasoning(params: {
  audit: VouchaAuditResult;
  identity: SolanaIdentity;
  plan: AgentExecutionPlan;
  jupiterQuote: AgentJupiterQuote | null;
  comparison?: {
    audit: VouchaAuditResult;
    identity: SolanaIdentity;
  } | null;
}): Promise<AgentReasoningOutput> {
  const { audit, identity, plan, jupiterQuote, comparison } = params;
  const displayName = identity.displayName;
  const seededTokens = audit.token_breakdowns
    .filter((t) => t.transfer_seeded_pnl_usd > 0)
    .sort((a, b) => b.transfer_seeded_pnl_usd - a.transfer_seeded_pnl_usd);
  const organicTokens = audit.token_breakdowns
    .filter((t) => t.organic_realized_pnl_usd > 0)
    .sort((a, b) => b.organic_realized_pnl_usd - a.organic_realized_pnl_usd);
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
      sourceLabel: comparison
        ? "Side-by-Side Comparison"
        : audit.copy_trade_gate === "ALLOW"
          ? "Jupiter Routing"
          : "Policy Guardrail",
      title: comparison
        ? `Compared ${displayName} Against ${comparison.identity.displayName}`
        : audit.copy_trade_gate === "ALLOW"
          ? "Cleared Copy Policy & Priced Bounded Route"
          : "Blocked Automated Copy Execution",
      status: comparison
        ? "ok"
        : audit.copy_trade_gate === "ALLOW"
          ? "ok"
          : "blocked",
      detail: comparison
        ? `${displayName}: ${fmtPctStrict(audit.organic_profit_ratio)} real profit (${fmtUsdStrict(audit.organic_realized_pnl_usd)}, ${fmtDurationHuman(audit.median_copy_window_sec)} hold) vs ${comparison.identity.displayName}: ${fmtPctStrict(comparison.audit.organic_profit_ratio)} real profit (${fmtUsdStrict(comparison.audit.organic_realized_pnl_usd)}, ${fmtDurationHuman(comparison.audit.median_copy_window_sec)} hold).`
        : audit.copy_trade_gate === "ALLOW" && jupiterQuote
          ? `Prepared a bounded ${jupiterQuote.boundedSol} SOL swap quote for ${jupiterQuote.outAmountUi} ${jupiterQuote.outputSymbol} with ${jupiterQuote.priceImpactLabel} price impact across ${jupiterQuote.routeCount} route${jupiterQuote.routeCount === 1 ? "" : "s"}.`
          : audit.copy_trade_gate === "ALLOW"
            ? `Approved for bounded execution up to ${plan.tradeAmountSol} SOL.`
            : "Execution blocked before routing with zero SOL risked.",
    },
  ];

  const compareTarget = pickDifferentComparisonTarget(audit.wallet_address, displayName);
  const totalTransferredUsd = seededTokens.reduce((sum, t) => sum + t.transfer_seeded_pnl_usd, 0);

  const cleanFallbackSummary = (() => {
    if (comparison) {
      const otherName = comparison.identity.displayName;
      const otherAudit = comparison.audit;
      return `${displayName} holds ${fmtPctStrict(audit.organic_profit_ratio)} verified organic profit (${fmtUsdStrict(audit.organic_realized_pnl_usd)}, ${fmtDurationHuman(audit.median_copy_window_sec)} median hold, ${humanVerdictLabel(audit.verdict)}) compared to ${otherName} at ${fmtPctStrict(otherAudit.organic_profit_ratio)} (${fmtUsdStrict(otherAudit.organic_realized_pnl_usd)}, ${fmtDurationHuman(otherAudit.median_copy_window_sec)} hold, ${humanVerdictLabel(otherAudit.verdict)}).`;
    }
    if (plan.action === "wallet_profile") {
      return `${displayName} is a ${identity.attributionSource.toLowerCase()} Solana trader tracked by Voucha with ${fmtUsdStrict(audit.organic_realized_pnl_usd)} in verified organic profit out of ${fmtUsdStrict(audit.headline_realized_pnl_usd)} reported (${fmtPctStrict(audit.organic_profit_ratio)} real profit share). With a ${fmtDurationHuman(audit.median_copy_window_sec)} median hold time, this wallet currently rates ${humanVerdictLabel(audit.verdict)}.`;
    }
    if (plan.action === "explain_tokens" && seededTokens.length > 0) {
      const topList = seededTokens
        .slice(0, 3)
        .map((t) => `${t.symbol} (${fmtUsdStrict(t.transfer_seeded_pnl_usd)})`)
        .join(", ");
      return `Voucha excluded ${fmtUsdStrict(totalTransferredUsd)} in transfer-seeded gains across ${seededTokens.length} tokens for ${displayName}, led by ${topList}. Even after stripping those transferred positions, ${fmtUsdStrict(audit.organic_realized_pnl_usd)} came from genuine open-market DEX buys.`;
    }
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
          `Compare this wallet with ${compareTarget}`,
        ]
      : audit.verdict === "INSUFFICIENT_ACTIVITY"
        ? [
            `Compare this wallet with ${compareTarget}`,
            "Check Cupsey at 5s speed",
            "Why wasn't this wallet classified?",
          ]
        : [
            "Why was this wallet blocked from copying?",
            "Which tokens drove the unverified profit?",
            `Compare this wallet with ${compareTarget}`,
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
    requested_action: plan.action,
    trader_profile: {
      name: displayName,
      attribution: identity.attributionSource,
      sns_domain: identity.snsDomain,
      kol_handle: identity.kolHandle,
    },
    verdict_label: humanVerdictLabel(audit.verdict),
    action_taken: audit.copy_trade_gate === "ALLOW" ? "Allowed" : "Blocked",
    reported_profit: fmtUsdStrict(audit.headline_realized_pnl_usd),
    real_profit: fmtUsdStrict(audit.organic_realized_pnl_usd),
    real_profit_share: fmtPctStrict(audit.organic_profit_ratio),
    median_hold_time: fmtDurationHuman(audit.median_copy_window_sec),
    minimum_required_hold: `${audit.required_min_copy_window_sec}s`,
    copy_speed_setting: `${plan.copyLatencySec}s`,
    transferred_token_count: seededTokens.length,
    total_transferred_profit_excluded: fmtUsdStrict(totalTransferredUsd),
    top_transferred_tokens: seededTokens.slice(0, 5).map((t) => ({
      symbol: t.symbol,
      excluded_profit: fmtUsdStrict(t.transfer_seeded_pnl_usd),
    })),
    top_organic_tokens: organicTokens.slice(0, 5).map((t) => ({
      symbol: t.symbol,
      real_profit: fmtUsdStrict(t.organic_realized_pnl_usd),
    })),
    detected_flags: Array.from(new Set(audit.flags.map((f) => humanizeFlagCode(f.code)))),
    jupiter_route_summary: jupiterQuote
      ? `${jupiterQuote.boundedSol} SOL for ${jupiterQuote.outAmountUi} ${jupiterQuote.outputSymbol} with ${jupiterQuote.priceImpactLabel} price impact`
      : "none",
    comparison_trader: comparison
      ? buildComparisonSnapshot(comparison.audit, comparison.identity.displayName)
      : null,
  };

  const synthPrompt = [
    "You are Voucha, an autonomous Solana copy-trade veracity agent.",
    "Write a natural, insightful 2 to 4 sentence answer that directly addresses `user_question` using ONLY the verified facts below.",
    "Tailor your answer to `user_question` and `requested_action`:",
    "- If `requested_action` is `wallet_profile` (e.g. 'who is naruza', 'who is toly'), introduce who this Solana wallet is (mentioning its `.sol` domain or public KOL attribution), highlight their biggest real winning tokens from `top_organic_tokens` (and note any stripped transfer-seeded tokens if relevant), characterize their hold style (patient swing trader vs rapid sniper), and give a clear copy-trade recommendation.",
    "- If `requested_action` is `compare_wallets` and `comparison_trader` is present, directly compare both traders' real profit, organic share, hold times, and verdicts, and state clearly which trader is stronger or safer to copy.",
    "- If `requested_action` is `explain_tokens`, name the actual tokens from `top_transferred_tokens` or `top_organic_tokens` with their exact formatted dollar values.",
    "- If `requested_action` is `deep_dive_flags` or `simulate_policy`, directly explain the flags or how the copy speed / SOL size affects eligibility.",
    "STRICT FORMATTING RULES:",
    "- Never include raw variable names, snake_case identifiers, ALL_CAPS enum codes (like VERIFIED_COPYABLE or ORPR), or parentheses crammed with stats.",
    "- Never invent facts outside `verifiedFacts`, and use the exact pre-formatted dollar and percentage strings given.",
    `- Provide 3 short, specific follow-up prompts (under 55 chars each). NEVER suggest comparing ${displayName} with ${displayName} itself; if suggesting a comparison, use ${compareTarget}.`,
    `Verified facts: ${JSON.stringify(verifiedFacts)}`,
  ].join("\n");

  const { data: llmOut, model } = await callGeminiStructuredJson<{
    summary?: string;
    suggested_followups?: string[];
  }>({
    prompt: synthPrompt,
    responseSchema: reasoningSchema,
    timeoutMs: 12_000,
    temperature: 0.35,
  });

  const cleanSummary =
    llmOut?.summary &&
    llmOut.summary.trim().length >= 30 &&
    !/[A-Z]{4,}_[A-Z]{3,}/.test(llmOut.summary)
      ? llmOut.summary.trim().replace(/\s+/g, " ")
      : cleanFallbackSummary;

  const rawFollowups =
    Array.isArray(llmOut?.suggested_followups) && llmOut.suggested_followups.length >= 2
      ? llmOut.suggested_followups
          .map((s) => s.trim())
          .filter(
            (s) =>
              s.length > 4 &&
              !(
                /\bcompare\b/i.test(s) &&
                s.toLowerCase().includes(displayName.toLowerCase())
              ),
          )
      : [];

  const followups =
    rawFollowups.length >= 2 ? rawFollowups.slice(0, 3) : defaultFollowups;

  return {
    summary: cleanSummary,
    logicSteps: baselineSteps,
    suggestedFollowups: followups,
    reasoningModel: model ?? "grounded-fallback",
  };
}

/**
 * Handles conversational questions or unresolved trader names without returning a blunt 400 error.
 */
export async function answerGeneralAgentQuestion(params: {
  prompt: string;
  kolRegistryCount: number;
}): Promise<{
  answer: string;
  suggestedFollowups: string[];
  model: string;
}> {
  const schema = {
    type: "OBJECT",
    properties: {
      answer: { type: "STRING" },
      suggested_followups: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
    },
    required: ["answer", "suggested_followups"],
  };

  const llmPrompt = [
    "You are Voucha, an autonomous Solana smart-money veracity and copy-trade agent powered by CoinGecko API.",
    `You currently index ${params.kolRegistryCount} attributed Solana KOL wallets plus live Bonfida .sol SNS domain resolution, Solana DEX realized PnL + transfer provenance auditing, bounded Jupiter swap routing (capped at 0.05 SOL), screenshot PnL verification, and 24/7 Telegram watchlist alerts (@thevouchabot).`,
    "The user sent a message that did not match a tracked Solana wallet address or .sol domain.",
    "Answer their question naturally and helpfully in 2 to 3 concise sentences:",
    "- If they asked about a specific person or handle (e.g. 'who is X'), answer briefly if they are a well-known Solana/crypto figure while clearly stating that you didn't find a linked Solana wallet for them in your registry or on .sol SNS, and invite them to paste a wallet address or .sol domain to audit.",
    "- If they asked what you do, how Voucha works, or said hello, explain concisely what you can check and act on.",
    "- Never fabricate wallet addresses or fake PnL numbers.",
    "- Provide 3 short clickable follow-up prompts (under 50 chars each) using real examples like Naruza, toly.sol, Cupsey, or Toxic weast.",
    `User message: ${params.prompt}`,
  ].join("\n");

  const { data, model } = await callGeminiStructuredJson<{
    answer?: string;
    suggested_followups?: string[];
  }>({
    prompt: llmPrompt,
    responseSchema: schema,
    timeoutMs: 10_000,
    temperature: 0.35,
  });

  const fallbackAnswer =
    `I couldn't match a Solana wallet address or .sol domain for "${params.prompt.slice(0, 60)}" across my ${params.kolRegistryCount} tracked KOL wallets and Bonfida SNS. Paste any Solana address, .sol domain (like toly.sol), or trader name (like Naruza, Cupsey, or Toxic weast) and I'll audit their real DEX profit and copyability live via CoinGecko API.`;

  const followups =
    Array.isArray(data?.suggested_followups) && data.suggested_followups.length >= 2
      ? data.suggested_followups.slice(0, 3).map((s) => s.trim()).filter(Boolean)
      : [
          "Who is Naruza?",
          "Audit toly.sol",
          "Compare Naruza with Toxic weast",
        ];

  return {
    answer: data?.answer?.trim() || fallbackAnswer,
    suggestedFollowups: followups,
    model: model ?? "grounded-fallback",
  };
}
