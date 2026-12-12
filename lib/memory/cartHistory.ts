import { identityFromAuth } from "./identityFromAuth.ts";
import { memoryManager } from "./memoryManager.ts";
import type { StoreKey } from "./memoryTypes.ts";

interface CartLike {
  lineItems: { variantId: string; title?: string; quantity: number; unitPriceMinor?: number }[];
}

/**
 * Best-effort: stores the items the shopper just added (approved) to their cart
 * as order history. Never throws, so a database problem cannot break a cart change.
 */
export async function recordCartAdds(
  auth: Parameters<typeof identityFromAuth>[0],
  store: StoreKey,
  cart: CartLike,
  addedVariantIds: readonly string[],
  quantities: ReadonlyMap<string, number>,
): Promise<void> {
  try {
    const identity = identityFromAuth(auth);
    if (!identity || (identity.store && identity.store !== store)) return;
    const added = new Set(addedVariantIds);
    const items = cart.lineItems
      .filter((l) => added.has(l.variantId))
      .map((l) => ({
        variantId: l.variantId,
        title: (l.title ?? "Item").slice(0, 200),
        quantity: Math.min(1000, Math.max(1, quantities.get(l.variantId) ?? l.quantity)),
        ...(l.unitPriceMinor !== undefined ? { unitPriceINR: l.unitPriceMinor / 100 } : {}),
      }));
    await memoryManager.recordOrder(identity, store, items);
  } catch {
    /* ignore */
  }
}
