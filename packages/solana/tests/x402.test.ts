import { describe, expect, it, vi } from "vitest";
import {
  USDC_MINTS,
  encodeX402PaymentHeader,
  usdcToAtomicUnits,
  verifyX402Payment,
  type X402GateConfig,
} from "../src/x402.js";

const CONFIG: X402GateConfig = {
  enabled: true,
  payToAddress: "VouchaTreasury111111111111111111111111111111",
  priceUsdc: 0.01,
  network: "solana-devnet",
};

describe("Solana x402 USDC Payment Gate", () => {
  it("converts $0.01 USDC to 10000 atomic units and bypasses cleanly in free-tier mode", async () => {
    expect(usdcToAtomicUnits(0.01)).toBe(10000n);

    const res = await verifyX402Payment({
      config: { ...CONFIG, enabled: false },
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
    });
    expect(res.allowed).toBe(true);
    expect(res.status).toBe(200);
    expect(res.mode).toBe("free_tier");
  });

  it("returns HTTP 402 Payment Required challenge when X-PAYMENT header is missing", async () => {
    const res = await verifyX402Payment({
      config: CONFIG,
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
    });
    expect(res.allowed).toBe(false);
    expect(res.status).toBe(402);
    expect(res.challengeBody?.x402Version).toBe(1);
    expect(res.challengeBody?.accepts[0].maxAmountRequired).toBe("10000");
    expect(res.challengeBody?.accepts[0].asset).toBe(USDC_MINTS["solana-devnet"]);
    expect(res.headers["X-Payment-Required"]).toBeTruthy();
  });

  it("accepts a valid $0.01 USDC payment and blocks replay reuse of the same signature", async () => {
    const consumed = new Set<string>();
    const onchainVerifier = vi.fn().mockResolvedValue(true);

    const header = encodeX402PaymentHeader({
      x402Version: 1,
      scheme: "exact",
      network: "solana-devnet",
      payload: {
        signature: "5x402SigValid11111111111111111111111111111111111111",
        payer: "BotWallet11111111111111111111111111111111111",
        amountAtomic: "10000",
        mint: USDC_MINTS["solana-devnet"],
        payTo: CONFIG.payToAddress,
      },
    });

    const first = await verifyX402Payment({
      paymentHeader: header,
      config: CONFIG,
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
      consumedSignatures: consumed,
      onchainVerifier,
    });
    expect(first.allowed).toBe(true);
    expect(first.status).toBe(200);
    expect(first.mode).toBe("paid_x402");
    expect(first.receipt?.amountUsdc).toBe(0.01);
    expect(onchainVerifier).toHaveBeenCalledTimes(1);

    // Replay attempt with the same signature must be rejected with 402
    const replay = await verifyX402Payment({
      paymentHeader: header,
      config: CONFIG,
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
      consumedSignatures: consumed,
      onchainVerifier,
    });
    expect(replay.allowed).toBe(false);
    expect(replay.status).toBe(402);
    expect(replay.error).toMatch(/already been redeemed/);
  });

  it("rejects underpayments and wrong recipient addresses with HTTP 402", async () => {
    const underpaid = encodeX402PaymentHeader({
      x402Version: 1,
      scheme: "exact",
      network: "solana-devnet",
      payload: {
        signature: "sig_underpaid",
        payer: "BotWallet",
        amountAtomic: "5000", // only $0.005
        mint: USDC_MINTS["solana-devnet"],
        payTo: CONFIG.payToAddress,
      },
    });

    const res1 = await verifyX402Payment({
      paymentHeader: underpaid,
      config: CONFIG,
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
    });
    expect(res1.status).toBe(402);
    expect(res1.error).toMatch(/Insufficient payment/);

    const wrongRecipient = encodeX402PaymentHeader({
      x402Version: 1,
      scheme: "exact",
      network: "solana-devnet",
      payload: {
        signature: "sig_wrong_recipient",
        payer: "BotWallet",
        amountAtomic: "10000",
        mint: USDC_MINTS["solana-devnet"],
        payTo: "AttackerWallet11111111111111111111111111111",
      },
    });

    const res2 = await verifyX402Payment({
      paymentHeader: wrongRecipient,
      config: CONFIG,
      resourceUrl: "https://voucha.app/api/audit/Wallet1",
    });
    expect(res2.status).toBe(402);
    expect(res2.error).toMatch(/Recipient mismatch/);
  });
});
