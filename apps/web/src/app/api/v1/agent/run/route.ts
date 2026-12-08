import { NextRequest, NextResponse } from "next/server";
import { resolveSolanaIdentity, type VouchaAuditResult } from "@voucha/core";
import { formatGroundedForensicReport } from "@voucha/mcp";
import {
  deriveVouchaVerdictPda,
  encodeSolanaMemoReceipt,
  USDC_MINTS,
} from "@voucha/solana";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { SHOWCASE_PRESETS } from "@/lib/presets";
import { resolveWalletAudit } from "@/lib/showcase";

export interface AgentTraceStep {
  id: string;
  tool: string;
  label: string;
  status: "ok" | "warn" | "blocked";
  detail: string;
}

export interface AgentJupiterQuote {
  requestedSol: number;
  boundedSol: number;
  outputSymbol: string;
  outAmountUi: string;
  slippageBps: number;
  priceImpactPct: string;
  routeCount: number;
}

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MAINNET = USDC_MINTS["solana-mainnet"];
const SOLANA_ADDR_RE = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;

function parseAgentIntent(prompt: string, fallbackWallet?: string, fallbackLatency = 5, fallbackMaxSol = 0.05): {
  wallet: string | null;
  latencySec: number;
  requestedSol: number;
} {
  let wallet = fallbackWallet?.trim() || null;
  if (!wallet && prompt) {
    const addrMatch = prompt.match(SOLANA_ADDR_RE);
    if (addrMatch) {
      wallet = addrMatch[0];
    } else {
      const lower = prompt.toLowerCase();
      const matchedPreset = SHOWCASE_PRESETS.find((p) =>
        lower.includes(p.label.toLowerCase()),
      );
      if (matchedPreset) {
        wallet = matchedPreset.walletAddress;
      }
    }
  }

  let latencySec = fallbackLatency;
  const latMatch = prompt.match(/(\d+)\s*(?:s|sec|seconds?)\b/i);
  if (latMatch) {
    const parsed = Number(latMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 60) {
      latencySec = parsed;
    }
  }

  let requestedSol = fallbackMaxSol;
  const solMatch = prompt.match(/(\d+(?:\.\d+)?)\s*sol\b/i);
  if (solMatch) {
    const parsed = Number(solMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      requestedSol = parsed;
    }
  }

  return { wallet, latencySec, requestedSol };
}

async function fetchLiveBoundedJupiterQuote(
  requestedSol: number,
  maxSolCap = 0.05,
  slippageBps = 150,
): Promise<AgentJupiterQuote | null> {
  const boundedSol = Math.min(Math.max(0.001, requestedSol), maxSolCap);
  const lamports = Math.round(boundedSol * 1e9);
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MAINNET}&amount=${lamports}&slippageBps=${slippageBps}`;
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
    return {
      requestedSol,
      boundedSol,
      outputSymbol: "USDC",
      outAmountUi: (outAtomic / 1e6).toFixed(4),
      slippageBps: data.slippageBps ?? slippageBps,
      priceImpactPct: data.priceImpactPct ?? "0",
      routeCount: Array.isArray(data.routePlan) ? data.routePlan.length : 1,
    };
  } catch {
    return null;
  }
}

function buildDeterministicMemo(
  audit: VouchaAuditResult,
  displayName: string,
  quote: AgentJupiterQuote | null,
): string {
  const orpr = (audit.organic_profit_ratio * 100).toFixed(1);
  const realUsd = `$${audit.organic_realized_pnl_usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const reportedUsd = `$${audit.headline_realized_pnl_usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const hold =
    audit.median_copy_window_sec !== null
      ? `${audit.median_copy_window_sec}s median hold`
      : "insufficient paired trade hold history";

  if (audit.verdict === "VERIFIED_COPYABLE") {
    const quoteClause = quote
      ? ` Policy gate ALLOWED execution and fetched a live bounded Jupiter route (${quote.boundedSol} SOL → ${quote.outAmountUi} ${quote.outputSymbol}, ${quote.priceImpactPct}% impact).`
      : " Policy gate ALLOWED copy-trade execution within configured SOL and slippage caps.";
    return `${displayName} passed both provenance and copy-window gates with ${realUsd} verified organic profit out of ${reportedUsd} reported (${orpr}% ORPR, ${hold}).${quoteClause}`;
  }
  if (audit.verdict === "INSUFFICIENT_ACTIVITY") {
    return `${displayName} is classified as NEUTRAL (not enough recent Solana DEX activity: ${reportedUsd} reported across ${audit.token_breakdowns.length} tokens). Policy gate withheld automated mirroring (0 SOL risked) until verifiable trading history exists.`;
  }
  if (audit.verdict === "ORGANIC_BUT_UNCOPYABLE") {
    return `${displayName} generated ${realUsd} in organic DEX profits (${orpr}% ORPR), but its ${hold} is below the required ${audit.required_min_copy_window_sec}s copy window. Policy gate BLOCKED mirroring (0 SOL risked) to avoid sniper exit-liquidity losses.`;
  }
  if (audit.verdict === "MIXED_PROVENANCE") {
    return `${displayName} shows mixed provenance: only ${realUsd} of ${reportedUsd} reported profit (${orpr}% ORPR) came from verifiable DEX buys. Policy gate BLOCKED automated copying (0 SOL risked) and anchored the refusal receipt to Merkle root ${audit.evidence_merkle_root.slice(0, 14)}….`;
  }
  return `${displayName} failed provenance verification with only ${orpr}% organic profit (${realUsd} real vs. ${reportedUsd} reported). Policy gate BLOCKED execution (0 SOL risked) and anchored the verifiable refusal proof to Merkle root ${audit.evidence_merkle_root.slice(0, 14)}….`;
}

async function generateGroundedAiMemo(
  audit: VouchaAuditResult,
  displayName: string,
  quote: AgentJupiterQuote | null,
  prompt: string,
): Promise<{ memo: string; generator: "gemini" | "deterministic" }> {
  const fallback = buildDeterministicMemo(audit, displayName, quote);
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { memo: fallback, generator: "deterministic" };

  const facts = {
    user_prompt: prompt || `Evaluate ${audit.wallet_address}`,
    trader: displayName,
    verdict: audit.verdict,
    copy_trade_gate: audit.copy_trade_gate,
    reported_pnl_usd: audit.headline_realized_pnl_usd,
    organic_pnl_usd: audit.organic_realized_pnl_usd,
    organic_profit_ratio_pct: Number((audit.organic_profit_ratio * 100).toFixed(1)),
    median_copy_window_sec: audit.median_copy_window_sec,
    required_min_copy_window_sec: audit.required_min_copy_window_sec,
    unique_flags: Array.from(new Set(audit.flags.map((f) => f.code))),
    jupiter_quote: quote,
    merkle_root_prefix: audit.evidence_merkle_root.slice(0, 16),
  };

  const instruction = [
    "You are Voucha, an autonomous Solana copy-trade veracity agent.",
    "Write a crisp, grounded 2-sentence decision memo answering the user's request.",
    "STRICT RULE: Use ONLY the exact numbers and facts in the JSON below—never invent figures or claims.",
    "State the exact ALLOW/BLOCK/NEUTRAL action taken and why.",
    `Verified facts JSON: ${JSON.stringify(facts)}`,
  ].join("\n");

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemma-4-26b-a4b-it:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: instruction }] }],
          generationConfig: { maxOutputTokens: 180, temperature: 0.15 },
        }),
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (!resp.ok) return { memo: fallback, generator: "deterministic" };
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (text && text.length >= 30 && text.length <= 650) {
      return { memo: text.replace(/\s+/g, " "), generator: "gemini" };
    }
  } catch {
    // fall back cleanly to deterministic memo
  }
  return { memo: fallback, generator: "deterministic" };
}

export async function POST(request: NextRequest) {
  let body: {
    prompt?: string;
    walletAddress?: string;
    latencySec?: number;
    maxSol?: number;
    slippageBps?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const prompt = (body.prompt ?? "").trim();
  const { wallet, latencySec, requestedSol } = parseAgentIntent(
    prompt,
    body.walletAddress,
    body.latencySec ?? 5,
    body.maxSol ?? 0.05,
  );

  if (!wallet || wallet.length < 32 || wallet.length > 64) {
    return NextResponse.json(
      {
        error:
          "Include a Solana wallet address or a known trader name (e.g. Naruza, Cupsey, Oracle Dev) in your agent request.",
      },
      { status: 400 },
    );
  }

  try {
    const { audit, mode } = await resolveWalletAudit(wallet, latencySec);
    const identity = await resolveSolanaIdentity(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);

    const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);
    const groundedReport = formatGroundedForensicReport(audit);

    let verdictPda: string | null = null;
    try {
      const [pda] = deriveVouchaVerdictPda(wallet);
      verdictPda = pda.toBase58();
    } catch {
      verdictPda = null;
    }

    const jupiterQuote =
      audit.copy_trade_gate === "ALLOW"
        ? await fetchLiveBoundedJupiterQuote(
            requestedSol,
            Math.min(0.05, body.maxSol ?? 0.05),
            body.slippageBps ?? 150,
          )
        : null;

    const seededTokens = audit.token_breakdowns.filter((t) => t.transfer_seeded_pnl_usd > 0).length;
    const hasWash = audit.flags.some(
      (f) => f.code === "WASH_LOOP_DETECTED" || f.code === "ANOMALOUS_TRADES_DETECTED",
    );

    const agentTrace: AgentTraceStep[] = [
      {
        id: "balances_pnl",
        tool: "coingecko_wallet_pnl",
        label: "Fetch Balances & Realized PnL",
        status: "ok",
        detail: `${audit.token_breakdowns.length} tokens scanned · $${audit.headline_realized_pnl_usd.toLocaleString("en-US", { maximumFractionDigits: 2 })} reported (${audit.api_calls_made} CoinGecko calls)`,
      },
      {
        id: "transfer_provenance",
        tool: "coingecko_spl_transfers",
        label: "Reconcile SPL Transfers & Curve PDAs",
        status: seededTokens > 0 ? "warn" : "ok",
        detail:
          seededTokens > 0
            ? `Isolated transfer-seeded supply across ${seededTokens} token(s); excluded curve PDAs`
            : "All profitable sells backed by organic DEX buys",
      },
      {
        id: "wash_anomalous",
        tool: "coingecko_wallet_trades",
        label: "Inspect Anomalous & Wash Swaps",
        status: hasWash ? "warn" : "ok",
        detail: hasWash
          ? "Flagged anomalous/rapid swap legs deducted from organic profit"
          : "No wash loops or anomalous swap legs detected",
      },
      {
        id: "dual_gate",
        tool: "voucha_dual_gate",
        label: "Evaluate ORPR & Copy-Window Latency",
        status:
          audit.verdict === "VERIFIED_COPYABLE"
            ? "ok"
            : audit.verdict === "INSUFFICIENT_ACTIVITY" || audit.verdict === "MIXED_PROVENANCE"
              ? "warn"
              : "blocked",
        detail: `ORPR ${(audit.organic_profit_ratio * 100).toFixed(1)}% · Hold ${audit.median_copy_window_sec !== null ? `${audit.median_copy_window_sec}s` : "N/A"} (min ${audit.required_min_copy_window_sec}s) → ${audit.verdict}`,
      },
      {
        id: "policy_action",
        tool: audit.copy_trade_gate === "ALLOW" ? "jupiter_bounded_quote" : "voucha_policy_block",
        label: audit.copy_trade_gate === "ALLOW" ? "Allow & Fetch Bounded Jupiter Quote" : "Enforce Policy Gate (Block Trade)",
        status: audit.copy_trade_gate === "ALLOW" ? "ok" : "blocked",
        detail:
          audit.copy_trade_gate === "ALLOW" && jupiterQuote
            ? `ALLOW · Capped ${requestedSol} SOL → ${jupiterQuote.boundedSol} SOL (${jupiterQuote.outAmountUi} USDC, ${jupiterQuote.priceImpactPct}% impact)`
            : audit.copy_trade_gate === "ALLOW"
              ? `ALLOW · Cleared for bounded copy execution (<= 0.05 SOL cap)`
              : `BLOCK · 0 SOL risked · Refusal anchored to ${audit.evidence_merkle_root.slice(0, 14)}…`,
      },
    ];

    const { memo: agentMemo, generator: memoGenerator } = await generateGroundedAiMemo(
      audit,
      identity.displayName,
      jupiterQuote,
      prompt,
    );

    return NextResponse.json(
      {
        mode,
        paymentMode: "free_tier",
        identity,
        verdictPda,
        audit,
        memoReceipt: memoText,
        receiptHash,
        groundedReport,
        agentTrace,
        agentMemo,
        memoGenerator,
        jupiterQuote,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
