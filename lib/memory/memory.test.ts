import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { identityFromAuth } from "./identityFromAuth.ts";
import { parseVisitorId } from "./identity.ts";
import { MemoryError, MemoryManager, resolveMemoryStore } from "./memoryManager.ts";
import { JsonDirMemoryStore } from "./memoryStore.ts";
import { rankProducts } from "./personalize.ts";
import type { ProductSummary } from "../shopify/types.ts";
import { formatRecall } from "./memoryRetriever.ts";
import { normalizeEmail } from "./email.ts";
import { resolveSize } from "./sizeFallback.ts";
import type { CustomerIdentity } from "./memoryTypes.ts";

let dir: string;
let m: MemoryManager;
const anon = (s: string): CustomerIdentity => ({ kind: "anonymous", subject: s, store: null });
const A = anon("11111111-1111-4111-8111-111111111111");
const B = anon("22222222-2222-4222-8222-222222222222");
const jsonFiles = async () => (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "mem-"));
  m = new MemoryManager(new JsonDirMemoryStore(dir));
});

describe("customer memory", () => {
  it("1. creates a unique id per first-time customer", async () => {
    const a = await m.remember(A, "glowlab", "skinType", "dry");
    const b = await m.remember(B, "glowlab", "skinType", "oily");
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.id).not.toBe(b.id);
  });

  it("2/3. saves dry skin and a later session retrieves it", async () => {
    await m.remember(A, "glowlab", "skinType", "Dry");
    const again = new MemoryManager(new JsonDirMemoryStore(dir));
    const rec = await again.get(A, "glowlab");
    expect(rec?.preferences.skinType).toBe("dry");
    expect(formatRecall([rec!])).toContain("dry");
  });

  it("4. corrects dry -> combination, dedupes lists", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    const r = await m.remember(A, "glowlab", "skinType", "combination");
    expect(r.preferences.skinType).toBe("combination");
    await m.remember(A, "glowlab", "preferredIngredients", "Niacinamide");
    const r2 = await m.remember(A, "glowlab", "preferredIngredients", "niacinamide");
    expect(r2.preferences.preferredIngredients).toEqual(["niacinamide"]);
  });

  it("5. another customer cannot see it", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    expect(await m.get(B, "glowlab")).toBeNull();
  });

  it("6. stores are isolated", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    await m.remember(A, "urbanthread", "clothingSize", "m");
    expect((await m.get(A, "urbanthread"))?.preferences.skinType).toBeNull();
    expect((await m.get(A, "glowlab"))?.shoppingPreferences.clothingSize).toBeNull();
    const shopify: CustomerIdentity = { kind: "shopify", subject: "gid://x/1", store: "glowlab" };
    expect(() => resolveMemoryStore(shopify, "urbanthread")).toThrow(MemoryError);
    expect(resolveMemoryStore(shopify)).toBe("glowlab");
  });

  it("7. forgets a specific preference", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    await m.remember(A, "glowlab", "avoidedIngredients", "fragrance");
    const f = await m.forget(A, "glowlab", "avoidedIngredients", "Fragrance");
    expect(f.changed).toBe(true);
    expect(f.record?.preferences.avoidedIngredients).toEqual([]);
    expect(f.record?.preferences.skinType).toBe("dry");
  });

  it("rejects uncertain, empty, secret values and never overwrites", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    await expect(m.remember(A, "glowlab", "skinType", "maybe oily")).rejects.toThrow(MemoryError);
    await expect(m.remember(A, "glowlab", "skinConcerns", "  ")).rejects.toThrow(MemoryError);
    await expect(m.remember(A, "glowlab", "preferredBrands", "password hunter2")).rejects.toThrow(MemoryError);
    expect((await m.get(A, "glowlab"))?.preferences.skinType).toBe("dry");
  });

  it("survives concurrent writes", async () => {
    await Promise.all(
      Array.from({ length: 25 }, (_, i) => m.remember(A, "urbanthread", "preferredColors", `c${i}`)),
    );
    expect((await m.get(A, "urbanthread"))?.shoppingPreferences.preferredColors).toHaveLength(25);
  });

  it("recovers from a corrupt file", async () => {
    await m.remember(A, "glowlab", "skinType", "dry");
    const [name] = await jsonFiles();
    await fs.writeFile(path.join(dir, name!), "{not json");
    expect(await m.get(A, "glowlab")).toBeNull();
    await m.remember(A, "glowlab", "skinType", "oily");
    expect((await m.get(A, "glowlab"))?.preferences.skinType).toBe("oily");
  });
});

describe("identity", () => {
  it("maps only trusted authenticators", () => {
    expect(identityFromAuth({ authenticator: "none", principalId: "anonymous" })).toBeNull();
    expect(
      identityFromAuth({
        authenticator: "shopify-customer-account",
        principalId: "g",
        attributes: { store: "glowlab", email: "  Jane@Example.COM " },
      }),
    ).toEqual({ kind: "shopify", subject: "jane@example.com", store: "glowlab" });
    expect(parseVisitorId("nope")).toBeNull();
    expect(parseVisitorId(A.subject)).toBe(A.subject);
  });

  it("11. missing or invalid verified email disables memory safely", () => {
    for (const email of [undefined, null, "", "not-an-email", "a@b", 42, "x y@z.com"]) {
      expect(
        identityFromAuth({
          authenticator: "shopify-customer-account",
          principalId: "g",
          attributes: { store: "urbanthread", email },
        }),
      ).toBeNull();
    }
    expect(normalizeEmail("A@B.co")).toBe("a@b.co");
  });
});

const shopper = (email: string, store: "urbanthread" | "glowlab"): CustomerIdentity => ({
  kind: "shopify",
  subject: email,
  store,
});

describe("email-keyed shopper memory", () => {
  it("2/3/4. saves size M, retrieves in a new manager, then updates to L", async () => {
    const me = shopper("jane@example.com", "urbanthread");
    expect(await m.get(me, "urbanthread")).toBeNull(); // 1. first-time shopper
    await m.remember(me, "urbanthread", "clothingSize", "m");
    const later = new MemoryManager(new JsonDirMemoryStore(dir));
    expect((await later.get(me, "urbanthread"))?.shoppingPreferences.clothingSize).toBe("M");
    await later.remember(me, "urbanthread", "clothingSize", "L");
    expect((await later.get(me, "urbanthread"))?.shoppingPreferences.clothingSize).toBe("L");
    await expect(m.remember(me, "urbanthread", "clothingSize", "42")).rejects.toThrow(MemoryError);
  });

  it("5/6. skin type and budget coexist; budget keeps skin type", async () => {
    const me = shopper("jane@example.com", "glowlab");
    await m.remember(me, "glowlab", "skinType", "dry");
    const r = await m.setBudget(me, "glowlab", undefined, 1000);
    expect(r.preferences.skinType).toBe("dry");
    expect(r.shoppingPreferences.priceRange).toEqual({ max: 1000, currency: "INR" });
    expect(formatRecall([r])).toContain('"max":1000');
    await m.recordOrder(me, "glowlab", [{ title: "Gel", quantity: 2, unitPriceINR: 400 }]);
    expect(formatRecall([(await m.get(me, "glowlab"))!])).toContain("2 x Gel");
    await expect(m.setBudget(me, "glowlab", 500, 100)).rejects.toThrow(MemoryError);
    await expect(m.setBudget(me, "glowlab")).rejects.toThrow(MemoryError);
    expect((await m.clearBudget(me, "glowlab")).record?.shoppingPreferences.priceRange).toBeNull();
  });

  it("7/10. stores and shoppers are isolated", async () => {
    const ut = shopper("jane@example.com", "urbanthread");
    const gl = shopper("jane@example.com", "glowlab");
    const other = shopper("bob@example.com", "urbanthread");
    await m.remember(ut, "urbanthread", "clothingSize", "M");
    await m.remember(gl, "glowlab", "skinType", "oily");
    expect((await m.get(gl, "urbanthread"))?.preferences.skinType).toBeNull();
    expect(await m.get(other, "urbanthread")).toBeNull();
    expect(() => resolveMemoryStore(ut, "glowlab")).toThrow(MemoryError);
  });

  it("clears everything for one shopper/store only", async () => {
    const ut = shopper("jane@example.com", "urbanthread");
    const gl = shopper("jane@example.com", "glowlab");
    await m.remember(ut, "urbanthread", "clothingSize", "M");
    await m.remember(gl, "glowlab", "skinType", "dry");
    expect(await m.forgetAll(ut, "urbanthread")).toBe(true);
    expect(await m.get(ut, "urbanthread")).toBeNull();
    expect(await m.get(gl, "glowlab")).not.toBeNull();
  });

  it("loads records saved before priceRange/previousOrders existed", async () => {
    const me = shopper("jane@example.com", "glowlab");
    await m.remember(me, "glowlab", "skinType", "dry");
    const [name] = await jsonFiles();
    const p = path.join(dir, name!);
    const raw = JSON.parse(await fs.readFile(p, "utf8"));
    delete raw.shoppingPreferences.priceRange;
    delete raw.previousOrders;
    await fs.writeFile(p, JSON.stringify(raw));
    const rec = await m.get(me, "glowlab");
    expect(rec?.shoppingPreferences.priceRange).toBeNull();
    expect(rec?.previousOrders).toEqual([]);
  });
});

const variant = (size: string, available: boolean | undefined) => ({
  id: `v-${size}`,
  title: size,
  available,
  options: [{ name: "Size", label: size }],
});

describe("per-customer JSON directory store", () => {
  it("writes one file per email+store under the directory and survives a new instance", async () => {
    const mgr = new MemoryManager(new JsonDirMemoryStore(dir));
    const jane = shopper("jane@example.com", "glowlab");
    await mgr.remember(jane, "glowlab", "skinType", "dry");
    await mgr.remember(shopper("jane@example.com", "urbanthread"), "urbanthread", "clothingSize", "M");
    await mgr.remember(shopper("bob@example.com", "glowlab"), "glowlab", "skinType", "oily");
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
    expect(files).toHaveLength(3);
    expect(files.join("")).not.toContain("jane");
    const again = new MemoryManager(new JsonDirMemoryStore(dir));
    expect((await again.get(jane, "glowlab"))?.preferences.skinType).toBe("dry");
    expect(await again.forgetAll(jane, "glowlab")).toBe(true);
    expect(await again.get(jane, "glowlab")).toBeNull();
    expect((await fs.readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(2);
  });
});

const money = (amount: number) => ({ amount, currency: "INR", formatted: `₹${amount / 100}` });
const product = (id: string, over: Partial<ProductSummary> = {}): ProductSummary => ({
  id,
  title: id,
  variants: [],
  priceRange: { min: money(50000), max: money(50000) },
  ...over,
});

describe("personalized ranking", () => {
  it("GlowLab: dry-skin products first, others follow in order; no claim without product data", async () => {
    const me = shopper("jane@example.com", "glowlab");
    await m.remember(me, "glowlab", "skinType", "dry");
    const rec = await m.get(me, "glowlab");
    const out = rankProducts(rec, [
      product("Oil Control Gel"),
      product("Rich Cream", { description: "Deeply hydrating cream for dry skin" }),
      product("Toner"),
    ]);
    expect(out.products.map((p) => p.id)).toEqual(["Rich Cream", "Oil Control Gel", "Toner"]);
    expect(out.products[0]!.matchReasons).toContain("mentions dry skin");
    expect(out.products[1]!.matchReasons).toEqual([]);
  });

  it("UrbanThread: preferred size in stock first; budget breaks ties", async () => {
    const me = shopper("jane@example.com", "urbanthread");
    await m.remember(me, "urbanthread", "clothingSize", "M");
    await m.setBudget(me, "urbanthread", undefined, 1000);
    const rec = await m.get(me, "urbanthread");
    const out = rankProducts(rec, [
      product("NoM", { variants: [variant("M", false), variant("L", true)] }),
      product("HasM", { variants: [variant("M", true)] }),
      product("HasMPricey", { variants: [variant("M", true)], priceRange: { min: money(500000), max: money(500000) } }),
    ]);
    expect(out.products.map((p) => p.id)).toEqual(["HasM", "NoM", "HasMPricey"]);
  });

  it("returns original order when there is no memory", () => {
    const out = rankProducts(null, [product("a"), product("b")]);
    expect(out.products.map((p) => p.id)).toEqual(["a", "b"]);
    expect(out.personalized).toBe(false);
  });
});

describe("size fallback", () => {
  it("returns the preferred size when in stock", () => {
    const r = resolveSize("M", [variant("S", true), variant("M", true)]);
    expect(r.status).toBe("preferred_available");
  });

  it("8. M unavailable: recommends S and L (nearest), needs confirmation", () => {
    const r = resolveSize("M", [variant("S", true), variant("M", false), variant("L", true), variant("XL", true)]);
    expect(r.status).toBe("alternative_available");
    if (r.status === "alternative_available") {
      expect(r.alternatives.map((a) => a.size).sort()).toEqual(["L", "S"]);
      expect(r.requiresConfirmation).toBe(true);
    }
  });

  it("picks the single nearest size and never an out-of-stock or unknown-stock one", () => {
    const r = resolveSize("M", [variant("S", undefined), variant("M", false), variant("XL", true)]);
    expect(r.status === "alternative_available" && r.alternatives.map((a) => a.size)).toEqual(["XL"]);
  });

  it("9. all variants unavailable", () => {
    expect(resolveSize("M", [variant("S", false), variant("M", false), variant("L", false)]).status).toBe("unavailable");
  });

  it("handles products without size options", () => {
    expect(resolveSize("M", [{ id: "x", title: "One", available: true, options: [] }]).status).toBe("no_size_data");
  });
});
