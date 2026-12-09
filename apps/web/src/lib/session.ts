import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { NextRequest, NextResponse } from "next/server";

export const AGENT_SESSION_COOKIE = "voucha_agent_uid";
const SESSION_USER_ID_RE = /^usr_[a-f0-9]{24}$/;
const TELEGRAM_LINK_TTL_MS = 15 * 60 * 1000; // 15 minutes

function getSessionSecret(): Buffer {
  const raw = process.env.VOUCHA_SESSION_SECRET?.trim();
  if (!raw || raw.length < 32) {
    throw new Error("VOUCHA_SESSION_SECRET must be set (>= 32 characters).");
  }
  return Buffer.from(raw, "utf8");
}

export function createNewSessionUserId(): string {
  return `usr_${crypto.randomBytes(12).toString("hex")}`;
}

export function signSessionId(userId: string): string {
  if (!SESSION_USER_ID_RE.test(userId)) {
    throw new Error("Invalid session userId format.");
  }
  const mac = crypto
    .createHmac("sha256", getSessionSecret())
    .update(userId)
    .digest("base64url");
  return `${userId}.${mac}`;
}

export function verifySessionCookie(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx === -1) return null;
  const userId = trimmed.slice(0, dotIdx);
  const mac = trimmed.slice(dotIdx + 1);
  if (!userId || !mac || !SESSION_USER_ID_RE.test(userId)) return null;

  try {
    const expected = crypto
      .createHmac("sha256", getSessionSecret())
      .update(userId)
      .digest("base64url");
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? userId : null;
  } catch {
    return null;
  }
}

export function getVerifiedSessionUserId(request: NextRequest): string | null {
  return verifySessionCookie(request.cookies.get(AGENT_SESSION_COOKIE)?.value);
}

export function attachSignedSessionCookie(res: NextResponse, userId: string): NextResponse {
  res.cookies.set(AGENT_SESSION_COOKIE, signSessionId(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 90, // 90 days
  });
  return res;
}

/* =========================================================
   ONE-TIME TELEGRAM LINK TOKENS (REDEEMED BY VERIFIED WEBHOOK)
   ========================================================= */

interface TelegramLinkTokenRecord {
  tokenHash: string;
  userId: string;
  expiresAtMs: number;
}

const tokenLocks = new Map<string, Promise<unknown>>();

function getTokensPath(): string {
  return path.resolve(process.cwd(), "data", "telegram-link-tokens.json");
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

async function withTokenLock<T>(fn: () => Promise<T>): Promise<T> {
  const key = "telegram-link-tokens.json";
  const prev = tokenLocks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  tokenLocks.set(key, next);
  try {
    return await next;
  } finally {
    if (tokenLocks.get(key) === next) tokenLocks.delete(key);
  }
}

async function readTokens(): Promise<TelegramLinkTokenRecord[]> {
  try {
    const raw = await fs.readFile(getTokensPath(), "utf8");
    const parsed = JSON.parse(raw) as { tokens?: TelegramLinkTokenRecord[] };
    const now = Date.now();
    return (parsed.tokens ?? []).filter((t) => t.expiresAtMs > now);
  } catch {
    return [];
  }
}

async function writeTokens(tokens: TelegramLinkTokenRecord[]): Promise<void> {
  const fullPath = getTokensPath();
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify({ tokens }, null, 2), "utf8");
  await fs.rename(tmpPath, fullPath);
}

/**
 * Generates a single-use, 15-minute Telegram linking token bound to a verified session userId.
 */
export async function issueTelegramLinkToken(userId: string): Promise<string> {
  if (!SESSION_USER_ID_RE.test(userId)) {
    throw new Error("Invalid userId for Telegram link token.");
  }
  const rawToken = crypto.randomBytes(16).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAtMs = Date.now() + TELEGRAM_LINK_TTL_MS;

  await withTokenLock(async () => {
    const existing = await readTokens();
    // Keep at most 2 active tokens per user to prevent file bloat
    const others = existing.filter((t) => t.userId !== userId);
    const sameUser = existing.filter((t) => t.userId === userId).slice(-1);
    await writeTokens([...others, ...sameUser, { tokenHash, userId, expiresAtMs }]);
  });

  return rawToken;
}

/**
 * Redeems and consumes a one-time Telegram link token inside the Telegram webhook.
 * Returns the bound userId on success, or null if invalid/expired/already used.
 */
export async function consumeTelegramLinkToken(rawToken: string): Promise<string | null> {
  const cleaned = rawToken.trim();
  if (!/^[a-f0-9]{32}$/i.test(cleaned)) return null;
  const targetHash = hashToken(cleaned);

  return withTokenLock(async () => {
    const tokens = await readTokens();
    const idx = tokens.findIndex((t) => {
      const a = Buffer.from(t.tokenHash);
      const b = Buffer.from(targetHash);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
    if (idx === -1) return null;
    const matched = tokens[idx];
    const remaining = [...tokens.slice(0, idx), ...tokens.slice(idx + 1)];
    await writeTokens(remaining);
    return matched.userId;
  });
}
