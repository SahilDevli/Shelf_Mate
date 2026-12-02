import { defineTool } from "eve/tools";
import { z } from "zod";
import type { AdminStore } from "../../lib/admin/server.ts";
import { listCustomers, ShopifyAdminApiError } from "../../lib/admin/shopifyAdminClient.ts";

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

type AdminCustomersResult =
  | {
      success: true;
      store: AdminStore;
      totalReturned: number;
      hasMore: boolean;
      customers: {
        id: string;
        displayName: string;
        email: string | null;
        state: string | null;
        ordersCount: number;
        totalSpent: string;
        currency: string;
        createdAt: string;
      }[];
    }
  | {
      success: false;
      store: AdminStore;
      error: { code: string; message: string };
    };

export default defineTool({
  description: "Admin only. List latest customers for the active admin store.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(250).default(50) }),
  label: { start: ({ limit }) => `Admin customers (${limit})` },
  async execute({ limit }, ctx): Promise<AdminCustomersResult> {
    const store = requireAdminStore(ctx);

    try {
      const page = await listCustomers(store, { first: limit });
      return {
        success: true,
        store,
        totalReturned: page.items.length,
        hasMore: page.pageInfo.hasNextPage,
        customers: page.items.map((customer) => ({
          id: customer.id,
          displayName: customer.displayName,
          email: customer.email,
          state: customer.state,
          ordersCount: Number(customer.numberOfOrders),
          totalSpent: customer.amountSpent.amount,
          currency: customer.amountSpent.currencyCode,
          createdAt: customer.createdAt,
        })),
      };
    } catch (error) {
      if (error instanceof ShopifyAdminApiError) {
        // Never log customer PII; the Shopify error message here only describes
        // the API/permission failure, not customer data.
        return {
          success: false,
          store,
          error: {
            code:
              error.code === "forbidden"
                ? "SHOPIFY_PERMISSION_ERROR"
                : error.code === "unauthorized"
                  ? "SHOPIFY_AUTH_ERROR"
                  : error.code === "rate_limited"
                    ? "SHOPIFY_RATE_LIMITED"
                    : error.code === "not_found"
                      ? "SHOPIFY_NOT_FOUND"
                      : "SHOPIFY_API_ERROR",
            message: error.message,
          },
        };
      }
      return {
        success: false,
        store,
        error: {
          code: "UNKNOWN_ERROR",
          message: error instanceof Error ? error.message : "Customers could not be loaded.",
        },
      };
    }
  },
});
