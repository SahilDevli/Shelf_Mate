import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { identityFromAuth } from "./identityFromAuth.ts";
import { parseVisitorId } from "./identity.ts";
import { MemoryError, MemoryManager, resolveMemoryStore } from "./memoryManager.ts";
import { JsonFileMemoryStore } from "./memoryStore.ts";
import { formatRecall } from "./memoryRetriever.ts";
import type { CustomerIdentity } from "./memoryTypes.ts";

let file: string;
let m: MemoryManager;
const anon = (s: string): CustomerIdentity => ({ kind: "anonymous", subject: s, store: null });
const A = anon("11111111-1111-4111-8111-111111111111");
const B = anon("22222222-2222-4222-8222-222222222222");

beforeEach(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mem-"));
  file = path.join(dir, "customers.json");
  m = new MemoryManager(new JsonFileMemoryStore(file));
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
    const again = new MemoryManager(new JsonFileMemoryStore(file));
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

  it("recovers from corrupt and missing files", async () => {
    await fs.writeFile(file, "{not json");
    expect(await m.get(A, "glowlab")).toBeNull();
    await m.remember(A, "glowlab", "skinType", "oily");
    expect(JSON.parse(await fs.readFile(file, "utf8")).customers).toHaveLength(1);
  });
});

describe("identity", () => {
  it("maps only trusted authenticators", () => {
    expect(identityFromAuth({ authenticator: "none", principalId: "anonymous" })).toBeNull();
    expect(
      identityFromAuth({ authenticator: "shopify-customer-account", principalId: "g", attributes: { store: "glowlab" } }),
    ).toEqual({ kind: "shopify", subject: "g", store: "glowlab" });
    expect(parseVisitorId("nope")).toBeNull();
    expect(parseVisitorId(A.subject)).toBe(A.subject);
  });
});
