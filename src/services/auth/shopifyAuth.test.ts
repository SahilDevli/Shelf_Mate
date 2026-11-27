// MOCKED unit tests: no network, no real Shopify. Live behaviour is NOT covered here.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { location: { origin: 'https://t.example', assign: vi.fn() } });
vi.stubEnv('VITE_URBANTHREAD_CA_CLIENT_ID', 'ut-client');
vi.stubEnv('VITE_GLOWLAB_CA_CLIENT_ID', 'gl-client');
vi.stubEnv('VITE_AUTH_REDIRECT_URI', 'https://t.example/auth/callback');

const { pkceChallenge, buildAuthorizeRequest, completeLogin } = await import(
  './shopifyAuth'
);

const OIDC = {
  authorization_endpoint: 'https://shopify.com/authentication/1/oauth/authorize',
  token_endpoint: 'https://shopify.com/authentication/1/oauth/token',
};

const jwt = (payload: object) =>
  `h.${btoa(JSON.stringify(payload)).replace(/=+$/, '')}.s`;

function mockFetch(tokenBody?: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = String(url);
      const ok = (b: object) => ({ ok: true, json: async () => b });
      if (u.includes('openid-configuration')) return ok(OIDC);
      if (u.includes('customer-account-api')) return ok({ graphql_api: 'g' });
      if (u.includes('oauth/token')) return ok(tokenBody ?? {});
      return { ok: false, json: async () => ({}) };
    }),
  );
}

describe('PKCE (mocked)', () => {
  it('matches the RFC 7636 S256 vector', async () => {
    expect(
      await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    ).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('login flow (mocked)', () => {
  beforeEach(() => mockFetch());

  it('builds a PKCE authorize URL with state and nonce', async () => {
    const { url, pending } = await buildAuthorizeRequest('urbanthread');
    const q = new URL(url).searchParams;
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('client_id')).toBe('ut-client');
    expect(q.get('state')).toBe(pending.state);
    expect(q.has('client_secret')).toBe(false);
  });

  it('rejects state mismatch', async () => {
    const { pending } = await buildAuthorizeRequest('glowlab');
    await expect(
      completeLogin(new URLSearchParams('code=c&state=wrong'), pending),
    ).rejects.toMatchObject({ code: 'state_mismatch' });
  });

  it('reports cancelled login', async () => {
    await expect(
      completeLogin(new URLSearchParams('error=access_denied'), null),
    ).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('rejects nonce mismatch', async () => {
    const { pending } = await buildAuthorizeRequest('glowlab');
    mockFetch({
      access_token: 'a',
      id_token: jwt({ nonce: 'other' }),
      expires_in: 60,
    });
    await expect(
      completeLogin(
        new URLSearchParams(`code=c&state=${pending.state}`),
        pending,
      ),
    ).rejects.toMatchObject({ code: 'nonce_mismatch' });
  });

  it('succeeds and keeps the store bound to the request', async () => {
    const { pending } = await buildAuthorizeRequest('glowlab');
    mockFetch({
      access_token: 'a',
      id_token: jwt({ nonce: pending.nonce }),
      expires_in: 60,
    });
    const r = await completeLogin(
      new URLSearchParams(`code=c&state=${pending.state}`),
      pending,
      1000,
    );
    expect(r.store).toBe('glowlab');
    expect(r.expiresAt).toBe(61000);
  });
});
