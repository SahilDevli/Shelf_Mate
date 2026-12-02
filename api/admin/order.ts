import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { getQuery, jsonError } from "../../lib/admin/server";
import { requireAdminHeaders, getOrderDetails, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = requireAdminHeaders(req);
  if ("error" in auth) return jsonError(res, 401, auth.error);

  const id = getQuery(req, "id");
  if (!id) return jsonError(res, 400, "An order id is required.");

  try {
    const order = await getOrderDetails(auth.store, id);
    return res.status(200).json({ order });
  } catch (error) {
    if (error instanceof ShopifyAdminApiError) return jsonError(res, error.status, error.message);
    return jsonError(res, 502, error instanceof Error ? error.message : "Order details could not be loaded.");
  }
}
