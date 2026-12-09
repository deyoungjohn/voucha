const DEFAULT_SITE_ORIGIN = "https://voucha.incepture.dev";

/**
 * Returns the canonical public site origin from NEXT_PUBLIC_SITE_URL.
 * Never trusts caller-supplied Host, X-Forwarded-Host, or X-Forwarded-Proto headers,
 * preventing Blink action URL and x402 resource link poisoning.
 */
export function getCanonicalSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return DEFAULT_SITE_ORIGIN;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_SITE_ORIGIN;
    }
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return DEFAULT_SITE_ORIGIN;
  }
}
