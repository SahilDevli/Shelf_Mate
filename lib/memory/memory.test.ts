import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { summarizeProduct } from "../shopify/operations.ts";
import type { ProductSummary } from "../shopify/types.ts";
import { parseCartAddHeader } from "./channelAuth.ts";
import { budgetWindow, formatRecall, rankProducts } from "./personalize.ts";
import { decideCustomerCheck } from "./shopifyCustomers.ts";
import { shopperFromAuth } from "./shopperIdentity.ts";
import { issueShopperToken, verifyShopperToken } from "./shopperToken.ts";
import type { ShopperProfile } from "./types.ts";

const prevSecret = process.env.SHELFMATE_MEMORY_SECRET;
beforeAll(() => {
  process.env.SHELFMATE_MEMORY_SECRET = "test-secret-at-least-16-chars";
});
afterAll(() => {
  if (prevSecret === undefined) delete process.env.SHELFMATE_MEMORY_SECRET;
  else process.env.SHELFMATE_MEMORY_SECRET = prevSecret;
});

const money = (rupees: number) => ({ amount: rupees * 100, currency: "INR", formatted: `₹${rupees}` });
const product = (id: string, rupees: number, extra: Partial<ProductSummary> = {}): ProductSummary => ({
  id: `gid://shopify/Product/${id}`,
  title: `Product ${id}`,
  priceRange: { min: money(rupees), max: money(rupees) },
  variants: [],
  ...extra,
});
const profile = (p: Partial<ShopperProfile>): ShopperProfile => ({
  store: "glowlab",
  email: "a@b.co",
  skinType: null,
  size: null,
  budget: null,
  recentItems: [],
  shopifyCustomer: null,
  updatedAt: new Date(0).toISOString(),
  ...p,
});

describe("shopper token", () => {
  it("round-trips an email and rejects tampering and expiry", () => {
    const t = issueShopperToken("Sam@Example.com");
    expect(verifyShopperToken(t)).toBe("sam@example.com");
    const [email, exp, mac] = t.split(".");
    const forged = `${Buffer.from("other@example.com").toString("base64url")}.${exp}.${mac}`;
    expect(verifyShopperToken(forged)).toBeNull();
    expect(verifyShopperToken(`${email}.${exp}.x${mac!.slice(1)}`)).toBeNull();
    expect(verifyShopperToken(t, Date.now() + 1000 * 60 * 60 * 24 * 365)).toBeNull();
    expect(verifyShopperToken("garbage")).toBeNull();
  });
});

describe("identity from auth", () => {
  it("uses the verified token email, never other attributes", () => {
    const visitor = { authenticator: "shelfmate-visitor", principalId: "v", attributes: { shopperEmail: "x@y.io" } };
    expect(shopperFromAuth(visitor)).toEqual({ email: "x@y.io", via: "email" });
    expect(shopperFromAuth({ ...visitor, attributes: { shopperEmail: null } })).toBeNull();
    expect(shopperFromAuth({ authenticator: "shelfmate-admin", principalId: "a", attributes: { shopperEmail: "x@y.io" } })).toBeNull();
  });
});

describe("Shopify customer check", () => {
  it("accepts found or unchecked, rejects only a confirmed miss everywhere", () => {
    expect(decideCustomerCheck({ glowlab: "found", urbanthread: "not_found" })).toEqual({ accepted: true, verified: true });
    expect(decideCustomerCheck({ glowlab: "not_found", urbanthread: "not_found" })).toEqual({ accepted: false, verified: true });
    expect(decideCustomerCheck({ glowlab: "not_found", urbanthread: "unchecked" })).toEqual({ accepted: true, verified: false });
  });
});

describe("cart-add header", () => {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const ok = {
    id: "3f1c3c1e-8a4b-4c2d-9e6f-0a1b2c3d4e5f",
    store: "glowlab",
    variantId: "gid://shopify/ProductVariant/1",
    quantity: 1,
  };
  it("parses a valid signal and ignores anything else", () => {
    expect(parseCartAddHeader(enc(ok))).toEqual(ok);
    expect(parseCartAddHeader(enc({ ...ok, store: "evil" }))).toBeNull();
    expect(parseCartAddHeader(enc({ ...ok, variantId: "gid://shopify/Product/1" }))).toBeNull();
    expect(parseCartAddHeader("not-base64-json")).toBeNull();
    expect(parseCartAddHeader(null)).toBeNull();
  });
});

describe("personalisation", () => {
  it("puts skin-type and budget matches first and already-carted items last", () => {
    const products = [
      product("1", 500, { tags: ["oily"] }),
      product("2", 800, { tags: ["dry", "normal"] }),
      product("3", 700, { description: "For dry skin." }),
    ];
    const p = profile({
      skinType: "dry",
      budget: { minINR: null, maxINR: 800, source: "stated" },
      recentItems: [
        { productId: "gid://shopify/Product/3", variantId: "v", title: "P3", variantTitle: null, unitPriceINR: 700, quantity: 1, at: "" },
      ],
    });
    const ranked = rankProducts(p, products);
    expect(ranked.personalized).toBe(true);
    expect(ranked.products.map((x) => x.id.split("/").pop())).toEqual(["2", "1", "3"]);
    expect(ranked.products[0]!.matchReasons).toEqual(["suits dry skin", "within your budget"]);
    expect(ranked.products[1]!.matchReasons).toEqual(["within your budget"]);
    expect(ranked.products[2]!.alreadyAdded).toBe(true);
  });

  it("treats a cart-derived budget as a soft range", () => {
    expect(budgetWindow({ minINR: 400, maxINR: 1000, source: "cart" })).toEqual({ min: 300, max: 1250 });
    expect(budgetWindow({ minINR: null, maxINR: 1000, source: "stated" })).toEqual({ min: null, max: 1000 });
  });

  it("recall text names the shopper and their saved traits", () => {
    const text = formatRecall("a@b.co", [
      profile({ skinType: "dry", budget: { minINR: 500, maxINR: 900, source: "cart" } }),
    ]);
    expect(text).toContain("a@b.co");
    expect(text).toContain('"skinType":"dry"');
    expect(text).toContain("from items they added to cart");
  });
});

describe("product images", () => {
  it("keeps Shopify CDN images and list price, drops other hosts", () => {
    const s = summarizeProduct({
      id: "gid://shopify/Product/1",
      title: "Gel Sunscreen",
      media: [{ type: "image", url: "https://evil.example/x.png" }],
      variants: [
        {
          id: "gid://shopify/ProductVariant/1",
          price: { amount: 89900, currency: "INR" },
          list_price: { amount: 112400, currency: "INR" },
          media: [{ type: "image", url: "https://cdn.shopify.com/s/files/x.png?v=1" }],
        },
      ],
    });
    expect(s.variants[0]!.image).toBe("https://cdn.shopify.com/s/files/x.png?v=1");
    expect(s.image).toBe("https://cdn.shopify.com/s/files/x.png?v=1");
    expect(s.variants[0]!.listPrice?.amount).toBe(112400);
  });
});
