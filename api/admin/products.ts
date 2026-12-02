import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { getQuery, jsonError } from "../../lib/admin/server";
import { requireAdminHeaders, listProducts, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const auth = requireAdminHeaders(req);
  if ("error" in auth) return jsonError(res, 401, auth.error);

  const query = getQuery(req, "query") ?? undefined;
  const after = getQuery(req, "after") ?? undefined;
  const limitRaw = Number(getQuery(req, "limit") ?? "20");
  const first = Number.isFinite(limitRaw) ? limitRaw : 20;

  try {
    const page = await listProducts(auth.store, { first, after, query });
    return res.status(200).json(page);
  } catch (error) {
    if (error instanceof ShopifyAdminApiError) return jsonError(res, error.status, error.message);
    return jsonError(res, 502, error instanceof Error ? error.message : "Products could not be loaded.");
  }
}
