import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import type { VouchaAuditResult } from "@voucha/core";
import {
  AGENT_HARD_MAX_DAILY_SOL,
  AGENT_HARD_MAX_PER_TRADE_SOL,
  getSpentLast24hSol,
  listAgentExecutions,
  listAgentMandates,
  recordAgentExecution,
} from "./agent-wallet";

export const AGENT_SESSION_COOKIE = "voucha_agent_uid";
export const BETA_MAX_SOL_ALLOWANCE = 1.0;

let cachedSolPrice: { usd: number; fetchedAt: number } | null = null;

export async function getLiveSolUsdPrice(): Promise<number> {
  const now = Date.now();
  if (cachedSolPrice && now - cachedSolPrice.fetchedAt < 60_000) {
    return cachedSolPrice.usd;
  }
  try {
    const apiKey = process.env.COINGECKO_API_KEY?.trim();
    const base = apiKey
      ? "https://pro-api.coingecko.com/api/v3"
      : "https://api.coingecko.com/api/v3";
    const headers: Record<string, string> = apiKey ? { "x-cg-pro-api-key": apiKey } : {};
    const res = await fetch(`${base}/simple/price?ids=solana&vs_currencies=usd`, {
      headers,
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as { solana?: { usd?: number } };
      const usd = Number(json?.solana?.usd);
      if (Number.isFinite(usd) && usd > 1) {
        cachedSolPrice = { usd: Number(usd.toFixed(2)), fetchedAt: now };
        return cachedSolPrice.usd;
      }
    }
  } catch {
    // Fallback below
  }
  return cachedSolPrice?.usd ?? 180;
}

export function hasConnectedPersistentIdentity(settings: AgentUserSettings): boolean {
  const hasPrivy =
    settings.walletProvider === "privy_tee" && Boolean(settings.agentPublicKey);
  const hasTelegram = Boolean(settings.notifications?.telegramLinked);
  return hasPrivy || hasTelegram;
}

export type AgentPresetId = "conservative" | "balanced" | "custom";
export type AgentExecutionMode = "paper" | "live";
export type AgentDelegationStatus = "NOT_CONFIGURED" | "ACTIVE" | "PAUSED" | "REVOKED";
export type AgentWalletProviderKind = "session_vault" | "privy_tee" | "phantom_connected";

export interface AgentGuardrailsConfig {
  maxPerTradeSol: number;
  maxDailySol: number;
  maxSlippageBps: number;
  sessionExpiryHours: number;
  expiresAtIso: string | null;
  allowedPrograms: string[];
}

export interface AgentVeracityRulesConfig {
  minOrganicProfitPct: number;
  minHoldTimeSec: number;
  blockWashLoops: boolean;
  autoRevokeOnDegrade: boolean;
  requireManualAboveSol: number | null;
}

export interface AgentNotificationsConfig {
  telegramLinked: boolean;
  telegramHandle: string | null;
  alertOnExecute: boolean;
  alertOnBlock: boolean;
  alertOnDegradeRevoke: boolean;
  alertOnDailyCap: boolean;
}

export interface AgentUserSettings {
  userId: string;
  onboardingCompleted: boolean;
  onboardingStep: 1 | 2 | 3 | 4;
  walletProvider: AgentWalletProviderKind;
  connectedOwnerWallet: string | null;
  agentPublicKey: string | null;
  delegationStatus: AgentDelegationStatus;
  executionMode: AgentExecutionMode;
  preset: AgentPresetId;
  guardrails: AgentGuardrailsConfig;
  veracityRules: AgentVeracityRulesConfig;
  notifications: AgentNotificationsConfig;
  createdAtIso: string;
  updatedAtIso: string;
}

interface EncryptedVaultRecord {
  userId: string;
  publicKey: string;
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
  createdAtIso: string;
}

export const ALLOWED_SOLANA_PROGRAMS = [
  "Jupiter Aggregator v6 (JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4)",
  "SPL Memo v2 (MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr)",
];

export const GUARDRAIL_PRESETS: Record<
  Exclude<AgentPresetId, "custom">,
  {
    label: string;
    description: string;
    maxPerTradeSol: number;
    maxDailySol: number;
    maxSlippageBps: number;
    sessionExpiryHours: number;
    minOrganicProfitPct: number;
    minHoldTimeSec: number;
  }
> = {
  conservative: {
    label: "Conservative",
    description: "Small test size, strict 80% organic profit floor, 24h auto-expiry.",
    maxPerTradeSol: 0.01,
    maxDailySol: 0.03,
    maxSlippageBps: 100,
    sessionExpiryHours: 24,
    minOrganicProfitPct: 80,
    minHoldTimeSec: 30,
  },
  balanced: {
    label: "Balanced",
    description: "Recommended default: 0.02 SOL/trade, 0.05 SOL/day, 70% organic floor, 7d expiry.",
    maxPerTradeSol: 0.02,
    maxDailySol: 0.05,
    maxSlippageBps: 150,
    sessionExpiryHours: 168,
    minOrganicProfitPct: 70,
    minHoldTimeSec: 15,
  },
};

function getDataPath(filename: string): string {
  return path.resolve(process.cwd(), "data", filename);
}

function getRpcUrl(): string {
  return (
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com"
  );
}

function getNetwork(): "solana-mainnet" | "solana-devnet" {
  return getRpcUrl().toLowerCase().includes("devnet") ? "solana-devnet" : "solana-mainnet";
}

function explorerTxUrl(signature: string, network: "solana-mainnet" | "solana-devnet"): string {
  return network === "solana-devnet"
    ? `https://explorer.solana.com/tx/${signature}?cluster=devnet`
    : `https://explorer.solana.com/tx/${signature}`;
}

function deriveVaultEncryptionKey(): Buffer {
  const secret = process.env.VOUCHA_VAULT_ENCRYPTION_KEY?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("VOUCHA_VAULT_ENCRYPTION_KEY must be configured (>= 32 characters).");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

function encryptSecretKey(secretKey: Uint8Array): {
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
} {
  const key = deriveVaultEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(secretKey)), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
    ciphertextHex: encrypted.toString("hex"),
  };
}

function decryptSecretKey(record: EncryptedVaultRecord): Keypair {
  const key = deriveVaultEncryptionKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(record.ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(record.authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(record.ciphertextHex, "hex")),
    decipher.final(),
  ]);
  return Keypair.fromSecretKey(new Uint8Array(decrypted));
}

async function readJsonFile<T>(filename: string, fallback: T): Promise<T> {
  try {
    const raw = await fsp.readFile(getDataPath(filename), "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const fileWriteLocks = new Map<string, Promise<void>>();

async function writeJsonFileAtomic(filename: string, data: unknown, mode = 0o600): Promise<void> {
  const prev = fileWriteLocks.get(filename) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const fullPath = getDataPath(filename);
      await fsp.mkdir(path.dirname(fullPath), { recursive: true });
      const nonce = crypto.randomBytes(6).toString("hex");
      const tmp = `${fullPath}.${process.pid}.${Date.now()}.${nonce}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(data, null, 2), { encoding: "utf8", mode });
      await fsp.rename(tmp, fullPath);
    });
  fileWriteLocks.set(filename, next);
  await next;
}

export function createNewSessionUserId(): string {
  return `usr_${crypto.randomBytes(12).toString("hex")}`;
}

export function createDefaultAgentSettings(userId: string): AgentUserSettings {
  const now = new Date().toISOString();
  const preset = GUARDRAIL_PRESETS.balanced;
  return {
    userId,
    onboardingCompleted: false,
    onboardingStep: 1,
    walletProvider: "session_vault",
    connectedOwnerWallet: null,
    agentPublicKey: null,
    delegationStatus: "NOT_CONFIGURED",
    executionMode: "paper",
    preset: "balanced",
    guardrails: {
      maxPerTradeSol: preset.maxPerTradeSol,
      maxDailySol: preset.maxDailySol,
      maxSlippageBps: preset.maxSlippageBps,
      sessionExpiryHours: preset.sessionExpiryHours,
      expiresAtIso: null,
      allowedPrograms: [...ALLOWED_SOLANA_PROGRAMS],
    },
    veracityRules: {
      minOrganicProfitPct: preset.minOrganicProfitPct,
      minHoldTimeSec: preset.minHoldTimeSec,
      blockWashLoops: true,
      autoRevokeOnDegrade: true,
      requireManualAboveSol: null,
    },
    notifications: {
      telegramLinked: false,
      telegramHandle: null,
      alertOnExecute: true,
      alertOnBlock: true,
      alertOnDegradeRevoke: true,
      alertOnDailyCap: true,
    },
    createdAtIso: now,
    updatedAtIso: now,
  };
}

export async function getUserAgentSettings(userId: string): Promise<AgentUserSettings> {
  const store = await readJsonFile<{ users?: Record<string, AgentUserSettings> }>(
    "agent-settings.json",
    { users: {} },
  );
  const existing = store.users?.[userId];
  if (existing) {
    // Auto-expire delegation if past expiresAtIso
    if (
      existing.delegationStatus === "ACTIVE" &&
      existing.guardrails.expiresAtIso &&
      Date.now() > Date.parse(existing.guardrails.expiresAtIso)
    ) {
      existing.delegationStatus = "REVOKED";
      existing.updatedAtIso = new Date().toISOString();
      await saveUserAgentSettings(existing);
    }
    return existing;
  }
  return createDefaultAgentSettings(userId);
}

export async function saveUserAgentSettings(settings: AgentUserSettings): Promise<AgentUserSettings> {
  const store = await readJsonFile<{ users?: Record<string, AgentUserSettings> }>(
    "agent-settings.json",
    { users: {} },
  );
  const users = store.users ?? {};
  const next: AgentUserSettings = {
    ...settings,
    updatedAtIso: new Date().toISOString(),
  };
  users[settings.userId] = next;
  await writeJsonFileAtomic("agent-settings.json", {
    updatedAtIso: next.updatedAtIso,
    users,
  });
  return next;
}

export async function loadUserVaultKeypair(userId: string): Promise<Keypair | null> {
  const store = await readJsonFile<{ vaults?: Record<string, EncryptedVaultRecord> }>(
    "agent-vaults.json",
    { vaults: {} },
  );
  const record = store.vaults?.[userId];
  if (!record) return null;
  try {
    return decryptSecretKey(record);
  } catch {
    return null;
  }
}

export async function provisionUserSessionVault(params: {
  userId: string;
  walletProvider?: AgentWalletProviderKind;
  connectedOwnerWallet?: string | null;
  executionMode?: AgentExecutionMode;
  preset?: AgentPresetId;
  sessionExpiryHours?: number;
}): Promise<{ settings: AgentUserSettings; publicKey: string; newlyCreated: boolean }> {
  const current = await getUserAgentSettings(params.userId);
  const store = await readJsonFile<{ vaults?: Record<string, EncryptedVaultRecord> }>(
    "agent-vaults.json",
    { vaults: {} },
  );
  const vaults = store.vaults ?? {};

  let publicKey = vaults[params.userId]?.publicKey ?? null;
  let newlyCreated = false;

  if (!publicKey) {
    const kp = Keypair.generate();
    const enc = encryptSecretKey(kp.secretKey);
    publicKey = kp.publicKey.toBase58();
    vaults[params.userId] = {
      userId: params.userId,
      publicKey,
      ...enc,
      createdAtIso: new Date().toISOString(),
    };
    await writeJsonFileAtomic("agent-vaults.json", {
      updatedAtIso: new Date().toISOString(),
      vaults,
    });
    newlyCreated = true;
  }

  const presetId = params.preset ?? current.preset;
  const presetValues =
    presetId === "conservative" || presetId === "balanced" ? GUARDRAIL_PRESETS[presetId] : null;
  const expiryHours =
    params.sessionExpiryHours ??
    presetValues?.sessionExpiryHours ??
    current.guardrails.sessionExpiryHours;

  const expiresAtIso = new Date(Date.now() + expiryHours * 3600 * 1000).toISOString();

  const updated = await saveUserAgentSettings({
    ...current,
    onboardingCompleted: true,
    onboardingStep: 4,
    walletProvider: params.walletProvider ?? current.walletProvider,
    connectedOwnerWallet:
      params.connectedOwnerWallet !== undefined
        ? params.connectedOwnerWallet
        : current.connectedOwnerWallet,
    agentPublicKey: publicKey,
    delegationStatus: "ACTIVE",
    executionMode: params.executionMode ?? current.executionMode,
    preset: presetId,
    guardrails: {
      ...current.guardrails,
      maxPerTradeSol: presetValues?.maxPerTradeSol ?? current.guardrails.maxPerTradeSol,
      maxDailySol: presetValues?.maxDailySol ?? current.guardrails.maxDailySol,
      maxSlippageBps: presetValues?.maxSlippageBps ?? current.guardrails.maxSlippageBps,
      sessionExpiryHours: expiryHours,
      expiresAtIso,
      allowedPrograms: [...ALLOWED_SOLANA_PROGRAMS],
    },
    veracityRules: {
      ...current.veracityRules,
      minOrganicProfitPct:
        presetValues?.minOrganicProfitPct ?? current.veracityRules.minOrganicProfitPct,
      minHoldTimeSec: presetValues?.minHoldTimeSec ?? current.veracityRules.minHoldTimeSec,
    },
  });

  await recordAgentExecution({
    userId: params.userId,
    actionType: "AUTONOMOUS_ANCHOR",
    walletAddress: publicKey,
    displayName: "Agent Session Provisioned",
    verdict: "VERIFIED_COPYABLE",
    solAmount: 0,
    outputSummary: `${updated.executionMode === "paper" ? "Paper Mode" : "Live Mainnet"} · Cap ${updated.guardrails.maxPerTradeSol} SOL/tx`,
    status: "CONFIRMED",
    reason: newlyCreated
      ? `Provisioned isolated Solana session vault (${publicKey.slice(0, 6)}...${publicKey.slice(-4)}) with ${expiryHours}h scoped delegation.`
      : `Activated scoped delegation (${expiryHours}h) on isolated Solana vault.`,
  });

  return { settings: updated, publicKey, newlyCreated };
}

export async function updateUserAgentSettings(
  userId: string,
  patch: Partial<{
    onboardingCompleted: boolean;
    onboardingStep: 1 | 2 | 3 | 4;
    walletProvider: AgentWalletProviderKind;
    connectedOwnerWallet: string | null;
    executionMode: AgentExecutionMode;
    preset: AgentPresetId;
    guardrails: Partial<AgentGuardrailsConfig>;
    veracityRules: Partial<AgentVeracityRulesConfig>;
    notifications: Partial<AgentNotificationsConfig>;
  }>,
): Promise<AgentUserSettings> {
  const current = await getUserAgentSettings(userId);
  let nextGuardrails = { ...current.guardrails };
  let nextVeracity = { ...current.veracityRules };
  let nextPreset: AgentPresetId = patch.preset ?? current.preset;

  if (patch.preset === "conservative" || patch.preset === "balanced") {
    const p = GUARDRAIL_PRESETS[patch.preset];
    nextGuardrails = {
      ...nextGuardrails,
      maxPerTradeSol: p.maxPerTradeSol,
      maxDailySol: p.maxDailySol,
      maxSlippageBps: p.maxSlippageBps,
      sessionExpiryHours: p.sessionExpiryHours,
      expiresAtIso:
        current.delegationStatus === "ACTIVE"
          ? new Date(Date.now() + p.sessionExpiryHours * 3600 * 1000).toISOString()
          : nextGuardrails.expiresAtIso,
    };
    nextVeracity = {
      ...nextVeracity,
      minOrganicProfitPct: p.minOrganicProfitPct,
      minHoldTimeSec: p.minHoldTimeSec,
    };
  }

  if (patch.guardrails) {
    const g = patch.guardrails;
    const perTrade =
      typeof g.maxPerTradeSol === "number" && Number.isFinite(g.maxPerTradeSol)
        ? Math.min(BETA_MAX_SOL_ALLOWANCE, Math.max(0.01, Number(g.maxPerTradeSol.toFixed(2))))
        : nextGuardrails.maxPerTradeSol;
    const daily =
      typeof g.maxDailySol === "number" && Number.isFinite(g.maxDailySol)
        ? Math.min(BETA_MAX_SOL_ALLOWANCE, Math.max(perTrade, Number(g.maxDailySol.toFixed(2))))
        : Math.min(BETA_MAX_SOL_ALLOWANCE, Math.max(perTrade, nextGuardrails.maxDailySol));
    const slippage =
      typeof g.maxSlippageBps === "number" && Number.isFinite(g.maxSlippageBps)
        ? Math.min(500, Math.max(25, Math.round(g.maxSlippageBps)))
        : nextGuardrails.maxSlippageBps;
    const expiryHours =
      typeof g.sessionExpiryHours === "number" && Number.isFinite(g.sessionExpiryHours)
        ? Math.min(720, Math.max(1, Math.round(g.sessionExpiryHours)))
        : nextGuardrails.sessionExpiryHours;

    nextGuardrails = {
      ...nextGuardrails,
      maxPerTradeSol: perTrade,
      maxDailySol: daily,
      maxSlippageBps: slippage,
      sessionExpiryHours: expiryHours,
      expiresAtIso:
        current.delegationStatus === "ACTIVE"
          ? new Date(Date.now() + expiryHours * 3600 * 1000).toISOString()
          : nextGuardrails.expiresAtIso,
      allowedPrograms: [...ALLOWED_SOLANA_PROGRAMS],
    };
    if (!patch.preset) nextPreset = "custom";
  }

  if (patch.veracityRules) {
    const v = patch.veracityRules;
    nextVeracity = {
      minOrganicProfitPct:
        typeof v.minOrganicProfitPct === "number" && Number.isFinite(v.minOrganicProfitPct)
          ? Math.min(95, Math.max(50, Math.round(v.minOrganicProfitPct)))
          : nextVeracity.minOrganicProfitPct,
      minHoldTimeSec:
        typeof v.minHoldTimeSec === "number" && Number.isFinite(v.minHoldTimeSec)
          ? Math.min(120, Math.max(5, Math.round(v.minHoldTimeSec)))
          : nextVeracity.minHoldTimeSec,
      blockWashLoops:
        typeof v.blockWashLoops === "boolean" ? v.blockWashLoops : nextVeracity.blockWashLoops,
      autoRevokeOnDegrade:
        typeof v.autoRevokeOnDegrade === "boolean"
          ? v.autoRevokeOnDegrade
          : nextVeracity.autoRevokeOnDegrade,
      requireManualAboveSol:
        v.requireManualAboveSol === null
          ? null
          : typeof v.requireManualAboveSol === "number" && Number.isFinite(v.requireManualAboveSol)
            ? Math.min(0.1, Math.max(0.005, Number(v.requireManualAboveSol.toFixed(4))))
            : nextVeracity.requireManualAboveSol,
    };
    if (!patch.preset) nextPreset = "custom";
  }

  const nextNotifications: AgentNotificationsConfig = {
    ...current.notifications,
    ...(patch.notifications ?? {}),
  };

  return saveUserAgentSettings({
    ...current,
    onboardingCompleted: patch.onboardingCompleted ?? current.onboardingCompleted,
    onboardingStep: patch.onboardingStep ?? current.onboardingStep,
    walletProvider: patch.walletProvider ?? current.walletProvider,
    connectedOwnerWallet:
      patch.connectedOwnerWallet !== undefined
        ? patch.connectedOwnerWallet
        : current.connectedOwnerWallet,
    executionMode: patch.executionMode ?? current.executionMode,
    preset: nextPreset,
    guardrails: nextGuardrails,
    veracityRules: nextVeracity,
    notifications: nextNotifications,
  });
}

export async function setUserDelegationStatus(
  userId: string,
  action: "pause" | "resume" | "revoke",
): Promise<AgentUserSettings> {
  const current = await getUserAgentSettings(userId);
  const nextStatus: AgentDelegationStatus =
    action === "pause" ? "PAUSED" : action === "resume" ? "ACTIVE" : "REVOKED";

  const expiresAtIso =
    action === "resume"
      ? new Date(Date.now() + current.guardrails.sessionExpiryHours * 3600 * 1000).toISOString()
      : action === "revoke"
        ? null
        : current.guardrails.expiresAtIso;

  const updated = await saveUserAgentSettings({
    ...current,
    delegationStatus: nextStatus,
    guardrails: {
      ...current.guardrails,
      expiresAtIso,
    },
  });

  if (action === "revoke" || action === "pause") {
    await recordAgentExecution({
    userId,
      actionType: "MANDATE_AUTO_REVOKE",
      walletAddress: current.agentPublicKey ?? "session-vault",
      displayName: action === "revoke" ? "Emergency Signer Revoked" : "Autonomous Agent Paused",
      verdict: "STAGED_PNL_REFUSE",
      solAmount: 0,
      outputSummary: action === "revoke" ? "Signer access revoked immediately" : "Execution paused",
      status: "CONFIRMED",
      reason:
        action === "revoke"
          ? "User triggered Emergency Revoke Signer from Agent Settings. All autonomous execution is halted."
          : "User paused autonomous execution from Agent Settings.",
    });
  }

  return updated;
}

export async function withdrawFromUserVault(params: {
  userId: string;
  destinationAddress: string;
}): Promise<{
  signature: string;
  explorerUrl: string;
  withdrawnSol: number;
  destinationAddress: string;
}> {
  const kp = await loadUserVaultKeypair(params.userId);
  if (!kp) {
    throw new Error("No isolated session vault exists for this user yet.");
  }

  let destPubkey: PublicKey;
  try {
    destPubkey = new PublicKey(params.destinationAddress.trim());
  } catch {
    throw new Error("Enter a valid Solana destination wallet address.");
  }

  const connection = new Connection(getRpcUrl(), "confirmed");
  const network = getNetwork();
  const lamports = await connection.getBalance(kp.publicKey, "confirmed");
  const feeReserve = 10_000; // 0.00001 SOL for base + priority fee
  if (lamports <= feeReserve) {
    throw new Error("Vault balance is too low to withdraw after Solana network fee.");
  }

  const transferLamports = lamports - feeReserve;
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 }));
  tx.add(
    SystemProgram.transfer({
      fromPubkey: kp.publicKey,
      toPubkey: destPubkey,
      lamports: transferLamports,
    }),
  );

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = kp.publicKey;
  tx.sign(kp);

  const signature = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    maxRetries: 3,
  });
  await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    "confirmed",
  );

  const withdrawnSol = Number((transferLamports / LAMPORTS_PER_SOL).toFixed(6));
  const explorerUrl = explorerTxUrl(signature, network);

  await recordAgentExecution({
    userId: params.userId,
    actionType: "AUTONOMOUS_ANCHOR",
    walletAddress: destPubkey.toBase58(),
    displayName: "Vault Withdrawal",
    verdict: "VERIFIED_COPYABLE",
    solAmount: withdrawnSol,
    outputSummary: `Withdrew ${withdrawnSol} SOL back to owner wallet`,
    status: "CONFIRMED",
    txSignature: signature,
    explorerUrl,
    reason: `Swept ${withdrawnSol} SOL from isolated session vault to ${destPubkey.toBase58().slice(0, 6)}...${destPubkey.toBase58().slice(-4)}.`,
  });

  return {
    signature,
    explorerUrl,
    withdrawnSol,
    destinationAddress: destPubkey.toBase58(),
  };
}

export function evaluateUserPolicyGate(params: {
  settings: AgentUserSettings;
  audit: VouchaAuditResult;
  requestedSol: number;
  spentLast24hSol: number;
}): { allowed: true } | { allowed: false; reason: string } {
  const { settings, audit, requestedSol, spentLast24hSol } = params;

  if (settings.delegationStatus === "PAUSED") {
    return {
      allowed: false,
      reason: "Blocked by Settings: Autonomous Agent is currently PAUSED.",
    };
  }
  if (settings.delegationStatus === "REVOKED") {
    return {
      allowed: false,
      reason: "Blocked by Settings: Signer delegation was REVOKED. Re-approve in Agent Settings.",
    };
  }
  if (
    settings.guardrails.expiresAtIso &&
    Date.now() > Date.parse(settings.guardrails.expiresAtIso)
  ) {
    return {
      allowed: false,
      reason: "Blocked by Policy: Scoped session delegation has expired. Renew in Agent Settings.",
    };
  }

  const orprPct = Math.round((audit.organic_profit_ratio ?? 0) * 100);
  if (orprPct < settings.veracityRules.minOrganicProfitPct) {
    return {
      allowed: false,
      reason: `Blocked by Veracity Rule: Organic profit share is ${orprPct}%, below your ${settings.veracityRules.minOrganicProfitPct}% floor.`,
    };
  }

  if (audit.median_copy_window_sec !== null && audit.median_copy_window_sec < settings.veracityRules.minHoldTimeSec) {
    return {
      allowed: false,
      reason: `Blocked by Copy-Window Rule: Median hold time is ${Math.round(audit.median_copy_window_sec)}s, below your ${settings.veracityRules.minHoldTimeSec}s minimum.`,
    };
  }

  if (
    settings.veracityRules.blockWashLoops &&
    audit.flags.some((f) => f.code === "WASH_LOOP_DETECTED")
  ) {
    return {
      allowed: false,
      reason: "Blocked by Veracity Rule: Wash-trading loop detected on this wallet.",
    };
  }

  if (requestedSol > settings.guardrails.maxPerTradeSol) {
    return {
      allowed: false,
      reason: `Blocked by Spend Cap: Requested ${requestedSol} SOL exceeds your ${settings.guardrails.maxPerTradeSol} SOL per-trade limit.`,
    };
  }

  if (spentLast24hSol + requestedSol > settings.guardrails.maxDailySol + 1e-9) {
    return {
      allowed: false,
      reason: `Blocked by Daily Budget: ${spentLast24hSol.toFixed(4)} SOL already used in 24h (cap ${settings.guardrails.maxDailySol} SOL).`,
    };
  }

  if (
    settings.veracityRules.requireManualAboveSol !== null &&
    requestedSol > settings.veracityRules.requireManualAboveSol
  ) {
    return {
      allowed: false,
      reason: `Manual approval required: ${requestedSol} SOL exceeds your ${settings.veracityRules.requireManualAboveSol} SOL auto-execute threshold.`,
    };
  }

  return { allowed: true };
}

export async function getEffectiveSignerForUser(userId: string): Promise<{
  keypair: Keypair | null;
  source: "user_vault" | "none";
}> {
  const userKp = await loadUserVaultKeypair(userId);
  if (userKp) return { keypair: userKp, source: "user_vault" };
  return { keypair: null, source: "none" };
}

export async function linkTelegramIdentityForUser(
  userId: string,
  telegramHandle?: string | null,
): Promise<AgentUserSettings> {
  const current = await getUserAgentSettings(userId);
  return saveUserAgentSettings({
    ...current,
    notifications: {
      ...current.notifications,
      telegramLinked: true,
      telegramHandle: telegramHandle
        ? `@${telegramHandle.replace(/^@+/, "")}`
        : current.notifications.telegramHandle,
    },
  });
}

export function getPrivyIntegrationStatus(): {
  configured: boolean;
  appIdPresent: boolean;
  providerLabel: string;
} {
  const appIdPresent = Boolean(process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim());
  const secretPresent = Boolean(process.env.PRIVY_APP_SECRET?.trim());
  return {
    configured: appIdPresent && secretPresent,
    appIdPresent,
    providerLabel:
      appIdPresent && secretPresent
        ? "Privy TEE Delegated Wallet"
        : "Voucha Isolated Session Vault (AES-256-GCM)",
  };
}

export async function getUserAgentDashboardState(userId: string) {
  const [settings, spentLast24hSol, mandates, executions, solUsdPrice] = await Promise.all([
    getUserAgentSettings(userId),
    getSpentLast24hSol(userId),
    listAgentMandates(userId),
    listAgentExecutions(userId, 30),
    getLiveSolUsdPrice(),
  ]);

  const effectiveSigner = await getEffectiveSignerForUser(userId);
  const publicKey =
    settings.agentPublicKey ?? effectiveSigner.keypair?.publicKey.toBase58() ?? null;
  const network = getNetwork();

  let solBalance: number | null = null;
  if (publicKey) {
    try {
      const connection = new Connection(getRpcUrl(), "confirmed");
      const lamports = await connection.getBalance(new PublicKey(publicKey), "confirmed");
      solBalance = Number((lamports / LAMPORTS_PER_SOL).toFixed(6));
    } catch {
      solBalance = null;
    }
  }

  const maxPerTradeSol = settings.guardrails.maxPerTradeSol || AGENT_HARD_MAX_PER_TRADE_SOL;
  const maxDailySol = settings.guardrails.maxDailySol || AGENT_HARD_MAX_DAILY_SOL;

  return {
    authenticated: hasConnectedPersistentIdentity(settings),
    solUsdPrice,
    betaMaxSolAllowance: BETA_MAX_SOL_ALLOWANCE,
    settings,
    wallet: {
      configured: Boolean(publicKey),
      signerSource: effectiveSigner.source,
      publicKey,
      solBalance,
      network,
      maxPerTradeSol,
      maxDailySol,
      spentLast24hSol,
      remainingDailySol: Number(Math.max(0, maxDailySol - spentLast24hSol).toFixed(6)),
    },
    privy: getPrivyIntegrationStatus(),
    mandates,
    executions,
  };
}
