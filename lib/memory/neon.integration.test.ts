import { describe, expect, it } from "vitest";
import { MemoryManager } from "./memoryManager.ts";
import { NeonMemoryStore } from "./neonStore.ts";
import { effectiveBudget } from "./personalize.ts";
import type { CustomerIdentity } from "./memoryTypes.ts";

// Integration test against the real database; skipped unless DB_CONNECTION_STRING is set.
const url = process.env.DB_CONNECTION_STRING;

describe.skipIf(!url)("Neon store", () => {
  it("persists per-email, per-store data incl. order history, and cleans up", async () => {
    const store = new NeonMemoryStore(url!);
    const m = new MemoryManager(store);
    const email = `vitest-${Date.now()}@example.invalid`;
    const gl: CustomerIdentity = { kind: "shopify", subject: email, store: "glowlab" };
    const ut: CustomerIdentity = { kind: "shopify", subject: email, store: "urbanthread" };
    try {
      expect(await m.get(gl, "glowlab")).toBeNull();
      await m.remember(gl, "glowlab", "skinType", "dry");
      await m.setBudget(gl, "glowlab", undefined, 1000);
      await m.recordOrder(gl, "glowlab", [{ title: "Cream", quantity: 1, unitPriceINR: 800 }]);
      await m.remember(ut, "urbanthread", "clothingSize", "M");

      const g = await new MemoryManager(store).get(gl, "glowlab");
      expect(g?.preferences.skinType).toBe("dry");
      expect(g?.shoppingPreferences.priceRange).toEqual({ max: 1000, currency: "INR" });
      expect(g?.previousOrders).toHaveLength(1);
      expect(g?.shoppingPreferences.clothingSize).toBeNull();

      const u = await m.get(ut, "urbanthread");
      expect(u?.shoppingPreferences.clothingSize).toBe("M");
      expect(u?.preferences.skinType).toBeNull();
      expect(u?.previousOrders).toEqual([]);

      await m.remember(gl, "glowlab", "skinType", "oily"); // correction keeps the rest
      const g2 = await m.get(gl, "glowlab");
      expect(g2?.preferences.skinType).toBe("oily");
      expect(g2?.previousOrders).toHaveLength(1);
      expect(effectiveBudget(g2)).toEqual({ max: 1000, currency: "INR" });
    } finally {
      await m.forgetAll(gl, "glowlab");
      await m.forgetAll(ut, "urbanthread");
      expect(await m.get(gl, "glowlab")).toBeNull();
      await store.close();
    }
  }, 30_000);
});
