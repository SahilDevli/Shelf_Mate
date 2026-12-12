/**
 * The shopper the bot remembers on this device: email + server-signed token
 * returned by the agent's rememberMe tool. The token (not the email) is what
 * identifies the shopper to the server.
 */
export interface RememberedShopper {
  email: string;
  token: string;
}

const KEY = 'shelfmate.shopper';
const PROCESSED_KEY = 'shelfmate.processedShopperCalls';
const listeners = new Set<() => void>();

function read(): RememberedShopper | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v.email === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}

let current = read();

export const subscribeShopper = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getShopper = () => current;

export function setShopper(s: RememberedShopper | null) {
  current = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: remembered for this page only */
  }
  listeners.forEach((l) => l());
}

export function loadProcessedShopperCalls(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(PROCESSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
export function saveProcessedShopperCalls(ids: Set<string>) {
  try {
    localStorage.setItem(PROCESSED_KEY, JSON.stringify([...ids].slice(-100)));
  } catch {
    /* ignore */
  }
}

/** a***@gmail.com */
export function maskEmail(email: string) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(1, Math.min(user.length - 1, 4)))}@${domain}`;
}
