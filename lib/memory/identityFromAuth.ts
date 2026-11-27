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
    const store = (auth.attributes as { store?: string } | undefined)?.store;
    if (store === "urbanthread" || store === "glowlab") {
      return { kind: "shopify", subject: auth.principalId, store: store as StoreKey };
    }
    return null;
  }
  if (auth.authenticator === "shelfmate-visitor") {
    return { kind: "anonymous", subject: auth.principalId, store: null };
  }
  return null; // generic anonymous / unknown: no memory
}
