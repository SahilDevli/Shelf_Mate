import { adminGraphQL } from "../admin/shopifyAdminClient.ts";
import type { StoreKey } from "./types.ts";

export type CustomerCheck = "found" | "not_found" | "unchecked";

/**
 * Looks the email up in each store's Shopify customers (Admin API, server-side token).
 * "unchecked" means the check was not possible (no token, missing scope, network),
 * in which case the caller accepts the email without the check.
 */
export async function checkShopifyCustomer(email: string): Promise<Record<StoreKey, CustomerCheck>> {
  const stores: StoreKey[] = ["glowlab", "urbanthread"];
  const results = await Promise.all(
    stores.map(async (store): Promise<CustomerCheck> => {
      try {
        const data = await adminGraphQL<{ customers: { nodes: { id: string }[] } }>(
          store,
          `query ShopperByEmail($q: String!) { customers(first: 1, query: $q) { nodes { id } } }`,
          { q: `email:"${email}"` },
        );
        return data.customers.nodes.length > 0 ? "found" : "not_found";
      } catch {
        return "unchecked";
      }
    }),
  );
  return Object.fromEntries(stores.map((s, i) => [s, results[i]!])) as Record<StoreKey, CustomerCheck>;
}

/** Accept when found in any store, or when no store could be checked. Reject only a confirmed miss everywhere. */
export function decideCustomerCheck(checks: Record<StoreKey, CustomerCheck>) {
  const values = Object.values(checks);
  if (values.includes("found")) return { accepted: true, verified: true } as const;
  if (values.every((v) => v === "not_found")) return { accepted: false, verified: true } as const;
  return { accepted: true, verified: false } as const;
}
