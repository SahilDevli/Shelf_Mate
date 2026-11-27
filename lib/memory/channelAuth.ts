import { extractBearerToken, none, type AuthFn } from "eve/channels/auth";
import { parseVisitorId, VISITOR_HEADER, verifyShopifyIdToken } from "./identity.ts";

export const SHOPIFY_AUTHENTICATOR = "shopify-customer-account";
export const VISITOR_AUTHENTICATOR = "shelfmate-visitor";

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
    attributes: { store: id.store! },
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

export const shelfmateAuth: AuthFn<Request>[] = [shopifyCustomerAuth, visitorAuth, none()];
