import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { getQuery, jsonError } from "../../lib/admin/server";
import { requireAdminHeaders, getInventoryLevels, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = requireAdminHeaders(req);
  if ("error" in auth) return jsonError(res, 401, auth.error);

  const inventoryItemId = getQuery(req, "inventoryItemId");
  if (!inventoryItemId) return jsonError(res, 400, "An inventoryItemId is required.");

  try {
    const levels = await getInventoryLevels(auth.store, inventoryItemId);
    return res.status(200).json({ levels });
  } catch (error) {
    if (error instanceof ShopifyAdminApiError) return jsonError(res, error.status, error.message);
    return jsonError(res, 502, error instanceof Error ? error.message : "Inventory levels could not be loaded.");
  }
}
