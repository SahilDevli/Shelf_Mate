import { defineTool } from "eve/tools";
import { z } from "zod";
import { productIdSchema } from "../../lib/shopify/schemas.ts";
import { getProductDetails } from "../../lib/shopify/operations.ts";
import { getDefaultUcpClient } from "../../lib/shopify/ucp-client.ts";
import { identityFromAuth } from "../../lib/memory/identityFromAuth.ts";
import { memoryManager } from "../../lib/memory/memoryManager.ts";
import { resolveSize } from "../../lib/memory/sizeFallback.ts";

export default defineTool({
  description:
    "UrbanThread only. Check the shopper's remembered clothing size against a product's live variant availability. " +
    "Returns the preferred variant, or the closest in-stock sizes (which need the shopper's explicit confirmation " +
    "before any cart change), or 'unavailable'. Use after getProductDetails-worthy products when a size is remembered.",
  inputSchema: z.object({ productId: productIdSchema }),
  label: { start: () => "Check preferred size availability" },
  async execute({ productId }, ctx) {
    const identity = identityFromAuth(ctx.session.auth.current);
    if (!identity) return { ok: false as const, error: "No saved size is available for this session." };
    if (identity.store && identity.store !== "urbanthread")
      return { ok: false as const, error: "Clothing sizes apply to UrbanThread only." };

    const record = await memoryManager.get(identity, "urbanthread").catch(() => null);
    const size = record?.shoppingPreferences.clothingSize;
    if (!size) return { ok: false as const, error: "No clothing size is saved; ask the shopper for it." };

    const { product } = await getProductDetails(
      getDefaultUcpClient(),
      { store: "urbanthread", productId, country: "IN" },
      ctx.abortSignal,
    );
    return { ok: true as const, productTitle: product.title, result: resolveSize(size, product.variants) };
  },
});
