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

  private async queryViaHttpX402(walletAddress: string): Promise<CopyGateToolResult> {
    if (!this.httpBaseUrl) {
      throw new Error("HTTP base URL not configured.");
    }
    const url = `${this.httpBaseUrl}/api/audit/${encodeURIComponent(walletAddress)}?latency=${this.botCopyLatencySec}`;
    let res = await this.fetchFn(url, { method: "GET" });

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
    }

    if (!res.ok) {
      throw new Error(`Voucha HTTP audit failed (${res.status}) for ${walletAddress}`);
    }

    const body = (await res.json()) as {
      audit: {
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

    const a = body.audit;
    return {
      wallet_address: a.wallet_address,
      copy_trade_gate: a.copy_trade_gate,
      allow: a.copy_trade_gate === "ALLOW",
      verdict: a.verdict,
      organic_profit_ratio: a.organic_profit_ratio,
      headline_realized_pnl_usd: a.headline_realized_pnl_usd,
      organic_realized_pnl_usd: a.organic_realized_pnl_usd,
      median_copy_window_sec: a.median_copy_window_sec,
      required_min_copy_window_sec: a.required_min_copy_window_sec,
      flags: a.flags.map((f) => f.code),
      evidence_merkle_root: a.evidence_merkle_root,
      reason: `${a.copy_trade_gate} (${a.verdict})`,
    };
  }

  /**
   * Evaluates an incoming trader copy-signal and returns whether the bot should mirror it.
   */
  async evaluateSignal(signal: CopyTradeSignal): Promise<CopyGateDecisionLog> {
    const cacheKey = `gate:${signal.walletAddress}:${this.botCopyLatencySec}`;
    let cached = false;
    let gate = await this.cache.get<CopyGateToolResult>(cacheKey);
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
      flags: gate.flags,
      evidenceMerkleRoot: gate.evidence_merkle_root,
      transport,
      cached,
      reason: gate.reason,
      decidedAtIso: new Date().toISOString(),
    };

    this.decisionLog.push(decision);
    return decision;
  }
}
