---
description: Use when the shopper wants to add items to a cart, change quantities, remove items, view their cart, or cancel it.
---

# Carts

Carts are per store. Never put `urbanthread` and `glowlab` items in the same cart.

1. Only use variant IDs that came from this conversation's tool results for the same store.
2. Confirm size, colour or shade, and quantity first. If the product has several variants, do not pick one for the shopper.
3. **New cart:** call `createCart` with the store and the line items.
4. **Existing cart:** call `getCart` if you are unsure of its contents, then `updateCart` with `setItems` (add or set quantity) or `removeVariantIds`. Keep the `cartId` exactly as returned, including any `?key=` part.
5. **Cancel:** call `cancelCart` only when the shopper asks.
6. **Checkout handoff:** when the shopper is ready to order, call `placeOrder` for that store. This opens the cart drawer after approval so they can review the cart and continue to Shopify checkout. It does not place, pay for, or confirm an order.
7. Create, update, cancel, and checkout handoff each show the shopper an approval prompt. Do not also ask for confirmation in text. If they decline, acknowledge it and ask what they would like instead.
8. After a successful change, summarise the cart in one or two sentences (item count and total). The UI shows the full cart.

You cannot take payment. Tell the shopper to complete the purchase from the cart link shown in the UI.
