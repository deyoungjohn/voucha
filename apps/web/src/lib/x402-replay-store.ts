import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { SolanaX402Network, X402ReplayStore } from "@voucha/solana";

const REPLAY_FILENAME = "x402-consumed-signatures.json";
// Retain redeemed signatures for 24h (well above 2x DEFAULT_X402_MAX_TX_AGE_SEC = 600s)
const REPLAY_TTL_MS = 24 * 60 * 60 * 1000;

interface ReplayStoreFile {
  updatedAtIso: string;
  signatures: Record<string, number>;
}

let replayLock: Promise<unknown> = Promise.resolve();

function withReplayLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = replayLock.catch(() => undefined).then(fn);
  replayLock = next;
  return next;
}

function getReplayFilePath(): string {
  return path.resolve(process.cwd(), "data", REPLAY_FILENAME);
}

async function readReplayFile(): Promise<Record<string, number>> {
  try {
    const raw = await fsp.readFile(getReplayFilePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<ReplayStoreFile>;
    if (parsed.signatures && typeof parsed.signatures === "object") {
      return parsed.signatures;
    }
    return {};
  } catch {
    return {};
  }
}

async function writeReplayFile(signatures: Record<string, number>): Promise<void> {
  const fullPath = getReplayFilePath();
  await fsp.mkdir(path.dirname(fullPath), { recursive: true });
  const nonce = crypto.randomBytes(6).toString("hex");
  const tmp = `${fullPath}.${process.pid}.${Date.now()}.${nonce}.tmp`;
  const payload: ReplayStoreFile = {
    updatedAtIso: new Date().toISOString(),
    signatures,
  };
  await fsp.writeFile(tmp, JSON.stringify(payload, null, 2), "utf8");
  await fsp.rename(tmp, fullPath);
}

function pruneExpired(signatures: Record<string, number>, nowMs: number): Record<string, number> {
  const cutoff = nowMs - REPLAY_TTL_MS;
  const pruned: Record<string, number> = {};
  for (const [sig, ts] of Object.entries(signatures)) {
    if (typeof ts === "number" && ts >= cutoff) {
      pruned[sig] = ts;
    }
  }
  return pruned;
}

export const x402ReplayStore: X402ReplayStore = {
  async has(signature: string): Promise<boolean> {
    const sig = signature.trim();
    if (!sig) return false;
    return withReplayLock(async () => {
      const map = pruneExpired(await readReplayFile(), Date.now());
      return Object.prototype.hasOwnProperty.call(map, sig);
    });
  },

  async claim(signature: string): Promise<boolean> {
    const sig = signature.trim();
    if (!sig) return false;
    return withReplayLock(async () => {
      const nowMs = Date.now();
      const map = pruneExpired(await readReplayFile(), nowMs);
      if (Object.prototype.hasOwnProperty.call(map, sig)) {
        return false;
      }
      map[sig] = nowMs;
      await writeReplayFile(map);
      return true;
    });
  },
};

export function getX402RpcUrl(network: SolanaX402Network): string {
  if (network === "solana-devnet") {
    return (
      process.env.SOLANA_DEVNET_RPC_URL?.trim() ||
      "https://api.devnet.solana.com"
    );
  }
  return (
    process.env.SOLANA_RPC_URL?.trim() ||
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() ||
    "https://api.mainnet-beta.solana.com"
  );
}
