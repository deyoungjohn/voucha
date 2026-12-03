import {
  KNOWN_BONDING_CURVE_PROGRAMS,
  SOLANA_SYSTEM_PROGRAM_ID,
  SPL_TOKEN_2022_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
} from "./launchpads.js";
import type { FetchLike } from "./coingecko-client.js";

export interface SolanaRpcConfig {
  rpcUrl: string;
  fetchFn?: FetchLike;
}

export interface SenderAccountClassification {
  address: string;
  exists: boolean;
  ownerProgram: string | null;
  executable: boolean;
  isBondingCurveProgramVault: boolean;
  matchedLaunchpad: string | null;
  isSystemWallet: boolean;
}

export interface SolFundingSource {
  walletAddress: string;
  funderAddress: string | null;
  fundingSignature: string | null;
  fundingSlot: number | null;
  fundingBlockTimeSec: number | null;
  lamports: number | null;
  solAmount: number | null;
  oldestSignatureChecked: string | null;
  historyTruncated: boolean;
}

interface JsonRpcResponse<T> {
  jsonrpc: string;
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

interface GetAccountInfoResult {
  value: {
    owner: string;
    executable: boolean;
    lamports: number;
    data:
      | [string, string]
      | {
          program?: string;
          parsed?: {
            type?: string;
            info?: {
              owner?: string;
              mint?: string;
            };
          };
        };
  } | null;
}

interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
}

interface ParsedInstruction {
  program?: string;
  programId?: string;
  parsed?: {
    type?: string;
    info?: {
      source?: string;
      destination?: string;
      lamports?: number;
    };
  };
}

interface GetTransactionResult {
  slot: number;
  blockTime: number | null;
  transaction: {
    message: {
      instructions: ParsedInstruction[];
    };
  };
  meta: {
    innerInstructions?: Array<{
      instructions: ParsedInstruction[];
    }>;
  } | null;
}

/**
 * Lightweight Solana JSON-RPC fallback for the two blueprint mitigations:
 * 1. Pre-graduation bonding-curve PDA / vault exclusion (prevents false TRANSFER_SEEDED_SUPPLY).
 * 2. Oldest native SOL gas-funding source lookup (CoinGecko transfers covers SPL only).
 */
export class SolanaRpcFallbackClient {
  private readonly rpcUrl: string;
  private readonly fetchFn: FetchLike;
  private requestId = 1;

  constructor(config: SolanaRpcConfig) {
    if (!config.rpcUrl || config.rpcUrl.trim() === "") {
      throw new Error("SolanaRpcFallbackClient requires a non-empty `rpcUrl`.");
    }
    this.rpcUrl = config.rpcUrl.trim();
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async rpcCall<T>(method: string, params: unknown[]): Promise<T> {
    const id = this.requestId++;
    const response = await this.fetchFn(this.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });

    if (!response.ok) {
      throw new Error(`Solana RPC HTTP error (${response.status}) on ${method}`);
    }

    const payload = (await response.json()) as JsonRpcResponse<T>;
    if (payload.error) {
      throw new Error(`Solana RPC error (${payload.error.code}): ${payload.error.message}`);
    }
    if (payload.result === undefined) {
      throw new Error(`Solana RPC returned empty result for ${method}`);
    }
    return payload.result;
  }

  /**
   * Inspects an inbound SPL transfer sender address via `getAccountInfo` (`jsonParsed`).
   * Handles both direct program-owned PDAs AND SPL Token Accounts whose authority (`info.owner`)
   * is a known bonding-curve program or PDA.
   */
  async classifyTransferSender(senderAddress: string): Promise<SenderAccountClassification> {
    const info = await this.rpcCall<GetAccountInfoResult>("getAccountInfo", [
      senderAddress,
      { encoding: "jsonParsed" },
    ]);

    if (!info.value) {
      return {
        address: senderAddress,
        exists: false,
        ownerProgram: null,
        executable: false,
        isBondingCurveProgramVault: false,
        matchedLaunchpad: null,
        isSystemWallet: false,
      };
    }

    const ownerProgram = info.value.owner;
    let matchedLaunchpad = KNOWN_BONDING_CURVE_PROGRAMS[ownerProgram] ?? null;

    // If the sender is a Token Account (ATA/vault), inspect its authority (`parsed.info.owner`)
    if (
      !matchedLaunchpad &&
      (ownerProgram === SPL_TOKEN_PROGRAM_ID || ownerProgram === SPL_TOKEN_2022_PROGRAM_ID) &&
      typeof info.value.data === "object" &&
      !Array.isArray(info.value.data)
    ) {
      const tokenAccountOwner = info.value.data.parsed?.info?.owner;
      if (tokenAccountOwner && KNOWN_BONDING_CURVE_PROGRAMS[tokenAccountOwner]) {
        matchedLaunchpad = KNOWN_BONDING_CURVE_PROGRAMS[tokenAccountOwner];
      } else if (tokenAccountOwner) {
        // Check if the token account's authority itself is owned by a known bonding-curve program
        const authorityInfo = await this.rpcCall<GetAccountInfoResult>("getAccountInfo", [
          tokenAccountOwner,
          { encoding: "jsonParsed" },
        ]);
        if (authorityInfo.value && KNOWN_BONDING_CURVE_PROGRAMS[authorityInfo.value.owner]) {
          matchedLaunchpad = KNOWN_BONDING_CURVE_PROGRAMS[authorityInfo.value.owner];
        }
      }
    }

    return {
      address: senderAddress,
      exists: true,
      ownerProgram,
      executable: info.value.executable,
      isBondingCurveProgramVault: matchedLaunchpad !== null,
      matchedLaunchpad,
      isSystemWallet: ownerProgram === SOLANA_SYSTEM_PROGRAM_ID && !info.value.executable,
    };
  }

  /**
   * Walks `getSignaturesForAddress` (up to `maxPages`) to find the wallet's oldest
   * transaction and extracts the native SOL funder from `system` `transfer` instructions.
   */
  async getOldestSolFundingSource(
    walletAddress: string,
    options: { pageLimit?: number; maxPages?: number } = {},
  ): Promise<SolFundingSource> {
    const pageLimit = Math.min(1000, Math.max(1, options.pageLimit ?? 1000));
    const maxPages = Math.max(1, options.maxPages ?? 3);

    let before: string | undefined;
    let oldestSig: SignatureInfo | null = null;
    let historyTruncated = false;

    for (let page = 0; page < maxPages; page += 1) {
      const params: Record<string, unknown> = { limit: pageLimit };
      if (before) {
        params.before = before;
      }

      const sigs = await this.rpcCall<SignatureInfo[]>("getSignaturesForAddress", [
        walletAddress,
        params,
      ]);

      if (!sigs || sigs.length === 0) {
        break;
      }

      oldestSig = sigs[sigs.length - 1];
      if (sigs.length < pageLimit) {
        break;
      }

      before = oldestSig.signature;
      if (page === maxPages - 1) {
        historyTruncated = true;
      }
    }

    if (!oldestSig) {
      return {
        walletAddress,
        funderAddress: null,
        fundingSignature: null,
        fundingSlot: null,
        fundingBlockTimeSec: null,
        lamports: null,
        solAmount: null,
        oldestSignatureChecked: null,
        historyTruncated: false,
      };
    }

    const tx = await this.rpcCall<GetTransactionResult | null>("getTransaction", [
      oldestSig.signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
    ]);

    if (!tx) {
      return {
        walletAddress,
        funderAddress: null,
        fundingSignature: oldestSig.signature,
        fundingSlot: oldestSig.slot,
        fundingBlockTimeSec: oldestSig.blockTime,
        lamports: null,
        solAmount: null,
        oldestSignatureChecked: oldestSig.signature,
        historyTruncated,
      };
    }

    const allInstructions: ParsedInstruction[] = [
      ...(tx.transaction.message.instructions ?? []),
      ...(tx.meta?.innerInstructions?.flatMap((inner) => inner.instructions) ?? []),
    ];

    for (const ix of allInstructions) {
      const isSystemProgram =
        ix.program === "system" || ix.programId === SOLANA_SYSTEM_PROGRAM_ID;
      if (
        isSystemProgram &&
        ix.parsed?.type === "transfer" &&
        ix.parsed.info?.destination === walletAddress &&
        ix.parsed.info.source &&
        ix.parsed.info.source !== walletAddress
      ) {
        const lamports = Number(ix.parsed.info.lamports ?? 0);
        return {
          walletAddress,
          funderAddress: ix.parsed.info.source,
          fundingSignature: oldestSig.signature,
          fundingSlot: tx.slot,
          fundingBlockTimeSec: tx.blockTime,
          lamports,
          solAmount: lamports / 1e9,
          oldestSignatureChecked: oldestSig.signature,
          historyTruncated,
        };
      }
    }

    return {
      walletAddress,
      funderAddress: null,
      fundingSignature: oldestSig.signature,
      fundingSlot: tx.slot,
      fundingBlockTimeSec: tx.blockTime,
      lamports: null,
      solAmount: null,
      oldestSignatureChecked: oldestSig.signature,
      historyTruncated,
    };
  }
}
