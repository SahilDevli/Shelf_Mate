import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";

/** Accepts either a bare shop name ("urbanthreads-9991") or a full domain, and normalizes to "<name>.myshopify.com". */
function normalizeShopDomain(value: string): string {
  const trimmed = value.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return trimmed.includes(".") ? trimmed : `${trimmed}.myshopify.com`;
}

export const STORES = {
  urbanthread: {
    label: "UrbanThread",
    domain: normalizeShopDomain(process.env.SHOPIFY_URBANTHREAD_SHOP ?? "urbanthreads-9991.myshopify.com"),
    token: process.env.SHOPIFY_URBANTHREAD_TOKEN,
  },
  glowlab: {
    label: "GlowLab",
    domain: normalizeShopDomain(process.env.SHOPIFY_GLOWLAB_SHOP ?? "shelf-mate.myshopify.com"),
    token: process.env.SHOPIFY_GLOWLAB_TOKEN,
  },
} as const;

export type AdminStore = keyof typeof STORES;
export type AdminSession = {
  store: AdminStore;
  expiresAt: number;
  staffName: string;
};

export interface ApiRequest {
  method?: string;
  query: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  setHeader(name: string, value: string | string[]): void;
  status(code: number): ApiResponse;
  json(value: unknown): void;
  end(value?: string): void;
  redirect(status: number, url: string): void;
}

export const SESSION_COOKIE = "shelfmate_admin";
const API_VERSION = process.env.SHOPIFY_ADMIN_API_VERSION ?? "2026-07";

function shopifyApiUrl(storeKey: AdminStore, path: string, params: Record<string, string> = {}) {
  const store = STORES[storeKey];
  if (!store.token) throw new Error(`Shopify Admin API token is not configured for ${store.label}.`);
  const url = new URL(`https://${store.domain}/admin/api/${API_VERSION}/${path.replace(/^\//, "")}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url;
}

async function adminRestResponse(storeKey: AdminStore, url: URL) {
  const store = STORES[storeKey];
  const expectedOrigin = `https://${store.domain}`;
  if (url.origin !== expectedOrigin || !url.pathname.startsWith(`/admin/api/${API_VERSION}/`)) {
    throw new Error("Shopify returned an invalid pagination URL.");
  }
  const response = await fetch(url, {
    headers: { "X-Shopify-Access-Token": store.token!, Accept: "application/json" },
  });
  if (response.status === 401 || response.status === 403) {
    let detail = "";
    try {
      const body = await response.text();
      if (body) detail = body.slice(0, 300);
    } catch {
      // ignore
    }
    throw new Error(
      `Shopify denied the Admin API request for ${store.label}. ` +
      "Use the store's Admin API token and ensure required scopes are granted " +
      "(read_orders, read_products, read_customers)." +
      (detail ? ` Shopify said: ${detail}` : ""),
    );
  }
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.text();
      if (body) detail = body.slice(0, 300);
    } catch {
      // ignore
    }
    throw new Error(
      `Shopify could not complete that request (HTTP ${response.status}).` +
      (detail ? ` Shopify said: ${detail}` : ""),
    );
  }
  return response;
}

function secret(): string {
  const value = process.env.ADMIN_SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error("ADMIN_SESSION_SECRET must contain at least 32 characters.");
  }
  return value;
}

function key(): Buffer {
  return scryptSync(secret(), "shelfmate-admin-cookie-v1", 32);
}

const base64url = (value: Buffer) => value.toString("base64url");

export function sealSession(session: AdminSession): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(session), "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted].map(base64url).join(".");
}

export function unsealSession(value: string): AdminSession | null {
  try {
    const [ivValue, tagValue, encryptedValue] = value.split(".");
    if (!ivValue || !tagValue || !encryptedValue) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    const raw = Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(raw) as AdminSession;
    if (
      !(parsed.store in STORES) ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= Date.now()
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getCookie(req: ApiRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function secureCookie(req: ApiRequest) {
  return req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
}

export function setCookie(req: ApiRequest, res: ApiResponse, name: string, value: string, maxAge: number) {
  res.setHeader("Set-Cookie", `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie(req) ? "; Secure" : ""}`);
}

export function clearCookie(req: ApiRequest, res: ApiResponse, name: string) {
  setCookie(req, res, name, "", 0);
}

export function getAdminSession(req: ApiRequest): AdminSession | null {
  const cookie = getCookie(req, SESSION_COOKIE);
  return cookie ? unsealSession(cookie) : null;
}

export function jsonError(res: ApiResponse, status: number, message: string) {
  res.status(status).json({ error: message });
}

export function requireSameOrigin(req: ApiRequest): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== "string" || typeof host !== "string") return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function adminRest<T>(storeKey: AdminStore, path: string, params: Record<string, string> = {}): Promise<T> {
  const response = await adminRestResponse(storeKey, shopifyApiUrl(storeKey, path, params));
  return await response.json() as T;
}

export async function adminRestPages<T>(
  storeKey: AdminStore,
  path: string,
  params: Record<string, string>,
  resource: string,
  maxPages: number,
): Promise<{ items: T[]; hasNextPage: boolean }> {
  let url: URL | null = shopifyApiUrl(storeKey, path, params);
  const items: T[] = [];
  let pages = 0;
  while (url && pages < maxPages) {
    const response = await adminRestResponse(storeKey, url);
    const payload = await response.json() as Record<string, T[]>;
    items.push(...(payload[resource] ?? []));
    const next = response.headers.get("link")?.match(/<([^>]+)>\s*;\s*rel="next"/i)?.[1];
    url = next ? new URL(next) : null;
    pages += 1;
  }
  return { items, hasNextPage: url !== null };
}

export function getQuery(req: ApiRequest, key: string): string | null {
  const value = req.query[key];
  return typeof value === "string" ? value : null;
}
