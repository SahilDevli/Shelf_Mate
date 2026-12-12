import { normalizeEmail } from "./email.ts";
import { readShopperSession } from "./shopperSession.ts";
import { cartAddSignalSchema, type CartAddSignal } from "./types.ts";

export interface AuthLike {
  readonly authenticator: string;
  readonly principalId: string;
  readonly attributes?: unknown;
}

export interface Shopper {
  email: string;
  /** "shopify-login": verified Shopify id_token. "email": accepted via rememberMe (signed token or this chat). */
  via: "shopify-login" | "email";
}

const attrs = (auth: AuthLike | null | undefined) =>
  (auth?.attributes ?? {}) as { email?: unknown; shopperEmail?: unknown; cartAdd?: unknown };

/** Identity from trusted session auth only (never model input). */
export function shopperFromAuth(auth: AuthLike | null | undefined): Shopper | null {
  if (!auth || auth.authenticator === "shelfmate-admin") return null;
  if (auth.authenticator === "shopify-customer-account") {
    const email = normalizeEmail(attrs(auth).email);
    if (email) return { email, via: "shopify-login" };
  }
  const email = normalizeEmail(attrs(auth).shopperEmail);
  return email ? { email, via: "email" } : null;
}

/** Auth first, then an email linked earlier in this chat (session state). */
export function currentShopper(auth: AuthLike | null | undefined): Shopper | null {
  const fromAuth = shopperFromAuth(auth);
  if (fromAuth) return fromAuth;
  const email = normalizeEmail(readShopperSession()?.email);
  return email ? { email, via: "email" } : null;
}

/** The "Add to cart" button signal for this request, if any. */
export function cartAddFromAuth(auth: AuthLike | null | undefined): CartAddSignal | null {
  const parsed = cartAddSignalSchema.safeParse(attrs(auth).cartAdd);
  return parsed.success ? parsed.data : null;
}
