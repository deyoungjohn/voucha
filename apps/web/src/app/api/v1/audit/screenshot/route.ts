import { NextRequest, NextResponse } from "next/server";
import {
  reconcileScreenshotClaim,
  resolveSolanaIdentity,
  type ExtractedScreenshotClaim,
} from "@voucha/core";
import { recordLeaderboardAudit } from "@/lib/leaderboard";
import { resolveWalletAudit } from "@/lib/showcase";

interface ScreenshotAuditRequest {
  imageBase64?: string;
  mimeType?: string;
  walletAddress?: string;
  claimOverride?: Partial<ExtractedScreenshotClaim>;
}

const EXTRACTION_PROMPT = [
  "Extract the trading PnL card fields from this Solana trading screenshot as strict JSON only (no markdown, no explanation).",
  "If PnL is shown only in SOL, estimate USD at $180/SOL or set claimed_pnl_usd to the displayed dollar amount.",
  "Return a single JSON object with keys:",
  "platform_detected ('Axiom'|'Photon'|'BullX'|'Trojan'|'GMGN'|'fomo.family'|'Unknown'),",
  "token_symbol (string like '$BONK'), token_mint_if_visible (string or null),",
  "claimed_pnl_usd (number), claimed_roi_pct (number or null),",
  "claimed_bought_usd (number or null), claimed_sold_usd (number or null),",
  "wallet_or_handle_if_visible (string or null), has_pnl_claim (boolean — true ONLY if the image explicitly shows a trading profit/loss or ROI claim; false for wallet-only screenshots, charts, or non-PnL images), extraction_confidence (0..1 number).",
].join(" ");

// Live-verified Google AI Studio + multi-provider OpenRouter free vision chain
const DEFAULT_GOOGLE_MODELS = [
  "gemma-4-26b-a4b-it",
  "gemma-4-31b-it",
  "gemini-3-flash-preview",
];

const DEFAULT_OPENROUTER_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "google/gemma-4-26b-a4b-it:free",
  "google/gemma-4-31b-it:free",
];

const PER_MODEL_TIMEOUT_MS = 9_000;

function parseJsonClaim(rawText: string): ExtractedScreenshotClaim | null {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      stripped.slice(firstBrace, lastBrace + 1),
    ) as Partial<ExtractedScreenshotClaim>;
    return {
      platform_detected: parsed.platform_detected ?? "Unknown",
      token_symbol: parsed.token_symbol ?? "$UNKNOWN",
      token_mint_if_visible: parsed.token_mint_if_visible ?? null,
      claimed_pnl_usd: Number(parsed.claimed_pnl_usd ?? 0),
      claimed_roi_pct:
        parsed.claimed_roi_pct !== undefined && parsed.claimed_roi_pct !== null
          ? Number(parsed.claimed_roi_pct)
          : null,
      claimed_bought_usd:
        parsed.claimed_bought_usd !== undefined && parsed.claimed_bought_usd !== null
          ? Number(parsed.claimed_bought_usd)
          : null,
      claimed_sold_usd:
        parsed.claimed_sold_usd !== undefined && parsed.claimed_sold_usd !== null
          ? Number(parsed.claimed_sold_usd)
          : null,
      wallet_or_handle_if_visible: parsed.wallet_or_handle_if_visible ?? null,
      extraction_confidence: Number(parsed.extraction_confidence ?? 0.85),
      ...(typeof (parsed as { has_pnl_claim?: unknown }).has_pnl_claim === "boolean"
        ? { has_pnl_claim: (parsed as { has_pnl_claim: boolean }).has_pnl_claim }
        : {}),
    } as ExtractedScreenshotClaim & { has_pnl_claim?: boolean };
  } catch {
    return null;
  }
}

async function extractWithGoogleModel(
  model: string,
  cleanBase64: string,
  mimeType: string,
  apiKey: string,
): Promise<{ claim: ExtractedScreenshotClaim | null; error?: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const isGemma = model.toLowerCase().startsWith("gemma");

  const payload: Record<string, unknown> = {
    contents: [
      {
        parts: [
          { inline_data: { mime_type: mimeType, data: cleanBase64 } },
          { text: EXTRACTION_PROMPT },
        ],
      },
    ],
    generationConfig: isGemma
      ? { maxOutputTokens: 1024, temperature: 0.1 }
      : { maxOutputTokens: 1024, temperature: 0.1, responseMimeType: "application/json" },
  };

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return { claim: null, error: `HTTP ${resp.status}` };
    }
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("\n");
    if (!rawText) return { claim: null, error: "empty response" };
    const claim = parseJsonClaim(rawText);
    return claim ? { claim } : { claim: null, error: "invalid json" };
  } catch (err) {
    return { claim: null, error: (err as Error).name === "TimeoutError" ? "timeout" : "network" };
  }
}

async function extractWithOpenRouterModel(
  model: string,
  dataUrl: string,
  apiKey: string,
): Promise<{ claim: ExtractedScreenshotClaim | null; error?: string }> {
  try {
    const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://voucha.incepture.dev",
        "X-Title": "Voucha",
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: dataUrl } },
              { type: "text", text: EXTRACTION_PROMPT },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return { claim: null, error: `HTTP ${resp.status}` };
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content;
    if (!rawText) return { claim: null, error: "empty response" };
    const claim = parseJsonClaim(rawText);
    return claim ? { claim } : { claim: null, error: "invalid json" };
  } catch (err) {
    return { claim: null, error: (err as Error).name === "TimeoutError" ? "timeout" : "network" };
  }
}

async function raceProviders(
  tasks: Array<{ label: string; run: () => Promise<{ claim: ExtractedScreenshotClaim | null; error?: string }> }>,
  attempts: string[],
): Promise<{ claim: ExtractedScreenshotClaim; provider: string } | null> {
  if (tasks.length === 0) return null;
  try {
    return await Promise.any(
      tasks.map(async (t) => {
        const res = await t.run();
        if (res.claim) {
          return { claim: res.claim, provider: t.label };
        }
        attempts.push(`${t.label}(${res.error ?? "fail"})`);
        throw new Error(res.error ?? "fail");
      }),
    );
  } catch {
    return null;
  }
}

async function extractClaimWithFallbackChain(
  imageBase64: string,
  mimeType: string,
): Promise<{ claim: ExtractedScreenshotClaim | null; provider: string | null; attempts: string[] }> {
  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");
  const dataUrl = imageBase64.startsWith("data:")
    ? imageBase64
    : `data:${mimeType};base64,${cleanBase64}`;
  const attempts: string[] = [];

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  const googleChain = (process.env.GEMINI_VISION_MODELS?.trim() || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const gModels = googleChain.length > 0 ? googleChain : DEFAULT_GOOGLE_MODELS;

  const orChain = (process.env.OPENROUTER_VISION_MODELS?.trim() || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const oModels = orChain.length > 0 ? orChain : DEFAULT_OPENROUTER_MODELS;

  // Wave 1: Race primary OpenRouter (NVIDIA Nemotron VL) + primary Google (Gemma 4 26B) in parallel!
  const wave1: Array<{ label: string; run: () => Promise<{ claim: ExtractedScreenshotClaim | null; error?: string }> }> = [];
  if (openRouterKey && oModels[0]) {
    const m = oModels[0];
    wave1.push({ label: `openrouter:${m}`, run: () => extractWithOpenRouterModel(m, dataUrl, openRouterKey) });
  }
  if (geminiKey && gModels[0]) {
    const m = gModels[0];
    wave1.push({ label: `google:${m}`, run: () => extractWithGoogleModel(m, cleanBase64, mimeType, geminiKey) });
  }
  const hit1 = await raceProviders(wave1, attempts);
  if (hit1) return { claim: hit1.claim, provider: hit1.provider, attempts };

  // Wave 2: Race backup OpenRouter (Nemotron Nano Omni) + backup Google (Gemma 4 31B / Gemini 3 Flash)
  const wave2: Array<{ label: string; run: () => Promise<{ claim: ExtractedScreenshotClaim | null; error?: string }> }> = [];
  if (openRouterKey) {
    for (const m of oModels.slice(1, 3)) {
      wave2.push({ label: `openrouter:${m}`, run: () => extractWithOpenRouterModel(m, dataUrl, openRouterKey) });
    }
  }
  if (geminiKey) {
    for (const m of gModels.slice(1, 3)) {
      wave2.push({ label: `google:${m}`, run: () => extractWithGoogleModel(m, cleanBase64, mimeType, geminiKey) });
    }
  }
  const hit2 = await raceProviders(wave2, attempts);
  if (hit2) return { claim: hit2.claim, provider: hit2.provider, attempts };

  return { claim: null, provider: null, attempts };
}

export async function POST(request: NextRequest) {
  let body: ScreenshotAuditRequest;
  try {
    body = (await request.json()) as ScreenshotAuditRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  let extractedClaim: ExtractedScreenshotClaim | null = null;
  let extractionMode: "vision_llm" | "manual_or_fallback" = "manual_or_fallback";
  let extractionModel: string | null = null;
  let extractionAttempts: string[] = [];

  if (body.imageBase64 && !body.claimOverride) {
    const res = await extractClaimWithFallbackChain(
      body.imageBase64,
      body.mimeType ?? "image/webp",
    );
    extractionAttempts = res.attempts;
    if (res.claim) {
      extractedClaim = res.claim;
      extractionMode = "vision_llm";
      extractionModel = res.provider;
    }
  }

  if (!extractedClaim) {
    extractedClaim = {
      platform_detected: body.claimOverride?.platform_detected ?? "Unknown",
      token_symbol: body.claimOverride?.token_symbol ?? "",
      token_mint_if_visible: body.claimOverride?.token_mint_if_visible ?? null,
      claimed_pnl_usd: Number(body.claimOverride?.claimed_pnl_usd ?? 0),
      claimed_roi_pct: body.claimOverride?.claimed_roi_pct ?? null,
      claimed_bought_usd: body.claimOverride?.claimed_bought_usd ?? null,
      claimed_sold_usd: body.claimOverride?.claimed_sold_usd ?? null,
      wallet_or_handle_if_visible: body.claimOverride?.wallet_or_handle_if_visible ?? null,
      extraction_confidence: body.claimOverride?.extraction_confidence ?? 0.5,
    };
  }

  const claimWithFlag = extractedClaim as ExtractedScreenshotClaim & { has_pnl_claim?: boolean };
  const noClaimDetected =
    !body.claimOverride &&
    (claimWithFlag.has_pnl_claim === false ||
      (extractedClaim.claimed_pnl_usd === 0 &&
        (extractedClaim.claimed_roi_pct === null || extractedClaim.claimed_roi_pct === undefined)));

  const visibleWallet =
    extractedClaim.wallet_or_handle_if_visible &&
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(extractedClaim.wallet_or_handle_if_visible.trim())
      ? extractedClaim.wallet_or_handle_if_visible.trim()
      : undefined;

  const wallet = body.walletAddress?.trim() || visibleWallet;
  if (!wallet) {
    return NextResponse.json(
      {
        extractionMode,
        extractionModel,
        extractionAttempts,
        noClaimDetected,
        extractedClaim: noClaimDetected ? null : extractedClaim,
        reconciliation: null,
        audit: null,
      },
      { status: 200 },
    );
  }

  try {
    const { audit, mode } = await resolveWalletAudit(wallet, 5);
    const identity = await resolveSolanaIdentity(wallet, {
      skipRemoteLookup: mode === "showcase",
    });
    await recordLeaderboardAudit(audit, identity);
    const reconciliation = noClaimDetected
      ? null
      : reconcileScreenshotClaim(extractedClaim, audit);

    return NextResponse.json(
      {
        extractionMode,
        extractionModel,
        extractionAttempts,
        auditMode: mode,
        noClaimDetected,
        extractedClaim: noClaimDetected ? null : extractedClaim,
        reconciliation,
        audit,
        identity,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
