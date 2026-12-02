import type { ApiRequest, ApiResponse } from "../../../lib/admin/server";
import { clearCookie, jsonError, requireSameOrigin, SESSION_COOKIE } from "../../../lib/admin/server";

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return res.status(405).end();
  if (!requireSameOrigin(req)) return jsonError(res, 403, "Request origin was not allowed.");
  clearCookie(req, res, SESSION_COOKIE);
  return res.status(200).json({ ok: true });
}
