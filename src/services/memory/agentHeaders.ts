import { getIdTokenForAgent } from '../auth/authSession';

const KEY = 'shelfmate.visitorId';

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

/** Identity headers for the agent: Shopify id_token (if logged in) + visitor UUID. */
export function agentHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'x-shelfmate-visitor': getVisitorId() };
  const idToken = getIdTokenForAgent();
  if (idToken) h.authorization = `Bearer ${idToken}`;
  return h;
}
