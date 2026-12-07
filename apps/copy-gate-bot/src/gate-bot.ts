import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { MemoryTtlCache, type VouchaVerdictTier } from "@voucha/core";
import {
  encodeX402PaymentHeader,
  type SolanaX402Network,
  type X402PaymentHeaderPayload,
} from "@voucha/solana";

export interface CopyTradeSignal {
  signalId: string;
  walletAddress: string;
  tokenMint: string;
  tokenSymbol: string;
  side: "buy" | "sell";
  amountSol: number;
  sourcePlatform: "fomo.family" | "telegram" | "twitter" | "dex";
}

export interface CopyGateToolResult {
  wallet_address: string;
  copy_trade_gate: "ALLOW" | "BLOCK";
  allow: boolean;
  verdict: VouchaVerdictTier;
  organic_profit_ratio: number;
  headline_realized_pnl_usd: number;
  organic_realized_pnl_usd: number;
  median_copy_window_sec: number | null;
  required_min_copy_window_sec: number;
  flags: string[];
  evidence_merkle_root: string;
  reason: string;
}

export interface CopyGateDecisionLog {
  signal: CopyTradeSignal;
  allowed: boolean;
  verdict: VouchaVerdictTier;
  organicProfitRatio: number;
  medianCopyWindowSec: number | null;
  flags: string[];
  evidenceMerkleRoot: string;
  verdictPda?: string | null;
  paymentMode?: string;
  x402Settled?: boolean;
  transport: "mcp" | "http-x402";
  cached: boolean;
  reason: string;
  decidedAtIso: string;
}

export interface VouchaCopyGateBotConfig {
  /** Connected MCP client speaking to `@voucha/mcp` (`voucha_check_copy_gate`). */
  mcpClient?: Client;
  /** Optional HTTP base URL for REST + x402 mode (e.g. `http://localhost:3000`). */
  httpBaseUrl?: string;
  /** Optional x402 payment builder for paid REST audits (`$0.01 USDC`). */
  buildX402Payment?: (params: {
    walletAddress: string;
    network: SolanaX402Network;
    payTo: string;
    mint: string;
    amountAtomic: string;
  }) => Promise<X402PaymentHeaderPayload>;
  /** Bot execution latency in seconds (default: 5s -> requires >=15s median copy window). */
  botCopyLatencySec?: number;
  /** Request live x402 HTTP 402 challenge/settlement (`?x402=1`) on the gate endpoint. */
  requireX402?: boolean;
  /** Decision cache TTL in seconds (default: 300s). */
  cacheTtlSec?: number;
  fetchFn?: typeof fetch;
}

/**
 * Reference autonomous copy-trade filter bot consuming Voucha over MCP or HTTP+x402.
 * Automatically blocks staged PnL, dev-handoff, wash-loop, and uncopyable sniper wallets
 * before mirroring any trade signal.
 */
export class VouchaCopyGateBot {
  private readonly mcpClient?: Client;
  private readonly httpBaseUrl?: string;
  private readonly buildX402Payment?: VouchaCopyGateBotConfig["buildX402Payment"];
  private readonly botCopyLatencySec: number;
  private readonly requireX402: boolean;
  private readonly cache: MemoryTtlCache;
  private readonly fetchFn: typeof fetch;
  public readonly decisionLog: CopyGateDecisionLog[] = [];

  constructor(config: VouchaCopyGateBotConfig) {
    if (!config.mcpClient && !config.httpBaseUrl) {
      throw new Error("VouchaCopyGateBot requires either `mcpClient` or `httpBaseUrl`.");
    }
    this.mcpClient = config.mcpClient;
    this.httpBaseUrl = config.httpBaseUrl?.replace(/\/+$/, "");
    this.buildX402Payment = config.buildX402Payment;
    this.botCopyLatencySec = config.botCopyLatencySec ?? 5;
    this.requireX402 = config.requireX402 ?? false;
    this.cache = new MemoryTtlCache({ defaultTtlSec: config.cacheTtlSec ?? 300 });
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async queryViaMcp(walletAddress: string): Promise<CopyGateToolResult> {
    if (!this.mcpClient) {
      throw new Error("MCP client not configured.");
    }
    const resp = await this.mcpClient.callTool({
      name: "voucha_check_copy_gate",
      arguments: {
        wallet_address: walletAddress,
        user_copy_latency_sec: this.botCopyLatencySec,
      },
    });
    const text = (resp.content as Array<{ type: string; text: string }>)[0]?.text;
    if (!text) {
      throw new Error("Empty response from voucha_check_copy_gate MCP tool.");
    }
    return JSON.parse(text) as CopyGateToolResult;
  }

  private async queryViaHttpX402(
    walletAddress: string,
  ): Promise<
    CopyGateToolResult & {
      verdict_pda?: string | null;
      payment_mode?: string;
      x402_settled?: boolean;
    }
  > {
    if (!this.httpBaseUrl) {
      throw new Error("HTTP base URL not configured.");
    }
    const x402Query = this.requireX402 ? "&x402=1" : "";
    const url = `${this.httpBaseUrl}/api/v1/gate/${encodeURIComponent(walletAddress)}?latency=${this.botCopyLatencySec}${x402Query}`;
    let res = await this.fetchFn(url, { method: "GET" });
    let x402Settled = false;

    if (res.status === 402) {
      if (!this.buildX402Payment) {
        throw new Error("Received HTTP 402 Payment Required but no x402 payment builder is configured.");
      }
      const challenge = (await res.json()) as {
        accepts: Array<{
          network: SolanaX402Network;
          payTo: string;
          asset: string;
          maxAmountRequired: string;
        }>;
      };
      const req = challenge.accepts[0];
      const paymentPayload = await this.buildX402Payment({
        walletAddress,
        network: req.network,
        payTo: req.payTo,
        mint: req.asset,
        amountAtomic: req.maxAmountRequired,
      });
      res = await this.fetchFn(url, {
        method: "GET",
        headers: {
          "X-PAYMENT": encodeX402PaymentHeader(paymentPayload),
        },
      });
      if (res.ok) {
        x402Settled = true;
      }
    }

    if (!res.ok) {
      throw new Error(`Voucha HTTP gate failed (${res.status}) for ${walletAddress}`);
    }

    const body = (await res.json()) as {
      wallet_address?: string;
      copy_trade_gate?: "ALLOW" | "BLOCK";
      allow?: boolean;
      verdict?: VouchaVerdictTier;
      organic_profit_ratio?: number;
      headline_realized_pnl_usd?: number;
      organic_realized_pnl_usd?: number;
      median_copy_window_sec?: number | null;
      required_min_copy_window_sec?: number;
      flags?: Array<string | { code: string }>;
      verdict_pda?: string | null;
      evidence_merkle_root?: string;
      payment_mode?: string;
      audit?: {
        wallet_address: string;
        copy_trade_gate: "ALLOW" | "BLOCK";
        verdict: VouchaVerdictTier;
        organic_profit_ratio: number;
        headline_realized_pnl_usd: number;
        organic_realized_pnl_usd: number;
        median_copy_window_sec: number | null;
        required_min_copy_window_sec: number;
        flags: Array<{ code: string }>;
        evidence_merkle_root: string;
      };
    };

    const raw = body.audit ?? body;
    const rawFlags = (raw.flags ?? []).map((f) => (typeof f === "string" ? f : f.code));
    const uniqueFlags = Array.from(new Set(rawFlags));
    const gateDecision = raw.copy_trade_gate ?? "BLOCK";
    const verdict = raw.verdict ?? "STAGED_PNL_REFUSE";

    return {
      wallet_address: raw.wallet_address ?? walletAddress,
      copy_trade_gate: gateDecision,
      allow: gateDecision === "ALLOW",
      verdict,
      organic_profit_ratio: raw.organic_profit_ratio ?? 0,
      headline_realized_pnl_usd: raw.headline_realized_pnl_usd ?? 0,
      organic_realized_pnl_usd: raw.organic_realized_pnl_usd ?? 0,
      median_copy_window_sec: raw.median_copy_window_sec ?? null,
      required_min_copy_window_sec: raw.required_min_copy_window_sec ?? this.botCopyLatencySec * 3,
      flags: uniqueFlags,
      evidence_merkle_root: raw.evidence_merkle_root ?? "",
      verdict_pda: body.verdict_pda ?? null,
      payment_mode: body.payment_mode ?? (x402Settled ? "paid_x402" : "free_tier"),
      x402_settled: x402Settled,
      reason: `${gateDecision} (${verdict})`,
    };
  }

  /**
   * Evaluates an incoming trader copy-signal and returns whether the bot should mirror it.
   */
  async evaluateSignal(signal: CopyTradeSignal): Promise<CopyGateDecisionLog> {
    const cacheKey = `gate:${signal.walletAddress}:${this.botCopyLatencySec}`;
    let cached = false;
    type ExtendedGateResult = CopyGateToolResult & {
      verdict_pda?: string | null;
      payment_mode?: string;
      x402_settled?: boolean;
    };
    let gate = await this.cache.get<ExtendedGateResult>(cacheKey);
    const transport: "mcp" | "http-x402" = this.mcpClient ? "mcp" : "http-x402";

    if (gate) {
      cached = true;
    } else {
      gate =
        transport === "mcp"
          ? await this.queryViaMcp(signal.walletAddress)
          : await this.queryViaHttpX402(signal.walletAddress);
      await this.cache.set(cacheKey, gate);
    }

    const decision: CopyGateDecisionLog = {
      signal,
      allowed: gate.allow && gate.copy_trade_gate === "ALLOW",
      verdict: gate.verdict,
      organicProfitRatio: gate.organic_profit_ratio,
      medianCopyWindowSec: gate.median_copy_window_sec,
      flags: Array.from(new Set(gate.flags)),
      evidenceMerkleRoot: gate.evidence_merkle_root,
      verdictPda: gate.verdict_pda ?? null,
      paymentMode: gate.payment_mode,
      x402Settled: gate.x402_settled,
      transport,
      cached,
      reason: gate.reason,
      decidedAtIso: new Date().toISOString(),
    };

    this.decisionLog.push(decision);
    return decision;
  }
}
