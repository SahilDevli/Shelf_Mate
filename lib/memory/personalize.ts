import type { ProductSummary } from "../shopify/types.ts";
import { resolveSize } from "./sizeFallback.ts";
import type { CustomerRecord, PriceRange } from "./memoryTypes.ts";

/** Median unit price (INR) of previously added items; null with fewer than 3 priced items. */
export function typicalSpendINR(r: CustomerRecord | null): number | null {
  const prices = (r?.previousOrders ?? [])
    .flatMap((o) => o.items)
    .flatMap((i) => (i.unitPriceINR !== undefined ? [i.unitPriceINR] : []))
    .sort((a, b) => a - b);
  if (prices.length < 3) return null;
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 ? prices[mid]! : (prices[mid - 1]! + prices[mid]!) / 2;
}

/** The explicit saved budget wins; otherwise a soft cap derived from cart history. */
export function effectiveBudget(r: CustomerRecord | null): PriceRange | null {
  const explicit = r?.shoppingPreferences.priceRange;
  if (explicit) return explicit;
  const typical = typicalSpendINR(r);
  return typical === null ? null : { max: Math.round(typical * 1.25), currency: "INR" };
}

export type PersonalizedProduct = ProductSummary & { matchReasons: string[] };

/**
 * Orders products so those matching the shopper's saved preferences come first;
 * everything else follows in its original order. A reason is added only when the
 * product data itself supports it (skin type mentioned in title/description/tags,
 * size variant reported available, price inside the saved range).
 */
export function rankProducts(
  record: CustomerRecord | null,
  products: readonly ProductSummary[],
): { products: PersonalizedProduct[]; personalized: boolean } {
  const scored = products.map((p, index) => {
    const reasons: string[] = [];
    if (record?.store === "glowlab") {
      const skin = record.preferences.skinType;
      const text = `${p.title} ${p.description ?? ""} ${(p.tags ?? []).join(" ")}`.toLowerCase();
      if (skin && new RegExp(`\\b${skin}\\b`).test(text)) reasons.push(`mentions ${skin} skin`);
    }
    if (record?.store === "urbanthread") {
      const size = record.shoppingPreferences.clothingSize;
      if (size && resolveSize(size, p.variants).status === "preferred_available")
        reasons.push(`size ${size} in stock`);
    }
    const range = effectiveBudget(record);
    const price = p.priceRange?.min.amount;
    if (range && price !== undefined) {
      const maxOk = range.max === undefined || price <= range.max * 100;
      const minOk = range.min === undefined || (p.priceRange?.max.amount ?? price) >= range.min * 100;
      if (maxOk && minOk) reasons.push("within your usual budget");
    }
    return { p, index, reasons, score: reasons.length };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return {
    products: scored.map((s) => ({ ...s.p, matchReasons: s.reasons })),
    personalized: scored.some((s) => s.score > 0),
  };
}
