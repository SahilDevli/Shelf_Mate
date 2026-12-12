import { defineTool } from "eve/tools";
import { updateCartInput } from "../../lib/shopify/schemas.ts";
import { updateCart } from "../../lib/shopify/operations.ts";
import { updateCartApproval } from "../../lib/shopify/tool-policies.ts";
import { getDefaultUcpClient } from "../../lib/shopify/ucp-client.ts";
import { rememberCartAdds } from "../../lib/memory/cartMemory.ts";
import { currentShopper } from "../../lib/memory/shopperIdentity.ts";

export default defineTool({
  description:
    "Change an existing cart (Shopify update_cart). Requires the shopper's approval. Shopify replaces the whole " +
    "line-item list, so this tool first reads the current cart, applies your changes (setItems adds a variant or " +
    "sets its quantity; removeVariantIds removes variants) and submits the COMPLETE resulting list, preserving " +
    "all other lines. Explain the resulting cart before calling. To empty a cart use cancelCart.",
  inputSchema: updateCartInput,
  approval: updateCartApproval,
  label: { start: ({ store }) => `Update ${store} cart` },
  async execute(input, ctx) {
    const result = await updateCart(getDefaultUcpClient(), input, ctx.abortSignal);
    // Only variants that are new to the cart (or whose quantity went up) count as "added".
    const before = new Map(result.previous.map((l) => [l.variantId, l.quantity]));
    const added = input.setItems.filter((i) => i.quantity > (before.get(i.variantId) ?? 0));
    const shopper = currentShopper(ctx.session.auth.current);
    const remembered = shopper
      ? await rememberCartAdds(shopper.email, result.store, added, `${ctx.session.id}:${ctx.callId}`)
      : 0;
    return { ...result, savedToProfile: remembered > 0 };
  },
});
