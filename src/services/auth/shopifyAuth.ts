import {
  CUSTOMER_SCOPES,
  STORE_AUTH,
  getRedirectUri,
} from './authConfig';
import {
  AuthError,
  type OidcEndpoints,
  type SafeCustomer,
  type StoreKey,
  type TokenSet,
} from './authTypes';

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const randomString = (byteLen = 32): string =>
  b64url(crypto.getRandomValues(new Uint8Array(byteLen)));

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return b64url(new Uint8Array(digest));
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1];
  if (!part) throw new AuthError('bad_id_token', 'Malformed id_token');
  const pad = '='.repeat((4 - (part.length % 4)) % 4);
  const json = atob(part.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return JSON.parse(json) as Record<string, unknown>;
}

const discoveryCache = new Map<
  StoreKey,
  { oidc: OidcEndpoints; graphql: string }
>();

export async function discover(store: StoreKey) {
  const cached = discoveryCache.get(store);
  if (cached) return cached;
  const base = `https://${STORE_AUTH[store].domain}/.well-known`;
  const [oidcRes, apiRes] = await Promise.all([
    fetch(`${base}/openid-configuration`),
    fetch(`${base}/customer-account-api`),
  ]);
  if (!oidcRes.ok || !apiRes.ok)
    throw new AuthError(
      'discovery_failed',
      'Customer accounts are not enabled for this store.',
    );
  const oidc = (await oidcRes.json()) as OidcEndpoints;
  const api = (await apiRes.json()) as { graphql_api: string };
  const entry = { oidc, graphql: api.graphql_api };
  discoveryCache.set(store, entry);
  return entry;
}

function requireClientId(store: StoreKey): string {
  const id = STORE_AUTH[store].clientId;
  if (!id)
    throw new AuthError(
      'not_configured',
      `Login for ${STORE_AUTH[store].label} is not configured (missing client ID).`,
    );
  return id;
}

export interface PendingLogin {
  store: StoreKey;
  state: string;
  nonce: string;
  verifier: string;
}

/** Builds the authorize URL and the values that must survive the redirect. */
export async function buildAuthorizeRequest(store: StoreKey) {
  const clientId = requireClientId(store);
  const { oidc } = await discover(store);
  const pending: PendingLogin = {
    store,
    state: randomString(),
    nonce: randomString(),
    verifier: randomString(48),
  };
  const url = new URL(oidc.authorization_endpoint);
  url.search = new URLSearchParams({
    scope: CUSTOMER_SCOPES,
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await pkceChallenge(pending.verifier),
    code_challenge_method: 'S256',
  }).toString();
  return { url: url.toString(), pending };
}

function toTokenSet(raw: Record<string, unknown>, now: number): TokenSet {
  if (typeof raw.access_token !== 'string' || typeof raw.id_token !== 'string')
    throw new AuthError('token_failed', 'Login did not return tokens.');
  return {
    accessToken: raw.access_token,
    idToken: raw.id_token,
    refreshToken:
      typeof raw.refresh_token === 'string' ? raw.refresh_token : undefined,
    expiresAt: now + (Number(raw.expires_in) || 0) * 1000,
  };
}

async function tokenRequest(store: StoreKey, body: Record<string, string>) {
  const { oidc } = await discover(store);
  const res = await fetch(oidc.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  if (!res.ok)
    throw new AuthError('token_failed', 'Shopify rejected the login request.');
  return (await res.json()) as Record<string, unknown>;
}

/** Validates the callback, exchanges the code, and checks the nonce. */
export async function completeLogin(
  params: URLSearchParams,
  pending: PendingLogin | null,
  now = Date.now(),
): Promise<TokenSet & { store: StoreKey }> {
  const err = params.get('error');
  if (err) {
    throw new AuthError(
      err === 'access_denied' ? 'cancelled' : err,
      err === 'access_denied'
        ? 'Login was cancelled.'
        : 'Login failed. Please try again.',
    );
  }
  if (!pending) throw new AuthError('no_pending', 'No login in progress.');
  if (params.get('state') !== pending.state)
    throw new AuthError('state_mismatch', 'Login state did not match.');
  const code = params.get('code');
  if (!code) throw new AuthError('no_code', 'Missing authorization code.');

  const raw = await tokenRequest(pending.store, {
    grant_type: 'authorization_code',
    client_id: requireClientId(pending.store),
    redirect_uri: getRedirectUri(),
    code,
    code_verifier: pending.verifier,
  });
  const tokens = toTokenSet(raw, now);
  if (decodeJwtPayload(tokens.idToken).nonce !== pending.nonce)
    throw new AuthError('nonce_mismatch', 'Login nonce did not match.');
  return { ...tokens, store: pending.store };
}

export async function refreshTokens(
  store: StoreKey,
  refreshToken: string,
  now = Date.now(),
): Promise<TokenSet> {
  const raw = await tokenRequest(store, {
    grant_type: 'refresh_token',
    client_id: requireClientId(store),
    refresh_token: refreshToken,
  });
  const t = toTokenSet(raw, now);
  return { ...t, refreshToken: t.refreshToken ?? refreshToken };
}

export async function fetchCustomer(
  store: StoreKey,
  accessToken: string,
): Promise<SafeCustomer> {
  const { graphql } = await discover(store);
  const res = await fetch(graphql, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: accessToken,
    },
    body: JSON.stringify({
      query:
        '{ customer { id firstName emailAddress { emailAddress } } }',
    }),
  });
  if (!res.ok)
    throw new AuthError('profile_failed', 'Could not load your profile.');
  const json = (await res.json()) as {
    data?: {
      customer?: {
        id: string;
        firstName?: string | null;
        emailAddress?: { emailAddress?: string | null } | null;
      };
    };
  };
  const c = json.data?.customer;
  if (!c) throw new AuthError('profile_failed', 'Could not load your profile.');
  return {
    id: c.id,
    firstName: c.firstName ?? '',
    email: c.emailAddress?.emailAddress ?? '',
    store,
  };
}

export async function buildLogoutUrl(
  store: StoreKey,
  idToken: string,
): Promise<string | null> {
  const { oidc } = await discover(store);
  if (!oidc.end_session_endpoint) return null;
  const url = new URL(oidc.end_session_endpoint);
  url.search = new URLSearchParams({
    id_token_hint: idToken,
    post_logout_redirect_uri: window.location.origin,
  }).toString();
  return url.toString();
}
