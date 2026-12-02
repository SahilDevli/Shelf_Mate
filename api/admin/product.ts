import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { getQuery, jsonError } from "../../lib/admin/server";
import { requireAdminHeaders, getProductDetails, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = requireAdminHeaders(req);
  if ("error" in auth) return jsonError(res, 401, auth.error);

  const id = getQuery(req, "id");
  if (!id) return jsonError(res, 400, "A product id is required.");

  try {
    const product = await getProductDetails(auth.store, id);
    return res.status(200).json({ product });
  } catch (error) {
    if (error instanceof ShopifyAdminApiError) return jsonError(res, error.status, error.message);
    return jsonError(res, 502, error instanceof Error ? error.message : "Product details could not be loaded.");
  }
}
