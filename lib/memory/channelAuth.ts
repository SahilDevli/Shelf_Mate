import { extractBearerToken, none, type AuthFn } from "eve/channels/auth";
import { parseVisitorId, VISITOR_HEADER, verifyShopifyIdToken } from "./identity.ts";

export const SHOPIFY_AUTHENTICATOR = "shopify-customer-account";
export const VISITOR_AUTHENTICATOR = "shelfmate-visitor";
export const ADMIN_AUTHENTICATOR = "shelfmate-admin";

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
  if (!id) return null; // invalid/expired: fall through to anonymous visitor
  return {
    authenticator: SHOPIFY_AUTHENTICATOR,
    principalType: "user",
    principalId: id.subject,
    subject: id.subject,
    attributes: { store: id.store!, email: id.email ?? null },
  } as never;
};

/** Anonymous shopper with a client-persisted random UUID (no fingerprinting). */
export const visitorAuth: AuthFn<Request> = (request) => {
  const id = parseVisitorId(request.headers.get(VISITOR_HEADER));
  if (!id) return null;
  return {
    authenticator: VISITOR_AUTHENTICATOR,
    principalType: "anonymous",
    principalId: id,
    subject: id,
    attributes: {},
  } as never;
};

export const shelfmateAuth: AuthFn<Request>[] = [adminHeaderAuth, shopifyCustomerAuth, visitorAuth, none()];
