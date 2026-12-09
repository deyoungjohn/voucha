import crypto from "node:crypto";

export interface VerifiedPrivyClaims {
  userId: string;
  appId: string;
  exp: number;
}

export interface AuthoritativePrivyAccount {
  userId: string;
  solanaWalletAddress: string | null;
  delegated: boolean;
}

interface JwkKey {
  kid?: string;
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  alg?: string;
}

let cachedJwks: { appId: string; keys: JwkKey[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 15 * 60 * 1000;

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

function getPrivyServerConfig(): { appId: string; appSecret: string } {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  const appSecret = process.env.PRIVY_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    throw new Error("Privy server credentials (NEXT_PUBLIC_PRIVY_APP_ID / PRIVY_APP_SECRET) are not configured.");
  }
  return { appId, appSecret };
}

async function fetchPrivyJwks(appId: string, forceRefresh = false): Promise<JwkKey[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedJwks &&
    cachedJwks.appId === appId &&
    now - cachedJwks.fetchedAt < JWKS_TTL_MS
  ) {
    return cachedJwks.keys;
  }

  const res = await fetch(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}/jwks.json`, {
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Privy JWKS (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedJwks = { appId, keys, fetchedAt: now };
  return keys;
}

/**
 * Verifies a Privy ES256 access token server-side against Privy's live JWKS.
 */
export async function verifyPrivyAccessToken(token: string): Promise<VerifiedPrivyClaims> {
  const { appId } = getPrivyServerConfig();
  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed Privy access token.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8")) as {
    iss?: string;
    aud?: string | string[];
    sub?: string;
    exp?: number;
    nbf?: number;
  };

  if (header.alg !== "ES256") {
    throw new Error("Unsupported Privy JWT algorithm.");
  }
  if (payload.iss !== "privy.io") {
    throw new Error("Invalid Privy JWT issuer.");
  }
  const audMatches = Array.isArray(payload.aud)
    ? payload.aud.includes(appId)
    : payload.aud === appId;
  if (!audMatches) {
    throw new Error("Privy JWT audience mismatch.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Privy access token has expired.");
  }
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) {
    throw new Error("Privy access token is not yet valid.");
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    throw new Error("Privy JWT missing subject.");
  }

  let keys = await fetchPrivyJwks(appId, false);
  let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!jwk) {
    keys = await fetchPrivyJwks(appId, true);
    jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  }
  if (!jwk) {
    throw new Error("No matching Privy JWKS key found.");
  }

  const publicKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = base64UrlDecode(sigB64);

  // JWS ES256 uses IEEE P1363 signature format (r || s)
  const valid = crypto.verify(
    "sha256",
    signingInput,
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    signature,
  );
  if (!valid) {
    throw new Error("Invalid Privy JWT signature.");
  }

  return {
    userId: payload.sub,
    appId,
    exp: payload.exp,
  };
}

/**
 * Fetches the authoritative linked Solana wallet and delegation status from Privy's Server API.
 */
export async function fetchAuthoritativePrivyAccount(
  privyUserId: string,
): Promise<AuthoritativePrivyAccount> {
  const { appId, appSecret } = getPrivyServerConfig();
  const basicAuth = Buffer.from(`${appId}:${appSecret}`, "utf8").toString("base64");
  const res = await fetch(
    `https://auth.privy.io/api/v1/users/${encodeURIComponent(privyUserId)}`,
    {
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "privy-app-id": appId,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Privy user lookup failed (HTTP ${res.status}).`);
  }

  const user = (await res.json()) as {
    id?: string;
    linked_accounts?: Array<{
      type?: string;
      chain_type?: string;
      wallet_client_type?: string;
      address?: string;
      delegated?: boolean;
    }>;
  };

  const accounts = Array.isArray(user.linked_accounts) ? user.linked_accounts : [];
  const solanaWallets = accounts.filter(
    (a) => a.type === "wallet" && a.chain_type === "solana" && typeof a.address === "string",
  );
  const embedded =
    solanaWallets.find((w) => w.wallet_client_type === "privy") ?? solanaWallets[0] ?? null;

  return {
    userId: user.id ?? privyUserId,
    solanaWalletAddress: embedded?.address?.trim() || null,
    delegated: Boolean(embedded?.delegated),
  };
}
