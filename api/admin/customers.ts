import type { ApiRequest, ApiResponse } from "../../lib/admin/server";
import { adminRest, getAdminSession, getQuery, jsonError } from "../../lib/admin/server";

type ShopifyCustomer = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  state: string;
  orders_count: number;
  total_spent: string;
  created_at: string;
};

function displayName(customer: ShopifyCustomer) {
  const full = `${customer.first_name ?? ""} ${customer.last_name ?? ""}`.trim();
  return full || "Unnamed customer";
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== "GET") return res.status(405).end();
  const session = getAdminSession(req);
  if (!session) return jsonError(res, 401, "Your admin session has expired. Sign in again.");

  const requestedLimit = Number(getQuery(req, "limit") ?? "50");
  const limit = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(250, Math.floor(requestedLimit)))
    : 50;

  try {
    const payload = await adminRest<{ customers: ShopifyCustomer[] }>(session.store, "customers.json", {
      limit: String(limit),
      fields: "id,first_name,last_name,email,state,orders_count,total_spent,created_at",
    });
    return res.status(200).json({
      customers: payload.customers.map((customer) => ({
        id: String(customer.id),
        name: displayName(customer),
        email: customer.email,
        state: customer.state,
        ordersCount: customer.orders_count,
        totalSpent: customer.total_spent,
        createdAt: customer.created_at,
      })),
    });
  } catch (error) {
    return jsonError(res, 502, error instanceof Error ? error.message : "Customers could not be loaded.");
  }
}
