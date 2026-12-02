import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminRest, type AdminStore } from "../../lib/admin/server.ts";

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

function requireAdminStore(ctx: { session: { auth: { current: unknown } } }): AdminStore {
  const auth = ctx.session.auth.current as
    | {
        authenticator?: string;
        attributes?: { store?: string; admin?: boolean };
      }
    | null;
  const store = auth?.attributes?.store;
  if (auth?.authenticator !== "shelfmate-admin" || (store !== "urbanthread" && store !== "glowlab")) {
    throw new Error("Admin mode is required. Use Store admin login in the top bar first.");
  }
  return store;
}

export default defineTool({
  description: "Admin only. List latest orders for the active admin store.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(250).default(50) }),
  label: { start: ({ limit }) => `Admin orders (${limit})` },
  async execute({ limit }, ctx) {
    const store = requireAdminStore(ctx);
    const payload = await adminRest<{ orders: ShopifyOrder[] }>(store, "orders.json", {
      status: "any",
      limit: String(limit),
      order: "created_at desc",
      fields: "id,name,created_at,email,financial_status,fulfillment_status,total_price,currency",
    });
    return {
      store,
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
    };
  },
});
