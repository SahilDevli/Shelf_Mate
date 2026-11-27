import { STORE_AUTH, STORE_KEYS } from '../auth/authConfig';
import type { StoreKey } from '../auth/authTypes';

export { STORE_KEYS };
export type { StoreKey };

/**
 * Storefront API access is TOKENLESS by default (cart read/write is supported
 * without a token; verified by scripts/testStorefrontCart.mjs). A PUBLIC
 * Storefront token is optional and only sent if set. Never use Admin API
 * tokens, client secrets or Customer Account credentials here.
 */
const TOKENS: Record<StoreKey, string | undefined> = {
  urbanthread: import.meta.env.VITE_URBANTHREAD_STOREFRONT_TOKEN,
  glowlab: import.meta.env.VITE_GLOWLAB_STOREFRONT_TOKEN,
};

export const STOREFRONT_API_VERSION: string =
  import.meta.env.VITE_SHOPIFY_STOREFRONT_API_VERSION ?? '2026-07';

export const STORE_LABELS: Record<StoreKey, string> = {
  urbanthread: STORE_AUTH.urbanthread.label,
  glowlab: STORE_AUTH.glowlab.label,
};

export function getStorefrontEndpoint(store: StoreKey): string {
  return `https://${STORE_AUTH[store].domain}/api/${STOREFRONT_API_VERSION}/graphql.json`;
}

export function getStorefrontToken(store: StoreKey): string | undefined {
  const t = TOKENS[store]?.trim();
  return t ? t : undefined;
}

export function isStorefrontConfigured(_store: StoreKey): boolean {
  return true; // tokenless access needs no credentials
}
