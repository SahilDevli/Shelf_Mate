import { defineTool } from "eve/tools";
import { searchProductsInput } from "../../lib/shopify/schemas.ts";
import { searchProducts } from "../../lib/shopify/operations.ts";
import { getDefaultUcpClient } from "../../lib/shopify/ucp-client.ts";
import { identityFromAuth } from "../../lib/memory/identityFromAuth.ts";
import { memoryManager } from "../../lib/memory/memoryManager.ts";
import { rankProducts } from "../../lib/memory/personalize.ts";

export default defineTool({
  description:
    "Search one store's product catalog (Shopify search_catalog). Choose the store first: " +
    '"urbanthread" for apparel, "glowlab" for beauty/skincare. Returns products with variant IDs, ' +
    "prices (minor units + formatted) and availability. Use pagination.cursor to fetch more results. " +
    "Never use IDs from one store in another.",
  inputSchema: searchProductsInput,
  label: { start: ({ store, query }) => `Search ${store}${query ? ` for "${query}"` : ""}` },
  async execute(input, ctx) {
    const result = await searchProducts(getDefaultUcpClient(), input, ctx.abortSignal);
    // Personalization is best-effort: any failure returns the plain results.
    try {
      const identity = identityFromAuth(ctx.session.auth.current);
      if (!identity || (identity.store && identity.store !== result.store)) return result;
      const record = await memoryManager.get(identity, result.store);
      const ranked = rankProducts(record, result.products);
      return ranked.personalized
        ? { ...result, products: ranked.products, personalizedOrder: "Products with matchReasons match the shopper's saved preferences and are listed first; the rest follow." }
        : result;
    } catch {
      return result;
    }
  },
});
