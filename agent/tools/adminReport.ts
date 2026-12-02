import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminRestPages, type AdminStore } from "../../lib/admin/server.ts";

type ShopifyOrder = {
  total_price: string;
  currency: string;
  fulfillment_status: string | null;
  cancelled_at: string | null;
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
  description:
    "Admin only. Get sales summary for the active admin store: order count, total order value, and unfulfilled count for 7, 30, or 60 days.",
  inputSchema: z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(60)]).default(30) }),
  label: { start: ({ days }) => `Admin sales report (${days}d)` },
  async execute({ days }, ctx) {
    const store = requireAdminStore(ctx);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const page = await adminRestPages<ShopifyOrder>(
      store,
      "orders.json",
      {
        status: "any",
        created_at_min: since,
        limit: "250",
        fields: "total_price,currency,fulfillment_status,cancelled_at",
      },
      "orders",
      5,
    );
    const orders = page.items.filter((order) => !order.cancelled_at);
    let currency: string | null = null;
    let orderValue = 0;
    let unfulfilled = 0;
    for (const order of orders) {
      orderValue += Number(order.total_price) || 0;
      currency ??= order.currency;
      if (order.fulfillment_status !== "fulfilled") unfulfilled += 1;
    }
    return {
      store,
      days,
      orderCount: orders.length,
      orderValue: Math.round(orderValue * 100) / 100,
      currency: currency ?? "INR",
      unfulfilledCount: unfulfilled,
      partial: page.hasNextPage,
      message: page.hasNextPage ? "Totals include the first 1,250 matching orders." : undefined,
    };
  },
});
