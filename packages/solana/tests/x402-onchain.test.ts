import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { USDC_MINTS, type X402PaymentHeaderPayload } from "../src/x402.js";
import {
  SPL_TOKEN_PROGRAM_ID,
  buildCreateIdempotentAtaInstruction,
  buildSplTransferCheckedInstruction,
  computeRecipientSplDelta,
  deriveAssociatedTokenAddress,
  verifyParsedX402Transaction,
} from "../src/x402-onchain.js";

describe("x402 onchain SPL USDC helpers", () => {
  it("derives a deterministic Associated Token Account and encodes TransferChecked", () => {
    const owner = Keypair.generate().publicKey;
    const recipient = Keypair.generate().publicKey;
    const usdcMint = new PublicKey(USDC_MINTS["solana-mainnet"]);

    const srcAta = deriveAssociatedTokenAddress(owner, usdcMint);
    const dstAta = deriveAssociatedTokenAddress(recipient, usdcMint);
    expect(srcAta.toBase58()).not.toBe(dstAta.toBase58());
    expect(deriveAssociatedTokenAddress(owner, usdcMint).toBase58()).toBe(srcAta.toBase58());

    const createIx = buildCreateIdempotentAtaInstruction({
      payer: owner,
      ata: dstAta,
      owner: recipient,
      mint: usdcMint,
    });
    expect(createIx.data).toEqual(Buffer.from([1]));
    expect(createIx.keys).toHaveLength(6);

    const transferIx = buildSplTransferCheckedInstruction({
      sourceAta: srcAta,
      mint: usdcMint,
      destinationAta: dstAta,
      owner,
      amountAtomic: 10_000n,
      decimals: 6,
    });
    expect(transferIx.programId.toBase58()).toBe(SPL_TOKEN_PROGRAM_ID.toBase58());
    expect(transferIx.data.readUInt8(0)).toBe(12);
    expect(transferIx.data.readBigUInt64LE(1)).toBe(10_000n);
    expect(transferIx.data.readUInt8(9)).toBe(6);
  });

  it("computes exact net SPL USDC delta received by payTo owner", () => {
    const mint = USDC_MINTS["solana-mainnet"];
    const payTo = "TreasuryWallet11111111111111111111111111111";

    const delta = computeRecipientSplDelta({
      preTokenBalances: [{ mint, owner: payTo, uiTokenAmount: { amount: "50000" } }],
      postTokenBalances: [{ mint, owner: payTo, uiTokenAmount: { amount: "60000" } }],
      payToOwner: payTo,
      mint,
    });
    expect(delta).toBe(10_000n);

    // Works when recipient ATA was newly created (absent in preTokenBalances)
    const firstTransferDelta = computeRecipientSplDelta({
      preTokenBalances: [],
      postTokenBalances: [{ mint, owner: payTo, uiTokenAmount: { amount: "10000" } }],
      payToOwner: payTo,
      mint,
    });
    expect(firstTransferDelta).toBe(10_000n);
  });

  it("enforces blockTime recency (<=300s) and payer-signer binding in verifyParsedX402Transaction", () => {
    const mint = USDC_MINTS["solana-mainnet"];
    const payTo = "TreasuryWallet11111111111111111111111111111";
    const payer = Keypair.generate().publicKey;
    const otherSigner = Keypair.generate().publicKey;
    const nowSec = 1_765_000_000;

    const payment: X402PaymentHeaderPayload = {
      x402Version: 1,
      scheme: "exact",
      network: "solana-mainnet",
      payload: {
        signature: "5FakeSig111111111111111111111111111111111111111111111111111111111111",
        payer: payer.toBase58(),
        amountAtomic: "10000",
        mint,
        payTo,
      },
    };

    const validTx = {
      blockTime: nowSec - 30,
      meta: {
        err: null,
        preTokenBalances: [{ mint, owner: payTo, uiTokenAmount: { amount: "10000" } }],
        postTokenBalances: [{ mint, owner: payTo, uiTokenAmount: { amount: "20000" } }],
      },
      transaction: {
        message: {
          accountKeys: [{ pubkey: payer, signer: true }],
        },
      },
    };

    // Valid recent tx signed by payer
    expect(
      verifyParsedX402Transaction({ tx: validTx, payment, requiredAtomic: 10_000n, nowSec }),
    ).toBe(true);

    // Rejects stale tx (> 300s old)
    expect(
      verifyParsedX402Transaction({
        tx: { ...validTx, blockTime: nowSec - 301 },
        payment,
        requiredAtomic: 10_000n,
        nowSec,
      }),
    ).toBe(false);

    // Rejects missing blockTime
    expect(
      verifyParsedX402Transaction({
        tx: { ...validTx, blockTime: null },
        payment,
        requiredAtomic: 10_000n,
        nowSec,
      }),
    ).toBe(false);

    // Rejects tx signed by a different wallet (prevents replaying another user's public transfer)
    expect(
      verifyParsedX402Transaction({
        tx: {
          ...validTx,
          transaction: {
            message: {
              accountKeys: [
                { pubkey: otherSigner, signer: true },
                { pubkey: payer, signer: false },
              ],
            },
          },
        },
        payment,
        requiredAtomic: 10_000n,
        nowSec,
      }),
    ).toBe(false);

    // Rejects failed onchain tx
    expect(
      verifyParsedX402Transaction({
        tx: { ...validTx, meta: { ...validTx.meta, err: { InstructionError: [0, "Custom"] } } },
        payment,
        requiredAtomic: 10_000n,
        nowSec,
      }),
    ).toBe(false);
  });
});
