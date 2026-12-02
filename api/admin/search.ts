import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { adminRest, adminRestPages, getAdminSession, jsonError, requireSameOrigin } from "../../lib/admin/server";

type ShopifyProduct = { id: number; title: string; handle: string; status: string };
type ShopifyOrder = {
  id: number;
  name: string;
  created_at: string;
  financial_status: string | null;
  fulfillment_status: string | null;
  total_price: string;
  currency: string;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "POST") return res.status(405).end();
  if (!requireSameOrigin(req)) return jsonError(res, 403, "Request origin was not allowed.");
  const session = getAdminSession(req);
  if (!session) return jsonError(res, 401, "Your admin session has expired. Sign in again.");
  const query = typeof req.body === "object" && req.body !== null && "query" in req.body && typeof req.body.query === "string"
    ? req.body.query.trim().slice(0, 80)
    : "";
  if (query.length < 2) return jsonError(res, 400, "Enter at least 2 characters to search.");

  try {
    const [productPage, orderPayload] = await Promise.all([
      adminRestPages<ShopifyProduct>(session.store, "products.json", { limit: "250", fields: "id,title,handle,status" }, "products", 5),
      adminRest<{ orders: ShopifyOrder[] }>(session.store, "orders.json", {
        status: "any",
        name: query.replace(/[^a-zA-Z0-9#_-]/g, ""),
        limit: "20",
        fields: "id,name,created_at,financial_status,fulfillment_status,total_price,currency",
      }),
    ]);
    const needle = query.toLocaleLowerCase();
    const products = productPage.items
      .filter((product) => product.title.toLocaleLowerCase().includes(needle))
      .slice(0, 20)
      .map((product) => ({ ...product, id: String(product.id) }));
    const orders = orderPayload.orders.map((order) => ({
      id: String(order.id),
      name: order.name,
      createdAt: order.created_at,
      displayFinancialStatus: order.financial_status,
      displayFulfillmentStatus: order.fulfillment_status?.toUpperCase() ?? null,
      totalPriceSet: { shopMoney: { amount: order.total_price, currencyCode: order.currency } },
    }));
    return res.status(200).json({ products, orders, productsPartial: productPage.hasNextPage });
  } catch (error) {
    return jsonError(res, 502, error instanceof Error ? error.message : "Search failed.");
  }
}
