import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { adminRest, getAdminSession, getQuery, jsonError } from "../../lib/admin/server";

type ShopifyOrder = {
  id: number;
  name: string;
  created_at: string;
  email: string | null;
  financial_status: string | null;
  fulfillment_status: string | null;
  total_price: string;
  currency: string;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const session = getAdminSession(req);
  if (!session) return jsonError(res, 401, "Your admin session has expired. Sign in again.");

  const requestedLimit = Number(getQuery(req, "limit") ?? "50");
  const limit = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(250, Math.floor(requestedLimit)))
    : 50;

  try {
    const payload = await adminRest<{ orders: ShopifyOrder[] }>(session.store, "orders.json", {
      status: "any",
      limit: String(limit),
      order: "created_at desc",
      fields:
        "id,name,created_at,email,financial_status,fulfillment_status,total_price,currency",
    });
    return res.status(200).json({
      orders: payload.orders.map((order) => ({
        id: String(order.id),
        name: order.name,
        createdAt: order.created_at,
        email: order.email,
        financialStatus: order.financial_status,
        fulfillmentStatus: order.fulfillment_status,
        totalPrice: order.total_price,
        currency: order.currency,
      })),
    });
  } catch (error) {
    return jsonError(res, 502, error instanceof Error ? error.message : "Orders could not be loaded.");
  }
}
