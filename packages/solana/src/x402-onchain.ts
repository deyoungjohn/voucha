import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import type { OnchainPaymentVerifier, X402PaymentHeaderPayload } from "./x402.js";

export const SPL_TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
export const DEFAULT_X402_MAX_TX_AGE_SEC = 300;

export function deriveAssociatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), SPL_TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
  return ata;
}

/**
 * Builds an Associated Token Account `CreateIdempotent` instruction (opcode 1).
 * Safe whether the recipient's USDC ATA already exists or needs creation.
 */
export function buildCreateIdempotentAtaInstruction(params: {
  payer: PublicKey;
  ata: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: params.payer, isSigner: true, isWritable: true },
      { pubkey: params.ata, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: false, isWritable: false },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: SPL_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // CreateIdempotent
  });
}

/**
 * Builds a standard SPL Token `TransferChecked` instruction (opcode 12).
 */
export function buildSplTransferCheckedInstruction(params: {
  sourceAta: PublicKey;
  mint: PublicKey;
  destinationAta: PublicKey;
  owner: PublicKey;
  amountAtomic: bigint;
  decimals: number;
}): TransactionInstruction {
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0); // TransferChecked opcode
  data.writeBigUInt64LE(params.amountAtomic, 1);
  data.writeUInt8(params.decimals, 9);

  return new TransactionInstruction({
    programId: SPL_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: params.sourceAta, isSigner: false, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: params.destinationAta, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export interface TokenBalanceEntry {
  mint: string;
  owner?: string;
  uiTokenAmount?: {
    amount?: string;
  };
}

export interface ParsedX402TransactionLike {
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    preTokenBalances?: TokenBalanceEntry[] | null;
    postTokenBalances?: TokenBalanceEntry[] | null;
  } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<{
        signer?: boolean;
        pubkey: PublicKey | string;
      }>;
    };
  };
}

/**
 * Pure helper that computes the net atomic SPL token delta received by `payToOwner`
 * for `mint` between preTokenBalances and postTokenBalances.
 */
export function computeRecipientSplDelta(params: {
  preTokenBalances?: TokenBalanceEntry[] | null;
  postTokenBalances?: TokenBalanceEntry[] | null;
  payToOwner: string;
  mint: string;
}): bigint {
  const sumFor = (entries?: TokenBalanceEntry[] | null): bigint => {
    if (!entries) return 0n;
    let total = 0n;
    for (const entry of entries) {
      if (entry.mint === params.mint && entry.owner === params.payToOwner) {
        const raw = entry.uiTokenAmount?.amount;
        if (raw) {
          try {
            total += BigInt(raw);
          } catch {
            // ignore malformed entry
          }
        }
      }
    }
    return total;
  };

  return sumFor(params.postTokenBalances) - sumFor(params.preTokenBalances);
}

/**
 * Pure verification of a fetched Solana parsed transaction for x402 payment:
 * 1. Transaction succeeded onchain (`meta.err == null`)
 * 2. Transaction `blockTime` is present and within `maxTxAgeSec` (default 300s)
 * 3. `payment.payload.payer` is an actual signer of the transaction
 * 4. `payment.payload.payTo` received `>= requiredAtomic` of `payment.payload.mint`
 */
export function verifyParsedX402Transaction(params: {
  tx: ParsedX402TransactionLike | null | undefined;
  payment: X402PaymentHeaderPayload;
  requiredAtomic: bigint;
  nowSec?: number;
  maxTxAgeSec?: number;
}): boolean {
  const { tx, payment, requiredAtomic } = params;
  if (!tx || tx.meta?.err) return false;

  const maxAge = params.maxTxAgeSec ?? DEFAULT_X402_MAX_TX_AGE_SEC;
  const nowSec = params.nowSec ?? Date.now() / 1000;
  if (
    typeof tx.blockTime !== "number" ||
    !Number.isFinite(tx.blockTime) ||
    Math.abs(nowSec - tx.blockTime) > maxAge
  ) {
    return false;
  }

  const accountKeys = tx.transaction?.message?.accountKeys ?? [];
  const signers = accountKeys
    .filter((k) => Boolean(k.signer))
    .map((k) => (typeof k.pubkey === "string" ? k.pubkey : k.pubkey.toBase58()));
  const expectedPayer = payment.payload.payer?.trim();
  if (!expectedPayer || !signers.includes(expectedPayer)) {
    return false;
  }

  const delta = computeRecipientSplDelta({
    preTokenBalances: tx.meta?.preTokenBalances ?? null,
    postTokenBalances: tx.meta?.postTokenBalances ?? null,
    payToOwner: payment.payload.payTo,
    mint: payment.payload.mint,
  });
  return delta >= requiredAtomic;
}

/**
 * Creates a real Solana RPC onchain verifier for x402 USDC payments.
 * Confirms the transaction succeeded, is recent (`<= 300s`), was signed by `payer`,
 * and delivered `>= requiredAtomic` of the expected USDC mint to `payTo`.
 */
export function createSolanaOnchainX402Verifier(
  rpcUrl: string,
  options?: { maxTxAgeSec?: number },
): OnchainPaymentVerifier {
  const connection = new Connection(rpcUrl, "confirmed");

  return async (
    payment: X402PaymentHeaderPayload,
    requiredAtomic: bigint,
  ): Promise<boolean> => {
    const sig = payment.payload.signature?.trim();
    if (!sig || sig.length < 32) return false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const tx = await connection.getParsedTransaction(sig, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
        if (tx) {
          return verifyParsedX402Transaction({
            tx: tx as unknown as ParsedX402TransactionLike,
            payment,
            requiredAtomic,
            maxTxAgeSec: options?.maxTxAgeSec,
          });
        }
      } catch {
        // retry transient RPC lag
      }
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
    return false;
  };
}

/**
 * Signs and broadcasts a real SPL USDC transfer from `payerKeypair` to `payToAddress`.
 */
export async function sendSplUsdcPayment(params: {
  rpcUrl: string;
  payerKeypair: Keypair;
  payToAddress: string;
  mintAddress: string;
  amountAtomic: bigint;
  decimals?: number;
  isMainnet?: boolean;
  priorityMicroLamports?: number;
}): Promise<{ signature: string; explorerUrl: string }> {
  const connection = new Connection(params.rpcUrl, "confirmed");
  const mint = new PublicKey(params.mintAddress);
  const payTo = new PublicKey(params.payToAddress);
  const payer = params.payerKeypair.publicKey;
  const decimals = params.decimals ?? 6;

  const sourceAta = deriveAssociatedTokenAddress(payer, mint);
  const destinationAta = deriveAssociatedTokenAddress(payTo, mint);

  const latest = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: payer,
    blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight,
  });

  // Modest priority fee (~0.000006 SOL) so Mainnet leaders land the tx reliably in 1-2s
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }));
  tx.add(
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: params.priorityMicroLamports ?? 100_000,
    }),
  );
  tx.add(
    buildCreateIdempotentAtaInstruction({
      payer,
      ata: destinationAta,
      owner: payTo,
      mint,
    }),
  );
  tx.add(
    buildSplTransferCheckedInstruction({
      sourceAta,
      mint,
      destinationAta,
      owner: payer,
      amountAtomic: params.amountAtomic,
      decimals,
    }),
  );

  tx.sign(params.payerKeypair);
  const rawTx = tx.serialize();

  // Pure HTTP broadcast + polling (avoids WebSocket 403 errors on HTTP-only RPCs like Alchemy)
  const signature = await connection.sendRawTransaction(rawTx, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 5,
  });

  const deadline = Date.now() + 45_000;
  let lastResend = Date.now();
  while (Date.now() < deadline) {
    const statuses = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    const status = statuses.value[0];
    if (status?.err) {
      throw new Error(`Mainnet USDC transfer failed onchain: ${JSON.stringify(status.err)}`);
    }
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
      const clusterQuery = params.isMainnet === false ? "?cluster=devnet" : "";
      return {
        signature,
        explorerUrl: `https://explorer.solana.com/tx/${signature}${clusterQuery}`,
      };
    }

    if (Date.now() - lastResend > 6_000) {
      try {
        await connection.sendRawTransaction(rawTx, {
          skipPreflight: true,
          maxRetries: 2,
        });
      } catch {
        // ignore duplicate resend errors
      }
      lastResend = Date.now();
    }
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }

  throw new Error(`Timed out waiting for Solana USDC confirmation (sig: ${signature})`);
}
