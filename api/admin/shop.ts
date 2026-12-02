import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { jsonError } from "../../lib/admin/server";
import { requireAdminHeaders, getShopDetails, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = requireAdminHeaders(req);
  if ("error" in auth) return jsonError(res, 401, auth.error);

  try {
    const shop = await getShopDetails(auth.store);
    return res.status(200).json({ shop });
  } catch (error) {
    if (error instanceof ShopifyAdminApiError) return jsonError(res, error.status, error.message);
    return jsonError(res, 502, error instanceof Error ? error.message : "Shop details could not be loaded.");
  }
}
