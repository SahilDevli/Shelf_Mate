import { isStoreKey } from './authConfig';
import {
  AuthError,
  type AuthStatus,
  type SafeCustomer,
  type StoreKey,
  type TokenSet,
} from './authTypes';
import {
  buildAuthorizeRequest,
  buildLogoutUrl,
  completeLogin,
  fetchCustomer,
  refreshTokens,
  type PendingLogin,
} from './shopifyAuth';

// Tokens live in module memory only (never localStorage/sessionStorage).
// Trade-off: a page reload logs the user out. Persisting tokens in the browser
// exposes them to XSS; that needs a backend session, so it is intentionally absent.
let tokens: TokenSet | null = null;
let customer: SafeCustomer | null = null;
let status: AuthStatus = { state: 'logged_out' };
const listeners = new Set<() => void>();

const PENDING_KEY = 'shelfmate.auth.pending';

const set = (s: AuthStatus) => {
  status = s;
  listeners.forEach((l) => l());
};

export const subscribeAuth = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getAuthStatus = (): AuthStatus => status;
export const getCurrentCustomer = (): SafeCustomer | null => customer;

/** Read-only: current id_token if it is not expired (sent to the agent backend, which verifies it). */
export function getIdTokenForAgent(): string | null {
  const t = tokens?.idToken;
  if (!t) return null;
  try {
    const exp = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp;
    return typeof exp === 'number' && exp * 1000 > Date.now() + 5000 ? t : null;
  } catch {
    return null;
  }
}

function readPending(): PendingLogin | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null');
    return p && isStoreKey(p.store) ? (p as PendingLogin) : null;
  } catch {
    return null;
  }
}

/** Starts login: stores short-lived PKCE values, then redirects to Shopify. */
export async function loginWithShopify(store: StoreKey): Promise<void> {
  if (!isStoreKey(store)) throw new AuthError('bad_store', 'Unknown store.');
  set({ state: 'logging_in', store });
  try {
    const { url, pending } = await buildAuthorizeRequest(store);
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    window.location.assign(url);
  } catch (e) {
    set({ state: 'error', message: messageOf(e) });
  }
}

/** True when the current URL is an OAuth callback we should handle. */
export const isAuthCallback = (search = window.location.search) => {
  const p = new URLSearchParams(search);
  return p.has('state') && (p.has('code') || p.has('error'));
};

export async function handleAuthCallback(
  search = window.location.search,
): Promise<void> {
  const pending = readPending();
  sessionStorage.removeItem(PENDING_KEY); // one-shot
  try {
    const result = await completeLogin(new URLSearchParams(search), pending);
    const { store, ...t } = result;
    tokens = t;
    customer = await fetchCustomer(store, t.accessToken);
    set({ state: 'logged_in', store });
  } catch (e) {
    clear();
    set({ state: 'error', message: messageOf(e) });
  }
}

/** Returns a valid access token, refreshing if possible. Not exposed to UI. */
export async function getValidAccessToken(): Promise<string | null> {
  if (!tokens || !customer) return null;
  if (tokens.expiresAt - 30_000 > Date.now()) return tokens.accessToken;
  if (tokens.refreshToken) {
    try {
      tokens = await refreshTokens(customer.store, tokens.refreshToken);
      return tokens.accessToken;
    } catch {
      /* fall through to logout */
    }
  }
  clear();
  set({ state: 'error', message: 'Session expired. Please log in again.' });
  return null;
}

function clear() {
  tokens = null;
  customer = null;
}

export async function logout(): Promise<void> {
  const idToken = tokens?.idToken;
  const store = customer?.store;
  clear();
  set({ state: 'logged_out' });
  if (idToken && store) {
    try {
      const url = await buildLogoutUrl(store, idToken);
      if (url) window.location.assign(url);
    } catch {
      /* local logout already done */
    }
  }
}

const messageOf = (e: unknown) =>
  e instanceof AuthError ? e.message : 'Something went wrong during login.';

/** Test helper. */
export function __resetAuthForTests() {
  clear();
  status = { state: 'logged_out' };
  listeners.clear();
}
