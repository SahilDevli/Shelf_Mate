import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { getAdminSession, jsonError, STORES } from "../../lib/admin/server";

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const session = getAdminSession(req);
  if (!session) return jsonError(res, 401, "Please sign in to admin.");
  return res.status(200).json({ store: session.store, storeName: STORES[session.store].label, staffName: session.staffName });
}
