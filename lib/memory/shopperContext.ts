import { isMemoryConfigured } from "./db.ts";
import { getProfile } from "./profileStore.ts";
import { currentShopper, type AuthLike } from "./shopperIdentity.ts";
import { readShopperSession } from "./shopperSession.ts";
import type { ShopperProfile, StoreKey } from "./types.ts";

/**
 * Saved profile with needs stated in this chat layered on top (for ranking
 * only; nothing here is written). Works for unidentified shoppers too, using
 * only what they said in this chat. Never throws.
 */
export async function effectiveProfile(auth: AuthLike | null | undefined, store: StoreKey): Promise<ShopperProfile | null> {
  const shopper = currentShopper(auth);
  let saved: ShopperProfile | null = null;
  if (shopper && isMemoryConfigured()) saved = await getProfile(store, shopper.email).catch(() => null);
  const pending = readShopperSession()?.pending[store] ?? {};
  if (!saved && Object.keys(pending).length === 0) return null;

  const base: ShopperProfile = saved ?? {
    store,
    email: shopper?.email ?? "",
    skinType: null,
    size: null,
    budget: null,
    recentItems: [],
    shopifyCustomer: null,
    updatedAt: new Date().toISOString(),
  };
  const statedBudget =
    pending.budgetMinINR !== undefined || pending.budgetMaxINR !== undefined
      ? { minINR: pending.budgetMinINR ?? null, maxINR: pending.budgetMaxINR ?? null, source: "stated" as const }
      : null;
  return {
    ...base,
    skinType: store === "glowlab" ? (pending.skinType ?? base.skinType) : null,
    size: store === "urbanthread" ? (pending.size ?? base.size) : null,
    budget: statedBudget ?? base.budget,
  };
}
