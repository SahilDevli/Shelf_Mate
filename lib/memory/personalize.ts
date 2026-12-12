import type { ProductSummary } from "../shopify/types.ts";
import { resolveSize } from "./sizeFallback.ts";
import type { Budget, ShopperProfile } from "./types.ts";

/** Rupee range used for ranking. A cart-derived budget is a soft hint, so it gets 25% headroom. */
export function budgetWindow(b: Budget | null): { min: number | null; max: number | null } | null {
  if (!b) return null;
  if (b.source === "stated") return { min: b.minINR, max: b.maxINR };
  return { min: b.minINR === null ? null : b.minINR * 0.75, max: b.maxINR === null ? null : b.maxINR * 1.25 };
}

export type PersonalizedProduct = ProductSummary & { matchReasons: string[]; alreadyAdded?: true };

/**
 * Matching products first, products the shopper already carted last, the rest in
 * their original order. A reason is added only when the product data supports
 * it (skin type in tags/description, size variant available, price in budget).
 */
export function rankProducts(
  profile: ShopperProfile | null,
  products: readonly ProductSummary[],
): { products: PersonalizedProduct[]; personalized: boolean } {
  if (!profile) return { products: products.map((p) => ({ ...p, matchReasons: [] })), personalized: false };
  const carted = new Set(profile.recentItems.map((i) => i.productId).filter(Boolean));
  const range = budgetWindow(profile.budget);

  const scored = products.map((p, index) => {
    const reasons: string[] = [];
    if (profile.store === "glowlab" && profile.skinType) {
      const text = `${p.title} ${p.description ?? ""} ${(p.tags ?? []).join(" ")}`.toLowerCase();
      if (new RegExp(`\\b${profile.skinType}\\b`).test(text)) reasons.push(`suits ${profile.skinType} skin`);
    }
    if (profile.store === "urbanthread" && profile.size) {
      if (resolveSize(profile.size, p.variants).status === "preferred_available")
        reasons.push(`size ${profile.size} in stock`);
    }
    const low = p.priceRange?.min.amount;
    if (range && low !== undefined) {
      const high = p.priceRange?.max.amount ?? low;
      const maxOk = range.max === null || low <= range.max * 100;
      const minOk = range.min === null || high >= range.min * 100;
      if (maxOk && minOk) reasons.push("within your budget");
    }
    const already = carted.has(p.id);
    return { p, index, reasons, already, score: already ? -1 : reasons.length };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return {
    products: scored.map((s) => ({
      ...s.p,
      matchReasons: s.reasons,
      ...(s.already ? { alreadyAdded: true as const } : {}),
    })),
    personalized: scored.some((s) => s.reasons.length > 0 || s.already),
  };
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function describeBudget(b: Budget | null): string | null {
  if (!b) return null;
  const range =
    b.minINR !== null && b.maxINR !== null
      ? `${inr(b.minINR)}–${inr(b.maxINR)}`
      : b.maxINR !== null
        ? `under ${inr(b.maxINR)}`
        : `from ${inr(b.minINR!)}`;
  return `${range} (${b.source === "stated" ? "stated by the shopper" : "from items they added to cart"})`;
}

/** Model-facing summary of one profile (no internal IDs). */
export function summarizeProfile(p: ShopperProfile) {
  return {
    store: p.store,
    ...(p.skinType ? { skinType: p.skinType } : {}),
    ...(p.size ? { size: p.size } : {}),
    ...(p.budget ? { budget: describeBudget(p.budget) } : {}),
    ...(p.recentItems.length
      ? {
          recentlyAddedToCart: p.recentItems.slice(0, 5).map(
            (i) =>
              `${i.title}${i.variantTitle ? ` (${i.variantTitle})` : ""}${i.unitPriceINR !== null ? ` ${inr(i.unitPriceINR)}` : ""}`,
          ),
        }
      : {}),
  };
}

/** Context block placed before the model answers. */
export function formatRecall(email: string, profiles: readonly ShopperProfile[]): string {
  const lines = profiles
    .map(summarizeProfile)
    .filter((s) => Object.keys(s).length > 1)
    .map((s) => `- ${JSON.stringify(s)}`);
  return [
    `Returning shopper identified as ${email}.`,
    lines.length
      ? "Saved profile (each line is for one store; use it only for that store):\n" + lines.join("\n")
      : "Nothing is saved for them yet; preferences are saved when they add a product to the cart.",
    "Use the profile to personalise: search with their skin type/size and budget, suggest the NEXT product " +
      "(complementary to what they added, not the same item), and never ask again for something saved. " +
      "The shopper's current message always wins over the saved profile.",
  ].join("\n");
}
