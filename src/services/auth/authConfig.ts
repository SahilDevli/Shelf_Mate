import type { StoreAuthConfig, StoreKey } from './authTypes';

// Public values only. Never put client secrets in VITE_* variables.
export const STORE_AUTH: Record<StoreKey, StoreAuthConfig> = {
  urbanthread: {
    key: 'urbanthread',
    label: 'UrbanThread',
    domain: 'urbanthreads-9991.myshopify.com',
    clientId: import.meta.env.VITE_URBANTHREAD_CA_CLIENT_ID,
  },
  glowlab: {
    key: 'glowlab',
    label: 'GlowLab',
    domain: 'shelf-mate.myshopify.com',
    clientId: import.meta.env.VITE_GLOWLAB_CA_CLIENT_ID,
  },
};

export const STORE_KEYS = Object.keys(STORE_AUTH) as StoreKey[];

export function isStoreKey(v: unknown): v is StoreKey {
  return typeof v === 'string' && v in STORE_AUTH;
}

/** Must exactly match the HTTPS callback URL registered in Shopify. */
export function getRedirectUri(): string {
  return (
    import.meta.env.VITE_AUTH_REDIRECT_URI ??
    `${window.location.origin}/auth/callback`
  );
}

export const CUSTOMER_SCOPES = 'openid email customer-account-api:full';
