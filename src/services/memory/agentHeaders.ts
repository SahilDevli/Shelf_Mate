import { getIdTokenForAgent } from '../auth/authSession';
import { getShopper } from './shopperStore';

/** Header for the chat's Add-to-cart button signal (base64url JSON, read by the server). */
export function cartAddHeader(signal: {
  id: string;
  store: string;
  variantId: string;
  quantity: number;
}): Record<string, string> {
  const b64 = btoa(JSON.stringify(signal)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { 'x-shelfmate-cart-add': b64 };
}

const KEY = 'shelfmate.visitorId';
const ADMIN_ENABLED_KEY = 'shelfmate.admin.enabled';
const ADMIN_STORE_KEY = 'shelfmate.admin.store';
const ADMIN_PASS_KEY = 'shelfmate.admin.password';

/** Random UUID persisted in localStorage. Not a fingerprint. */
export function getVisitorId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** Identity headers for the agent: Shopify id_token (if logged in), visitor UUID, remembered-shopper token. */
export function agentHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'x-shelfmate-visitor': getVisitorId() };
  const idToken = getIdTokenForAgent();
  if (idToken) h.authorization = `Bearer ${idToken}`;
  const shopper = getShopper();
  if (shopper) h['x-shelfmate-shopper'] = shopper.token;

  try {
    if (localStorage.getItem(ADMIN_ENABLED_KEY) === '1') {
      const store = localStorage.getItem(ADMIN_STORE_KEY);
      const password = localStorage.getItem(ADMIN_PASS_KEY);
      if ((store === 'urbanthread' || store === 'glowlab') && password) {
        h['x-shelfmate-admin-store'] = store;
        h['x-shelfmate-admin-password'] = password;
      }
    }
  } catch {
    // ignore localStorage failures
  }

  return h;
}
