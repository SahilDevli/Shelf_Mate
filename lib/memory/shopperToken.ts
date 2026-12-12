import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { normalizeEmail } from "./email.ts";

/**
 * A shopper token proves the server accepted an email (after the Shopify
 * customer check). The browser keeps it and sends it back as a header, so a
 * client cannot pick an arbitrary email without going through that check.
 * Format: base64url(email).expiryEpochSeconds.hmac
 */
export const SHOPPER_HEADER = "x-shelfmate-shopper";
const TTL_SECONDS = 60 * 60 * 24 * 90;

function secret(): string {
  const s = process.env.SHELFMATE_MEMORY_SECRET ?? process.env.ADMIN_SESSION_SECRET;
  if (s && s.length >= 16) return s;
  // Fallback: derived from server-only secrets, so it is never known to the browser.
  const basis = process.env.DB_CONNECTION_STRING ?? process.env.AI_GATEWAY_API_KEY;
  if (!basis) throw new Error("No secret available to sign shopper tokens.");
  return createHash("sha256").update(`shelfmate-shopper:${basis}`).digest("hex");
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function issueShopperToken(email: string, now = Date.now()): string {
  const payload = `${b64(email)}.${Math.floor(now / 1000) + TTL_SECONDS}`;
  return `${payload}.${sign(payload)}`;
}

/** Returns the email inside a valid, unexpired token, else null. */
export function verifyShopperToken(token: string | null | undefined, now = Date.now()): string | null {
  if (!token || token.length > 600) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [emailPart, expPart, mac] = parts as [string, string, string];
  let expected: string;
  try {
    expected = sign(`${emailPart}.${expPart}`);
  } catch {
    return null;
  }
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const exp = Number(expPart);
  if (!Number.isFinite(exp) || exp * 1000 < now) return null;
  return normalizeEmail(Buffer.from(emailPart, "base64url").toString("utf8"));
}
