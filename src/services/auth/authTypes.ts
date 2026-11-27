export type StoreKey = 'urbanthread' | 'glowlab';

export interface StoreAuthConfig {
  key: StoreKey;
  label: string;
  /** myshopify domain, used only for OIDC discovery. */
  domain: string;
  /** Customer Account API public client ID (not a secret). */
  clientId: string | undefined;
}

export interface SafeCustomer {
  id: string;
  firstName: string;
  email: string;
  store: StoreKey;
}

export type AuthStatus =
  | { state: 'logged_out' }
  | { state: 'logging_in'; store: StoreKey }
  | { state: 'logged_in'; store: StoreKey }
  | { state: 'error'; message: string };

export interface OidcEndpoints {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export interface TokenSet {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  /** epoch ms */
  expiresAt: number;
}

export class AuthError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}
