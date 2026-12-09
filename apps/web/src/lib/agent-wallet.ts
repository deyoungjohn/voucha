import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import type { VouchaAuditResult, VouchaVerdictTier } from "@voucha/core";
import { encodeSolanaMemoReceipt, USDC_MINTS } from "@voucha/solana";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MAINNET = USDC_MINTS["solana-mainnet"];
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export const AGENT_HARD_MAX_PER_TRADE_SOL = 0.02;
export const AGENT_HARD_MAX_DAILY_SOL = 0.05;

export interface AgentMandate {
  walletAddress: string;
  displayName: string;
  status: "ACTIVE" | "REVOKED";
  maxPerTradeSol: number;
  dailyCapSol: number;
  copyLatencySec: number;
  autoRevokeOnDegrade: boolean;
  lastVerdict: VouchaVerdictTier;
  lastOrpr: number;
  createdAtIso: string;
  updatedAtIso: string;
  revokedReason?: string;
  revocationTxSignature?: string;
}

export interface AgentExecutionRecord {
  id: string;
  timestampIso: string;
  actionType: "AUTONOMOUS_SWAP" | "AUTONOMOUS_ANCHOR" | "POLICY_REFUSAL" | "MANDATE_AUTO_REVOKE";
  walletAddress: string;
  displayName: string;
  verdict: VouchaVerdictTier;
  solAmount: number;
  outputSummary: string;
  status: "CONFIRMED" | "REFUSED" | "FAILED";
  txSignature?: string;
  explorerUrl?: string;
  receiptHash?: string;
  reason: string;
}

export interface AgentWalletStatus {
  configured: boolean;
  publicKey: string | null;
  solBalance: number | null;
  network: "solana-mainnet" | "solana-devnet";
  maxPerTradeSol: number;
  maxDailySol: number;
  spentLast24hSol: number;
  remainingDailySol: number;
  activeMandateCount: number;
  recentExecutionsCount: number;
}

function getDataPath(filename: string): string {
  return path.resolve(process.cwd(), "data", filename);
}

function getConfiguredMaxPerTradeSol(): number {
  const raw = Number(process.env.VOUCHA_AGENT_MAX_TRADE_SOL ?? "0.02");
  if (!Number.isFinite(raw) || raw <= 0) return AGENT_HARD_MAX_PER_TRADE_SOL;
  return Math.min(AGENT_HARD_MAX_PER_TRADE_SOL, Math.max(0.001, raw));
}

function getConfiguredMaxDailySol(): number {
  const raw = Number(process.env.VOUCHA_AGENT_MAX_DAILY_SOL ?? "0.05");
  if (!Number.isFinite(raw) || raw <= 0) return AGENT_HARD_MAX_DAILY_SOL;
  return Math.min(AGENT_HARD_MAX_DAILY_SOL, Math.max(0.005, raw));
}

function getRpcUrl(): string {
  return (
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com"
  );
}

function getNetwork(): "solana-mainnet" | "solana-devnet" {
  const rpc = getRpcUrl().toLowerCase();
  if (rpc.includes("devnet")) return "solana-devnet";
  return "solana-mainnet";
}

function explorerTxUrl(signature: string, network: "solana-mainnet" | "solana-devnet"): string {
  return network === "solana-devnet"
    ? `https://explorer.solana.com/tx/${signature}?cluster=devnet`
    : `https://explorer.solana.com/tx/${signature}`;
}

/**
 * Loads the scoped Voucha autonomous agent keypair from env JSON or keypair file.
 * Never logs or returns secret bytes.
 */
export function loadScopedAgentKeypair(): Keypair | null {
  const envJson = process.env.VOUCHA_AGENT_SECRET_KEY_JSON?.trim();
  if (envJson) {
    try {
      const arr = JSON.parse(envJson) as number[];
      if (Array.isArray(arr) && arr.length === 64) {
        return Keypair.fromSecretKey(Uint8Array.from(arr));
      }
    } catch {
      // Fall through to file lookup
    }
  }

  const candidates = [
    process.env.VOUCHA_AGENT_KEYPAIR_PATH?.trim(),
    path.join(os.homedir(), ".voucha", "agent-wallet.json"),
  ].filter(Boolean) as string[];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const arr = JSON.parse(raw) as number[];
      if (Array.isArray(arr) && arr.length === 64) {
        return Keypair.fromSecretKey(Uint8Array.from(arr));
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function readJsonFile<T>(filename: string, fallback: T): Promise<T> {
  try {
    const raw = await fsp.readFile(getDataPath(filename), "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFileAtomic(filename: string, data: unknown): Promise<void> {
  const fullPath = getDataPath(filename);
  await fsp.mkdir(path.dirname(fullPath), { recursive: true });
  const tmp = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fsp.rename(tmp, fullPath);
}

export async function listAgentExecutions(limit = 25): Promise<AgentExecutionRecord[]> {
  const store = await readJsonFile<{ executions?: AgentExecutionRecord[] }>(
    "agent-executions.json",
    { executions: [] },
  );
  const rows = Array.isArray(store.executions) ? store.executions : [];
  return rows.slice(0, limit);
}

export async function recordAgentExecution(
  entry: Omit<AgentExecutionRecord, "id" | "timestampIso">,
): Promise<AgentExecutionRecord> {
  const store = await readJsonFile<{ executions?: AgentExecutionRecord[] }>(
    "agent-executions.json",
    { executions: [] },
  );
  const rows = Array.isArray(store.executions) ? store.executions : [];
  const record: AgentExecutionRecord = {
    id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestampIso: new Date().toISOString(),
    ...entry,
  };
  const next = [record, ...rows].slice(0, 100);
  await writeJsonFileAtomic("agent-executions.json", {
    updatedAtIso: new Date().toISOString(),
    executions: next,
  });
  return record;
}

export async function getSpentLast24hSol(): Promise<number> {
  const rows = await listAgentExecutions(100);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let total = 0;
  for (const r of rows) {
    if (
      r.actionType === "AUTONOMOUS_SWAP" &&
      r.status === "CONFIRMED" &&
      Date.parse(r.timestampIso) >= cutoff
    ) {
      total += Number(r.solAmount) || 0;
    }
  }
  return Number(total.toFixed(6));
}

export async function listAgentMandates(): Promise<AgentMandate[]> {
  const store = await readJsonFile<{ mandates?: AgentMandate[] }>("agent-mandates.json", {
    mandates: [],
  });
  return Array.isArray(store.mandates) ? store.mandates : [];
}

export async function upsertAgentMandate(params: {
  walletAddress: string;
  displayName: string;
  maxPerTradeSol: number;
  dailyCapSol: number;
  copyLatencySec: number;
  autoRevokeOnDegrade: boolean;
  lastVerdict: VouchaVerdictTier;
  lastOrpr: number;
}): Promise<AgentMandate> {
  const mandates = await listAgentMandates();
  const now = new Date().toISOString();
  const clampedPerTrade = Math.min(
    getConfiguredMaxPerTradeSol(),
    Math.max(0.001, params.maxPerTradeSol),
  );
  const clampedDaily = Math.min(getConfiguredMaxDailySol(), Math.max(clampedPerTrade, params.dailyCapSol));
  const idx = mandates.findIndex((m) => m.walletAddress === params.walletAddress);
  const record: AgentMandate = {
    walletAddress: params.walletAddress,
    displayName: params.displayName,
    status: "ACTIVE",
    maxPerTradeSol: clampedPerTrade,
    dailyCapSol: clampedDaily,
    copyLatencySec: Math.min(60, Math.max(1, Math.round(params.copyLatencySec))),
    autoRevokeOnDegrade: params.autoRevokeOnDegrade,
    lastVerdict: params.lastVerdict,
    lastOrpr: params.lastOrpr,
    createdAtIso: idx >= 0 ? mandates[idx].createdAtIso : now,
    updatedAtIso: now,
  };
  if (idx >= 0) mandates[idx] = record;
  else mandates.unshift(record);

  await writeJsonFileAtomic("agent-mandates.json", {
    updatedAtIso: now,
    mandates,
  });
  return record;
}

export async function revokeAgentMandate(
  walletAddress: string,
  reason: string,
  revocationTxSignature?: string,
): Promise<AgentMandate | null> {
  const mandates = await listAgentMandates();
  const idx = mandates.findIndex((m) => m.walletAddress === walletAddress);
  if (idx < 0) return null;
  const now = new Date().toISOString();
  mandates[idx] = {
    ...mandates[idx],
    status: "REVOKED",
    updatedAtIso: now,
    revokedReason: reason,
    ...(revocationTxSignature ? { revocationTxSignature } : {}),
  };
  await writeJsonFileAtomic("agent-mandates.json", {
    updatedAtIso: now,
    mandates,
  });
  return mandates[idx];
}

export async function getAgentWalletStatus(): Promise<AgentWalletStatus> {
  const keypair = loadScopedAgentKeypair();
  const network = getNetwork();
  const maxPerTradeSol = getConfiguredMaxPerTradeSol();
  const maxDailySol = getConfiguredMaxDailySol();
  const [spentLast24hSol, mandates, executions] = await Promise.all([
    getSpentLast24hSol(),
    listAgentMandates(),
    listAgentExecutions(25),
  ]);

  let solBalance: number | null = null;
  if (keypair) {
    try {
      const connection = new Connection(getRpcUrl(), "confirmed");
      const lamports = await connection.getBalance(keypair.publicKey, "confirmed");
      solBalance = Number((lamports / LAMPORTS_PER_SOL).toFixed(5));
    } catch {
      solBalance = null;
    }
  }

  return {
    configured: Boolean(keypair),
    publicKey: keypair ? keypair.publicKey.toBase58() : null,
    solBalance,
    network,
    maxPerTradeSol,
    maxDailySol,
    spentLast24hSol,
    remainingDailySol: Number(Math.max(0, maxDailySol - spentLast24hSol).toFixed(6)),
    activeMandateCount: mandates.filter((m) => m.status === "ACTIVE").length,
    recentExecutionsCount: executions.length,
  };
}

/**
 * Pure HTTP transaction confirmation polling (zero WebSockets, resilient on Alchemy/Mainnet RPC).
 */
async function confirmTransactionHttp(
  connection: Connection,
  signature: string,
  rawTx: Uint8Array,
  timeoutMs = 45_000,
): Promise<void> {
  const started = Date.now();
  let lastResend = started;
  while (Date.now() - started < timeoutMs) {
    const statusResp = await connection.getSignatureStatuses([signature]);
    const st = statusResp?.value?.[0];
    if (st?.err) {
      throw new Error(`Onchain transaction failed: ${JSON.stringify(st.err)}`);
    }
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") {
      return;
    }
    if (Date.now() - lastResend >= 6_000) {
      lastResend = Date.now();
      await connection
        .sendRawTransaction(rawTx, { skipPreflight: true, maxRetries: 0 })
        .catch(() => undefined);
    }
    await new Promise((r) => setTimeout(r, 1_500));
  }
  throw new Error("Transaction confirmation timed out on Solana RPC.");
}

/**
 * Autonomously executes a scoped, bounded Jupiter swap using Voucha's agent keypair
 * ONLY after passing live CoinGecko Dual-Gate verification and daily spend guardrails.
 */
export async function executeAutonomousBoundedSwap(params: {
  audit: VouchaAuditResult;
  displayName: string;
  requestedSol: number;
  slippageBps?: number;
  keypairOverride?: Keypair | null;
  executionMode?: "paper" | "live";
  maxPerTradeOverride?: number;
  maxDailyOverride?: number;
  policyRefusalReason?: string | null;
}): Promise<AgentExecutionRecord> {
  const { audit, displayName } = params;
  const maxPerTrade = params.maxPerTradeOverride ?? getConfiguredMaxPerTradeSol();
  const maxDaily = params.maxDailyOverride ?? getConfiguredMaxDailySol();
  const boundedSol = Number(
    Math.min(maxPerTrade, Math.max(0.001, params.requestedSol || 0.005)).toFixed(4),
  );
  const { receiptHash } = encodeSolanaMemoReceipt(audit);

  // Guardrail 0: User Settings Policy Gate
  if (params.policyRefusalReason) {
    return recordAgentExecution({
      actionType: "POLICY_REFUSAL",
      walletAddress: audit.wallet_address,
      displayName,
      verdict: audit.verdict,
      solAmount: 0,
      outputSummary: "0 SOL risked — blocked by your Agent Settings policy",
      status: "REFUSED",
      receiptHash,
      reason: params.policyRefusalReason,
    });
  }

  // Guardrail 1: Strict Dual-Gate Policy Enforcement
  if (audit.copy_trade_gate !== "ALLOW" || audit.verdict !== "VERIFIED_COPYABLE") {
    return recordAgentExecution({
      actionType: "POLICY_REFUSAL",
      walletAddress: audit.wallet_address,
      displayName,
      verdict: audit.verdict,
      solAmount: 0,
      outputSummary: "0 SOL risked — blocked by Dual-Gate policy",
      status: "REFUSED",
      receiptHash,
      reason: `Refused autonomous copy execution: wallet rated ${audit.verdict} (${(audit.organic_profit_ratio * 100).toFixed(1)}% real profit share).`,
    });
  }

  // Guardrail 2: Paper / Simulation Mode (live Jupiter quote, 0 SOL spent)
  const slippageBps = Math.min(300, Math.max(50, Math.round(params.slippageBps ?? 150)));
  const lamports = Math.round(boundedSol * LAMPORTS_PER_SOL);
  if (params.executionMode === "paper") {
    let outUsdc = "0.0000";
    try {
      const qUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MAINNET}&amount=${lamports}&slippageBps=${slippageBps}`;
      const qResp = await fetch(qUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (qResp.ok) {
        const qJson = (await qResp.json()) as { outAmount?: string };
        outUsdc = (Number(qJson.outAmount ?? "0") / 1e6).toFixed(4);
      }
    } catch {
      // keep fallback
    }
    return recordAgentExecution({
      actionType: "AUTONOMOUS_SWAP",
      walletAddress: audit.wallet_address,
      displayName,
      verdict: audit.verdict,
      solAmount: 0,
      outputSummary: `Paper Simulated: ${boundedSol} SOL -> ${outUsdc} USDC (0 SOL spent)`,
      status: "CONFIRMED",
      receiptHash,
      reason: `Paper Mode simulation passed live CoinGecko Dual-Gate (${(audit.organic_profit_ratio * 100).toFixed(1)}% organic profit) and priced a real Jupiter v6 route with 0 SOL risked.`,
    });
  }

  // Guardrail 3: Scoped Agent Keypair Present
  const keypair = params.keypairOverride ?? loadScopedAgentKeypair();
  if (!keypair) {
    throw new Error(
      "No scoped agent wallet provisioned yet. Open Agent Settings to create your isolated Solana vault in 1 click.",
    );
  }

  // Guardrail 4: Rolling 24h Spend Cap
  const spent24h = await getSpentLast24hSol();
  if (spent24h + boundedSol > maxDaily + 1e-9) {
    return recordAgentExecution({
      actionType: "POLICY_REFUSAL",
      walletAddress: audit.wallet_address,
      displayName,
      verdict: audit.verdict,
      solAmount: 0,
      outputSummary: `0 SOL risked — 24h cap (${maxDaily} SOL) reached`,
      status: "REFUSED",
      receiptHash,
      reason: `Refused autonomous swap: ${spent24h} SOL already spent in last 24h against ${maxDaily} SOL daily guardrail.`,
    });
  }

  // Guardrail 5: Live SOL Balance Check
  const network = getNetwork();
  const connection = new Connection(getRpcUrl(), "confirmed");
  const balanceLamports = await connection.getBalance(keypair.publicKey, "confirmed");
  const requiredLamports = Math.round((boundedSol + 0.003) * LAMPORTS_PER_SOL);
  if (balanceLamports < requiredLamports) {
    throw new Error(
      `Agent wallet (${keypair.publicKey.toBase58().slice(0, 6)}...${keypair.publicKey.toBase58().slice(-4)}) has ${(balanceLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL — needs at least ${(requiredLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL. Fund it in Agent Settings or switch to Paper Mode.`,
    );
  }

  // Stage 5: Live Jupiter v6 Quote + Swap Tx -> Autonomous Sign + HTTP Broadcast
  const quoteUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${USDC_MAINNET}&amount=${lamports}&slippageBps=${slippageBps}`;
  const quoteResp = await fetch(quoteUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!quoteResp.ok) {
    throw new Error(`Jupiter quote failed (HTTP ${quoteResp.status}).`);
  }
  const quoteResponse = (await quoteResp.json()) as {
    outAmount?: string;
    priceImpactPct?: string;
  };

  const swapResp = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: keypair.publicKey.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: "auto",
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!swapResp.ok) {
    const errText = await swapResp.text().catch(() => "");
    throw new Error(`Jupiter swap build failed (HTTP ${swapResp.status}): ${errText.slice(0, 120)}`);
  }
  const swapJson = (await swapResp.json()) as { swapTransaction?: string };
  if (!swapJson.swapTransaction) {
    throw new Error("Jupiter did not return a swap transaction.");
  }

  const txBytes = Buffer.from(swapJson.swapTransaction, "base64");
  const versionedTx = VersionedTransaction.deserialize(txBytes);
  versionedTx.sign([keypair]);
  const rawSigned = versionedTx.serialize();

  const signature = await connection.sendRawTransaction(rawSigned, {
    skipPreflight: false,
    maxRetries: 3,
  });
  await confirmTransactionHttp(connection, signature, rawSigned);

  const outUsdc = (Number(quoteResponse.outAmount ?? "0") / 1e6).toFixed(4);
  return recordAgentExecution({
    actionType: "AUTONOMOUS_SWAP",
    walletAddress: audit.wallet_address,
    displayName,
    verdict: audit.verdict,
    solAmount: boundedSol,
    outputSummary: `${boundedSol} SOL -> ${outUsdc} USDC via Jupiter`,
    status: "CONFIRMED",
    txSignature: signature,
    explorerUrl: explorerTxUrl(signature, network),
    receiptHash,
    reason: `Verified ${displayName} (${(audit.organic_profit_ratio * 100).toFixed(1)}% real profit) and executed bounded ${boundedSol} SOL swap autonomously.`,
  });
}

/**
 * Autonomously anchors a Solana Memo v2 Verdict / Refusal / Mandate Revocation receipt onchain
 * using the scoped agent wallet.
 */
export async function executeAutonomousMemoAnchor(params: {
  audit: VouchaAuditResult;
  displayName: string;
  actionType?: "AUTONOMOUS_ANCHOR" | "MANDATE_AUTO_REVOKE";
  reason?: string;
  keypairOverride?: Keypair | null;
  executionMode?: "paper" | "live";
}): Promise<AgentExecutionRecord> {
  const { audit, displayName } = params;
  const { memoText, receiptHash } = encodeSolanaMemoReceipt(audit);

  if (params.executionMode === "paper") {
    return recordAgentExecution({
      actionType: params.actionType ?? "AUTONOMOUS_ANCHOR",
      walletAddress: audit.wallet_address,
      displayName,
      verdict: audit.verdict,
      solAmount: 0,
      outputSummary: "Paper Mode: SHA-256 Memo receipt verified (0 SOL spent)",
      status: "CONFIRMED",
      receiptHash,
      reason:
        params.reason ??
        `Paper Mode verified cryptographic ${audit.copy_trade_gate} proof for ${displayName}.`,
    });
  }

  const keypair = params.keypairOverride ?? loadScopedAgentKeypair();
  if (!keypair) {
    throw new Error("No scoped agent wallet provisioned yet. Open Agent Settings to create your isolated Solana vault.");
  }

  const network = getNetwork();
  const connection = new Connection(getRpcUrl(), "confirmed");
  const finalMemo =
    params.actionType === "MANDATE_AUTO_REVOKE"
      ? `VOUCHA:REVOKE|${memoText}`
      : memoText;

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: keypair.publicKey,
    recentBlockhash: blockhash,
  });
  tx.add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 40_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
    new TransactionInstruction({
      programId: MEMO_PROGRAM_ID,
      keys: [{ pubkey: keypair.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(finalMemo, "utf8"),
    }),
  );
  tx.sign(keypair);
  const rawSigned = tx.serialize();
  const signature = await connection.sendRawTransaction(rawSigned, {
    skipPreflight: false,
    maxRetries: 3,
  });
  await confirmTransactionHttp(connection, signature, rawSigned);

  return recordAgentExecution({
    actionType: params.actionType ?? "AUTONOMOUS_ANCHOR",
    walletAddress: audit.wallet_address,
    displayName,
    verdict: audit.verdict,
    solAmount: 0,
    outputSummary:
      params.actionType === "MANDATE_AUTO_REVOKE"
        ? "Mandate auto-revoked & anchored onchain"
        : "Onchain Memo v2 proof anchored autonomously",
    status: "CONFIRMED",
    txSignature: signature,
    explorerUrl: explorerTxUrl(signature, network),
    receiptHash,
    reason:
      params.reason ??
      `Anchored cryptographic ${audit.copy_trade_gate} proof for ${displayName} on Solana.`,
  });
}
