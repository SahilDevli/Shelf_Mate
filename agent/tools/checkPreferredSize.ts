import { defineTool } from "eve/tools";
import { z } from "zod";
import { productIdSchema } from "../../lib/shopify/schemas.ts";
import { getProductDetails } from "../../lib/shopify/operations.ts";
import { getDefaultUcpClient } from "../../lib/shopify/ucp-client.ts";
import { effectiveProfile } from "../../lib/memory/shopperContext.ts";
import { resolveSize } from "../../lib/memory/sizeFallback.ts";

export default defineTool({
  description:
    "UrbanThread only. Check the shopper's size (saved, or stated in this chat) against a product's live variant " +
    "availability. Returns the preferred variant, or the closest in-stock sizes (which need the shopper's explicit " +
    "confirmation before any cart change), or 'unavailable'.",
  inputSchema: z.object({ productId: productIdSchema }),
  label: { start: () => "Check your size availability" },
  async execute({ productId }, ctx) {
    const profile = await effectiveProfile(ctx.session.auth.current, "urbanthread");
    const size = profile?.size;
    if (!size) return { ok: false as const, error: "No clothing size is known; ask the shopper for it." };

    const { product } = await getProductDetails(
      getDefaultUcpClient(),
      { store: "urbanthread", productId, country: "IN" },
      ctx.abortSignal,
    );
    const variants = product.variants.map((v) => ({ ...v, image: undefined }));
    return { ok: true as const, productTitle: product.title, result: resolveSize(size, variants) };
  },
});
