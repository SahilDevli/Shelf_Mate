import { defineTool } from "eve/tools";
import { placeOrderInput } from "../../lib/shopify/schemas.ts";
import { placeOrderApproval } from "../../lib/shopify/tool-policies.ts";

/**
 * Requests the UI to open the selected store's cart. Payment and order creation
 * remain on Shopify checkout; this tool never submits an order or payment.
 */
export default defineTool({
  description:
    "Start the order handoff for a store by opening its cart drawer after shopper approval. " +
    "The shopper reviews the cart and completes checkout and payment on Shopify. " +
    "This does not create or pay for an order.",
  inputSchema: placeOrderInput,
  approval: placeOrderApproval,
  label: { start: ({ store }) => `Open ${store} checkout` },
  async execute(input) {
    return {
      store: input.store,
      checkoutHandoffRequested: true,
      message: "The cart drawer is open. Review your items and use its Shopify checkout button to place the order.",
    };
  },
});
