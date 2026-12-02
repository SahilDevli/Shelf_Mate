import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { adminRestPages, getAdminSession, getQuery, jsonError } from "../../lib/admin/server";

type ShopifyOrder = {
  total_price: string;
  currency: string;
  fulfillment_status: string | null;
  cancelled_at: string | null;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const session = getAdminSession(req);
  if (!session) return jsonError(res, 401, "Your admin session has expired. Sign in again.");

  const requestedDays = Number(getQuery(req, "days") ?? "30");
  const days = [7, 30, 60].includes(requestedDays) ? requestedDays : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  try {
    const page = await adminRestPages<ShopifyOrder>(session.store, "orders.json", {
      status: "any",
      created_at_min: since,
      limit: "250",
      fields: "total_price,currency,fulfillment_status,cancelled_at",
    }, "orders", 5);
    const orders = page.items.filter((order) => !order.cancelled_at);
    let currency: string | null = null;
    let orderValue = 0;
    let unfulfilled = 0;
    for (const order of orders) {
      orderValue += Number(order.total_price) || 0;
      currency ??= order.currency;
      if (order.fulfillment_status !== "fulfilled") unfulfilled += 1;
    }
    return res.status(200).json({
      days,
      orderCount: orders.length,
      orderValue: Math.round(orderValue * 100) / 100,
      currency: currency ?? "INR",
      unfulfilledCount: unfulfilled,
      partial: page.hasNextPage,
      message: page.hasNextPage ? "Report totals include the first 1,250 matching orders." : undefined,
    });
  } catch (error) {
    return jsonError(res, 502, error instanceof Error ? error.message : "Report could not be loaded.");
  }
}
