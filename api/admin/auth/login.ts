import { timingSafeEqual } from "node:crypto";
import type { ApiRequest, ApiResponse, AdminSession } from "../../../lib/admin/server";
import { jsonError, sealSession, SESSION_COOKIE, setCookie, STORES, requireSameOrigin } from "../../../lib/admin/server";

const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return res.status(405).end();
  if (!requireSameOrigin(req)) return jsonError(res, 403, "Request origin was not allowed.");

  const body = typeof req.body === "object" && req.body !== null ? req.body as Record<string, unknown> : {};
  const store = body.store;
  const password = body.password;
  if (typeof store !== "string" || !Object.prototype.hasOwnProperty.call(STORES, store)) {
    return jsonError(res, 400, "Choose a valid store.");
  }
  if (!STORES[store as keyof typeof STORES].token) {
    return jsonError(res, 503, "Selected store Admin API token is not configured.");
  }
  if (typeof password !== "string" || password.length > 256) return jsonError(res, 400, "Enter the admin password.");

  const configuredPassword = process.env.ADMIN_PASSWORD ?? "sahil@123";
  const supplied = Buffer.from(password, "utf8");
  const expected = Buffer.from(configuredPassword, "utf8");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return jsonError(res, 401, "Incorrect admin password.");
  }

  try {
    const session: AdminSession = {
      store: store as keyof typeof STORES,
      expiresAt: Date.now() + SESSION_MAX_AGE * 1000,
      staffName: "Admin",
    };
    setCookie(req, res, SESSION_COOKIE, sealSession(session), SESSION_MAX_AGE);
    return res.status(200).json({ ok: true });
  } catch {
    return jsonError(res, 503, "Admin login is not configured on the server.");
  }
}
