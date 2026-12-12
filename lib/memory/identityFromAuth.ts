import { normalizeEmail } from "./email.ts";
import type { CustomerIdentity, StoreKey } from "./memoryTypes.ts";

interface AuthLike {
  readonly authenticator: string;
  readonly principalId: string;
  readonly attributes?: unknown;
}

/** Maps Eve's trusted session auth (never model input) to a customer identity. */
export function identityFromAuth(auth: AuthLike | null | undefined): CustomerIdentity | null {
  if (!auth) return null;
  if (auth.authenticator === "shopify-customer-account") {
    const attrs = auth.attributes as { store?: string; email?: unknown } | undefined;
    const store = attrs?.store;
    // The email comes from the verified id_token, never from the request body.
    const email = normalizeEmail(attrs?.email);
    if (email && (store === "urbanthread" || store === "glowlab")) {
      return { kind: "shopify", subject: email, store: store as StoreKey };
    }
    return null; // no verified email: memory stays off
  }
  if (auth.authenticator === "shelfmate-visitor") {
    return { kind: "anonymous", subject: auth.principalId, store: null };
  }
  return null; // generic anonymous / unknown: no memory
}
