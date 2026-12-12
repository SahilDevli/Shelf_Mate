import { defineHook } from "eve/hooks";
import { rememberCartAdds } from "../../lib/memory/cartMemory.ts";
import { cartAddFromAuth, currentShopper } from "../../lib/memory/shopperIdentity.ts";

/**
 * The chat's "Add to cart" button adds the item to the storefront cart in the
 * browser, then sends a chat message carrying a cart-add header. This hook
 * saves that add to the shopper's profile before the model answers.
 */
export default defineHook({
  events: {
    async "turn.started"(_event, ctx) {
      const auth = ctx.session.auth.current;
      const signal = cartAddFromAuth(auth);
      if (!signal) return;
      const shopper = currentShopper(auth);
      if (!shopper) return;
      await rememberCartAdds(
        shopper.email,
        signal.store,
        [{ variantId: signal.variantId, quantity: signal.quantity }],
        `button:${signal.id}`,
      );
    },
  },
});
