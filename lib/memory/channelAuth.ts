import { extractBearerToken, none, type AuthFn } from "eve/channels/auth";
import { parseVisitorId, VISITOR_HEADER, verifyShopifyIdToken } from "./identity.ts";
import { SHOPPER_HEADER, verifyShopperToken } from "./shopperToken.ts";
import { cartAddSignalSchema, type CartAddSignal } from "./types.ts";

export const SHOPIFY_AUTHENTICATOR = "shopify-customer-account";
export const VISITOR_AUTHENTICATOR = "shelfmate-visitor";
export const ADMIN_AUTHENTICATOR = "shelfmate-admin";
export const CART_ADD_HEADER = "x-shelfmate-cart-add";

/** Parses the Add-to-cart button signal (base64url JSON). Invalid values are ignored. */
export function parseCartAddHeader(value: string | null): CartAddSignal | null {
  if (!value || value.length > 1000) return null;
  try {
    const parsed = cartAddSignalSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Chatbot admin mode authenticated by headers set after admin login in UI. */
export const adminHeaderAuth: AuthFn<Request> = (request) => {
  const store = request.headers.get("x-shelfmate-admin-store");
  const password = request.headers.get("x-shelfmate-admin-password");
  const expected = process.env.ADMIN_PASSWORD ?? "sahil@123";
  if (!store || !password) return null;
  if (store !== "urbanthread" && store !== "glowlab") return null;
  if (password !== expected) return null;
  return {
    authenticator: ADMIN_AUTHENTICATOR,
    principalType: "user",
    principalId: `admin:${store}`,
    subject: `admin:${store}`,
    attributes: { store, admin: true },
  } as never;
};

/** Logged-in shopper: Shopify id_token verified against the store JWKS. */
export const shopifyCustomerAuth: AuthFn<Request> = async (request) => {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const id = await verifyShopifyIdToken(token);
  if (!id) return null; // invalid/expired: fall through to visitor
  return {
    authenticator: SHOPIFY_AUTHENTICATOR,
    principalType: "user",
    principalId: id.subject,
    subject: id.subject,
    attributes: {
      store: id.store!,
      email: id.email ?? null,
      cartAdd: parseCartAddHeader(request.headers.get(CART_ADD_HEADER)),
    },
  } as never;
};

/**
 * Visitor with a client-persisted random UUID. If the browser also sends a
 * server-signed shopper token (issued by rememberMe), the email in it
 * identifies the shopper for memory.
 */
export const visitorAuth: AuthFn<Request> = (request) => {
  const id = parseVisitorId(request.headers.get(VISITOR_HEADER));
  if (!id) return null;
  return {
    authenticator: VISITOR_AUTHENTICATOR,
    principalType: "anonymous",
    principalId: id,
    subject: id,
    attributes: {
      shopperEmail: verifyShopperToken(request.headers.get(SHOPPER_HEADER)),
      cartAdd: parseCartAddHeader(request.headers.get(CART_ADD_HEADER)),
    },
  } as never;
};

export const shelfmateAuth: AuthFn<Request>[] = [adminHeaderAuth, shopifyCustomerAuth, visitorAuth, none()];
