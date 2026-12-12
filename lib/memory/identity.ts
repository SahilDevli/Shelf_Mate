import { createRemoteJWKSet, jwtVerify } from "jose";
import { normalizeEmail } from "./email.ts";
import type { StoreKey } from "./types.ts";

/** A verified Shopify Customer Account login. */
export interface CustomerIdentity {
  readonly kind: "shopify";
  readonly subject: string;
  readonly store: StoreKey | null;
  readonly email?: string;
}

export const VISITOR_HEADER = "x-shelfmate-visitor";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISSUERS: Record<StoreKey, { issuer: string; clientEnv: string[] }> = {
  urbanthread: {
    issuer: "https://shopify.com/authentication/79945498792",
    clientEnv: ["URBANTHREAD_CA_CLIENT_ID", "VITE_URBANTHREAD_CA_CLIENT_ID"],
  },
  glowlab: {
    issuer: "https://shopify.com/authentication/80304996435",
    clientEnv: ["GLOWLAB_CA_CLIENT_ID", "VITE_GLOWLAB_CA_CLIENT_ID"],
  },
};

const jwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function parseVisitorId(value: string | null | undefined): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

/**
 * Verifies a Shopify Customer Account id_token (signature, issuer, audience,
 * expiry) and returns the identity, or null if invalid. The store comes from
 * the verified issuer, never from the client.
 */
export async function verifyShopifyIdToken(token: string): Promise<CustomerIdentity | null> {
  for (const [store, cfg] of Object.entries(ISSUERS) as [StoreKey, (typeof ISSUERS)[StoreKey]][]) {
    const aud = cfg.clientEnv.map((k) => process.env[k]).find(Boolean);
    if (!aud) continue;
    let set = jwks.get(store);
    if (!set) {
      set = createRemoteJWKSet(new URL(`${cfg.issuer}/.well-known/jwks.json`));
      jwks.set(store, set);
    }
    try {
      const { payload } = await jwtVerify(token, set, {
        issuer: cfg.issuer,
        audience: aud,
        algorithms: ["RS256"],
      });
      if (typeof payload.sub === "string" && payload.sub) {
        return { kind: "shopify", subject: payload.sub, store, email: normalizeEmail(payload.email) ?? undefined };
      }
    } catch {
      /* try next store */
    }
  }
  return null;
}
