import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { USDC_MINTS } from "../src/x402.js";
import {
  SPL_TOKEN_PROGRAM_ID,
  buildCreateIdempotentAtaInstruction,
  buildSplTransferCheckedInstruction,
  computeRecipientSplDelta,
  deriveAssociatedTokenAddress,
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
});
