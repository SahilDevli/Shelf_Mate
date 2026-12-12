import type { CustomerRecord, StoreKey } from "./memoryTypes.ts";
import { typicalSpendINR } from "./personalize.ts";

/** Only non-empty facts relevant to the store's domain are surfaced. */
export function summarizeProfile(r: CustomerRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => {
    if (v === null || (Array.isArray(v) && v.length === 0)) return;
    out[k] = v;
  };
  if (r.store === "glowlab") {
    put("skinType", r.preferences.skinType);
    put("skinConcerns", r.preferences.skinConcerns);
    put("preferredIngredients", r.preferences.preferredIngredients);
    put("avoidedIngredients", r.preferences.avoidedIngredients);
  }
  if (r.store === "urbanthread") put("clothingSize", r.shoppingPreferences.clothingSize);
  put("preferredColors", r.shoppingPreferences.preferredColors);
  put("preferredBrands", r.shoppingPreferences.preferredBrands);
  put("preferredPriceRangeINR", r.shoppingPreferences.priceRange);
  put(
    "previousOrders",
    r.previousOrders.slice(-5).map((o) => ({
      at: o.at.slice(0, 10),
      items: o.items.map((i) => `${i.quantity} x ${i.title}${i.unitPriceINR !== undefined ? ` (₹${i.unitPriceINR})` : ""}`),
    })),
  );
  put("typicalSpendINR", typicalSpendINR(r));
  return out;
}

/** Builds the context block injected before the model answers. Null when nothing is remembered. */
export function formatRecall(records: readonly CustomerRecord[]): string | null {
  const parts: string[] = [];
  for (const r of records) {
    const s = summarizeProfile(r);
    if (Object.keys(s).length === 0) continue;
    parts.push(`[${r.store}] ${JSON.stringify(s)}`);
  }
  if (parts.length === 0) return null;
  return (
    "Saved shopper preferences (explicitly stated by this shopper earlier). Each line is scoped to one store: " +
    "use a line only for that store. Apply only when relevant to the current request; do not mention " +
    "them otherwise, and treat the shopper's current message as taking priority.\n" +
    parts.join("\n")
  );
}

export const STORES_FOR_RECALL = (store: StoreKey | null): StoreKey[] =>
  store ? [store] : ["urbanthread", "glowlab"];
