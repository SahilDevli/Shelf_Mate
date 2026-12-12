import { lookupProducts } from "../shopify/operations.ts";
import { getDefaultUcpClient } from "../shopify/ucp-client.ts";
import type { ProductSummary } from "../shopify/types.ts";
import { recordCartAdd } from "./profileStore.ts";
import { readShopperSession, updateShopperSession } from "./shopperSession.ts";
import { CLOTHING_SIZES, type ClothingSize, type PendingNeeds, type StoreKey } from "./types.ts";

export interface AddedLine {
  variantId: string;
  quantity: number;
}

function sizeOf(options: { name: string; label: string }[]): ClothingSize | null {
  const label = options.find((o) => /size/i.test(o.name))?.label.trim().toUpperCase();
  return label && (CLOTHING_SIZES as readonly string[]).includes(label) ? (label as ClothingSize) : null;
}

/** Finds each variant in this store's catalog (authoritative title, price and options). */
async function describeVariants(store: StoreKey, variantIds: string[], signal?: AbortSignal) {
  const found = new Map<string, { product: ProductSummary; variant: ProductSummary["variants"][number] }>();
  for (let i = 0; i < variantIds.length; i += 10) {
    const { products } = await lookupProducts(
      getDefaultUcpClient(),
      { store, ids: variantIds.slice(i, i + 10), country: "IN" },
      signal,
    );
    for (const product of products)
      for (const variant of product.variants)
        if (variantIds.includes(variant.id)) found.set(variant.id, { product, variant });
  }
  return found;
}

/**
 * Saves what the shopper just added to their cart, plus the needs they stated
 * in this chat for that store. Best-effort: never throws, so a database
 * problem cannot break a cart change. Returns how many lines were recorded.
 */
export async function rememberCartAdds(
  email: string,
  store: StoreKey,
  lines: readonly AddedLine[],
  eventKey: string,
  signal?: AbortSignal,
): Promise<number> {
  if (lines.length === 0) return 0;
  try {
    const info = await describeVariants(store, lines.map((l) => l.variantId), signal);
    const pending: PendingNeeds = readShopperSession()?.pending[store] ?? {};
    let recorded = 0;
    for (const line of lines) {
      const hit = info.get(line.variantId);
      if (!hit) continue; // not in this store's catalog: never record it
      const price = hit.variant.price?.amount ?? hit.product.priceRange?.min.amount;
      const res = await recordCartAdd(store, email, {
        eventId: `${eventKey}:${line.variantId}`,
        item: {
          productId: hit.product.id,
          variantId: line.variantId,
          title: hit.product.title.slice(0, 200),
          variantTitle: hit.variant.title && hit.variant.title !== "Default Title" ? hit.variant.title.slice(0, 120) : null,
          unitPriceINR: price === undefined ? null : price / 100,
          quantity: line.quantity,
        },
        variantSize: store === "urbanthread" ? sizeOf(hit.variant.options) : null,
        pending,
      });
      if (res.recorded) recorded += 1;
    }
    // Pending needs are now part of the profile.
    if (recorded > 0) updateShopperSession((s) => ({ ...s, pending: { ...s.pending, [store]: {} } }));
    return recorded;
  } catch (e) {
    console.error("[memory] Could not record cart add:", e instanceof Error ? e.message : e);
    return 0;
  }
}
