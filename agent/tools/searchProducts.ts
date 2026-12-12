import { defineTool } from "eve/tools";
import { searchProductsInput } from "../../lib/shopify/schemas.ts";
import { productsForModel, searchProducts } from "../../lib/shopify/operations.ts";
import { getDefaultUcpClient } from "../../lib/shopify/ucp-client.ts";
import { effectiveProfile } from "../../lib/memory/shopperContext.ts";
import { rankProducts } from "../../lib/memory/personalize.ts";

export default defineTool({
  description:
    "Search one store's product catalog (Shopify search_catalog). Choose the store first: " +
    '"urbanthread" for apparel, "glowlab" for beauty/skincare. Returns products with variant IDs, ' +
    "prices (minor units + formatted) and availability. Use pagination.cursor to fetch more results. " +
    "Never use IDs from one store in another. Results are personalised: products with matchReasons fit the " +
    "shopper's skin type/size/budget; alreadyAdded marks items they already put in a cart.",
  inputSchema: searchProductsInput,
  label: { start: ({ store, query }) => `Search ${store}${query ? ` for "${query}"` : ""}` },
  async execute(input, ctx) {
    const result = await searchProducts(getDefaultUcpClient(), input, ctx.abortSignal);
    // Personalization is best-effort: any failure returns the plain results.
    try {
      const profile = await effectiveProfile(ctx.session.auth.current, result.store);
      const ranked = rankProducts(profile, result.products);
      return ranked.personalized
        ? {
            ...result,
            products: ranked.products,
            personalizedOrder:
              "Products with matchReasons fit the shopper's profile and are listed first; alreadyAdded items are last.",
          }
        : result;
    } catch {
      return result;
    }
  },
  toModelOutput: (output) => ({ type: "json", value: productsForModel(output) }),
});
