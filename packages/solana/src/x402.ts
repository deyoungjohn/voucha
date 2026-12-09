export type SolanaX402Network = "solana-mainnet" | "solana-devnet";

export const USDC_MINTS: Readonly<Record<SolanaX402Network, string>> = {
  "solana-mainnet": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "solana-devnet": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
};

export interface X402GateConfig {
  enabled: boolean;
  payToAddress: string;
  priceUsdc: number; // default: 0.01 ($0.01 USDC)
  network: SolanaX402Network;
  maxTimeoutSeconds?: number;
  description?: string;
}

export interface X402PaymentRequirement {
  scheme: "exact";
  network: SolanaX402Network;
  maxAmountRequired: string; // USDC atomic units (6 decimals; $0.01 = "10000")
  resource: string;
  description: string;
  payTo: string;
  asset: string;
  maxTimeoutSeconds: number;
}

export interface X402PaymentRequiredBody {
  x402Version: 1;
  error: string;
  accepts: X402PaymentRequirement[];
}

export interface X402PaymentHeaderPayload {
  x402Version: 1;
  scheme: "exact";
  network: SolanaX402Network;
  payload: {
    signature: string;
    payer: string;
    amountAtomic: string;
    mint: string;
    payTo: string;
  };
}

export interface X402VerificationResult {
  allowed: boolean;
  status: 200 | 402;
  mode: "free_tier" | "paid_x402" | "payment_required";
  headers: Record<string, string>;
  challengeBody?: X402PaymentRequiredBody;
  receipt?: {
    signature: string;
    payer: string;
    amountUsdc: number;
    network: SolanaX402Network;
  };
  error?: string;
}

export type OnchainPaymentVerifier = (
  payment: X402PaymentHeaderPayload,
  requiredAtomic: bigint,
) => Promise<boolean>;

export interface X402ReplayStore {
  has(signature: string): Promise<boolean> | boolean;
  claim(signature: string): Promise<boolean> | boolean;
}

export function usdcToAtomicUnits(priceUsdc: number): bigint {
  return BigInt(Math.round(priceUsdc * 1_000_000));
}

export function buildX402PaymentRequired(params: {
  config: X402GateConfig;
  resourceUrl: string;
  error?: string;
}): {
  body: X402PaymentRequiredBody;
  headers: Record<string, string>;
} {
  const requiredAtomic = usdcToAtomicUnits(params.config.priceUsdc);
  const requirement: X402PaymentRequirement = {
    scheme: "exact",
    network: params.config.network,
    maxAmountRequired: requiredAtomic.toString(),
    resource: params.resourceUrl,
    description:
      params.config.description ??
      `Voucha Deep Solana Wallet Forensic Audit ($${params.config.priceUsdc.toFixed(2)} USDC)`,
    payTo: params.config.payToAddress,
    asset: USDC_MINTS[params.config.network],
    maxTimeoutSeconds: params.config.maxTimeoutSeconds ?? 60,
  };

  const body: X402PaymentRequiredBody = {
    x402Version: 1,
    error: params.error ?? "Payment Required",
    accepts: [requirement],
  };

  const encodedHeader = Buffer.from(JSON.stringify(body), "utf8").toString("base64");
  return {
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Payment-Required": encodedHeader,
    },
  };
}

export function encodeX402PaymentHeader(payment: X402PaymentHeaderPayload): string {
  return Buffer.from(JSON.stringify(payment), "utf8").toString("base64");
}

export function parseX402PaymentHeader(headerValue: string): X402PaymentHeaderPayload | null {
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  let rawJson = trimmed;
  if (!trimmed.startsWith("{")) {
    try {
      rawJson = Buffer.from(trimmed, "base64").toString("utf8");
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(rawJson) as Partial<X402PaymentHeaderPayload>;
    if (
      parsed.x402Version !== 1 ||
      parsed.scheme !== "exact" ||
      (parsed.network !== "solana-mainnet" && parsed.network !== "solana-devnet") ||
      !parsed.payload ||
      typeof parsed.payload.signature !== "string" ||
      typeof parsed.payload.payer !== "string" ||
      typeof parsed.payload.amountAtomic !== "string" ||
      typeof parsed.payload.mint !== "string" ||
      typeof parsed.payload.payTo !== "string"
    ) {
      return null;
    }
    return parsed as X402PaymentHeaderPayload;
  } catch {
    return null;
  }
}

/**
 * Evaluates an incoming HTTP request against the Solana x402 USDC payment gate.
 * Supports free-tier bypass when `config.enabled === false`, exact USDC amount/mint/recipient
 * validation, replay protection via `consumedSignatures`, and optional onchain tx verification.
 */
export async function verifyX402Payment(params: {
  paymentHeader?: string | null;
  config: X402GateConfig;
  resourceUrl: string;
  consumedSignatures?: Set<string>;
  replayStore?: X402ReplayStore;
  onchainVerifier?: OnchainPaymentVerifier;
}): Promise<X402VerificationResult> {
  const { config, resourceUrl, consumedSignatures, replayStore, onchainVerifier } = params;

  if (!config.enabled) {
    return {
      allowed: true,
      status: 200,
      mode: "free_tier",
      headers: { "X-Voucha-Payment-Mode": "free-tier" },
    };
  }

  if (!params.paymentHeader) {
    const challenge = buildX402PaymentRequired({
      config,
      resourceUrl,
      error: "Missing X-PAYMENT header for x402 Solana USDC deep audit.",
    });
    return {
      allowed: false,
      status: 402,
      mode: "payment_required",
      headers: challenge.headers,
      challengeBody: challenge.body,
      error: challenge.body.error,
    };
  }

  const parsed = parseX402PaymentHeader(params.paymentHeader);
  if (!parsed) {
    const challenge = buildX402PaymentRequired({
      config,
      resourceUrl,
      error: "Malformed X-PAYMENT header payload.",
    });
    return {
      allowed: false,
      status: 402,
      mode: "payment_required",
      headers: challenge.headers,
      challengeBody: challenge.body,
      error: challenge.body.error,
    };
  }

  const expectedMint = USDC_MINTS[config.network];
  const requiredAtomic = usdcToAtomicUnits(config.priceUsdc);

  let paidAtomic: bigint;
  try {
    paidAtomic = BigInt(parsed.payload.amountAtomic);
  } catch {
    paidAtomic = -1n;
  }

  const validationError =
    parsed.network !== config.network
      ? `Network mismatch: expected ${config.network}, got ${parsed.network}.`
      : parsed.payload.mint !== expectedMint
        ? `Mint mismatch: expected USDC mint ${expectedMint}.`
        : parsed.payload.payTo !== config.payToAddress
          ? `Recipient mismatch: expected payTo ${config.payToAddress}.`
          : paidAtomic < requiredAtomic
            ? `Insufficient payment: required ${requiredAtomic.toString()} atomic USDC, got ${parsed.payload.amountAtomic}.`
            : consumedSignatures?.has(parsed.payload.signature)
              ? `Payment signature ${parsed.payload.signature} has already been redeemed.`
              : null;

  if (validationError) {
    const challenge = buildX402PaymentRequired({
      config,
      resourceUrl,
      error: validationError,
    });
    return {
      allowed: false,
      status: 402,
      mode: "payment_required",
      headers: challenge.headers,
      challengeBody: challenge.body,
      error: validationError,
    };
  }

  if (replayStore && (await replayStore.has(parsed.payload.signature))) {
    const errMsg = `Payment signature ${parsed.payload.signature} has already been redeemed.`;
    const challenge = buildX402PaymentRequired({
      config,
      resourceUrl,
      error: errMsg,
    });
    return {
      allowed: false,
      status: 402,
      mode: "payment_required",
      headers: challenge.headers,
      challengeBody: challenge.body,
      error: errMsg,
    };
  }

  if (onchainVerifier) {
    const confirmed = await onchainVerifier(parsed, requiredAtomic);
    if (!confirmed) {
      const challenge = buildX402PaymentRequired({
        config,
        resourceUrl,
        error: "Onchain Solana USDC transfer verification failed.",
      });
      return {
        allowed: false,
        status: 402,
        mode: "payment_required",
        headers: challenge.headers,
        challengeBody: challenge.body,
        error: challenge.body.error,
      };
    }
  }

  if (replayStore) {
    const claimed = await replayStore.claim(parsed.payload.signature);
    if (!claimed) {
      const errMsg = `Payment signature ${parsed.payload.signature} has already been redeemed.`;
      const challenge = buildX402PaymentRequired({
        config,
        resourceUrl,
        error: errMsg,
      });
      return {
        allowed: false,
        status: 402,
        mode: "payment_required",
        headers: challenge.headers,
        challengeBody: challenge.body,
        error: errMsg,
      };
    }
  }

  consumedSignatures?.add(parsed.payload.signature);

  const receipt = {
    signature: parsed.payload.signature,
    payer: parsed.payload.payer,
    amountUsdc: Number(paidAtomic) / 1_000_000,
    network: parsed.network,
  };

  return {
    allowed: true,
    status: 200,
    mode: "paid_x402",
    headers: {
      "X-Payment-Response": Buffer.from(JSON.stringify(receipt), "utf8").toString("base64"),
      "X-Voucha-Payment-Mode": "x402-solana-usdc",
    },
    receipt,
  };
}
