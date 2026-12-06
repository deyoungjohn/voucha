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

async function extractClaimWithGeminiVision(
  imageBase64: string,
  mimeType: string,
  apiKey: string,
): Promise<ExtractedScreenshotClaim | null> {
  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");
  const prompt = [
    "Extract the trading PnL card fields from this Solana trading screenshot as strict JSON only (no markdown).",
    "Return an object with keys:",
    "platform_detected ('Axiom'|'Photon'|'BullX'|'Trojan'|'GMGN'|'fomo.family'|'Unknown'),",
    "token_symbol (string like '$BAIT'), token_mint_if_visible (string or null),",
    "claimed_pnl_usd (number), claimed_roi_pct (number or null),",
    "claimed_bought_usd (number or null), claimed_sold_usd (number or null),",
    "wallet_or_handle_if_visible (string or null), extraction_confidence (0..1 number).",
  ].join(" ");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: cleanBase64 } },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) return null;

  try {
    const parsed = JSON.parse(rawText) as Partial<ExtractedScreenshotClaim>;
    return {
      platform_detected: parsed.platform_detected ?? "Unknown",
      token_symbol: parsed.token_symbol ?? "$UNKNOWN",
      token_mint_if_visible: parsed.token_mint_if_visible ?? null,
      claimed_pnl_usd: Number(parsed.claimed_pnl_usd ?? 0),
      claimed_roi_pct: parsed.claimed_roi_pct ?? null,
      claimed_bought_usd: parsed.claimed_bought_usd ?? null,
      claimed_sold_usd: parsed.claimed_sold_usd ?? null,
      wallet_or_handle_if_visible: parsed.wallet_or_handle_if_visible ?? null,
      extraction_confidence: Number(parsed.extraction_confidence ?? 0.85),
    };
  } catch {
    return null;
  }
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

  const geminiKey = process.env.GEMINI_API_KEY;
  if (body.imageBase64 && geminiKey && !body.claimOverride) {
    extractedClaim = await extractClaimWithGeminiVision(
      body.imageBase64,
      body.mimeType ?? "image/webp",
      geminiKey,
    );
    if (extractedClaim) {
      extractionMode = "vision_llm";
    }
  }

  if (!extractedClaim) {
    extractedClaim = {
      platform_detected: body.claimOverride?.platform_detected ?? "Axiom",
      token_symbol: body.claimOverride?.token_symbol ?? "$BAIT",
      token_mint_if_visible: body.claimOverride?.token_mint_if_visible ?? null,
      claimed_pnl_usd: Number(body.claimOverride?.claimed_pnl_usd ?? 1116129.85),
      claimed_roi_pct: body.claimOverride?.claimed_roi_pct ?? 840.5,
      claimed_bought_usd: body.claimOverride?.claimed_bought_usd ?? 0,
      claimed_sold_usd: body.claimOverride?.claimed_sold_usd ?? 1116129.85,
      wallet_or_handle_if_visible: body.claimOverride?.wallet_or_handle_if_visible ?? null,
      extraction_confidence: body.claimOverride?.extraction_confidence ?? 0.94,
    };
  }

  const wallet = body.walletAddress?.trim();
  if (!wallet) {
    return NextResponse.json(
      {
        extractionMode,
        extractedClaim,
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
    const reconciliation = reconcileScreenshotClaim(extractedClaim, audit);

    return NextResponse.json(
      {
        extractionMode,
        auditMode: mode,
        extractedClaim,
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
