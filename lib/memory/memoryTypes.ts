import { z } from "zod";
import { STORE_KEYS } from "../shopify/store-config.ts";

export const storeKeySchema = z.enum(STORE_KEYS);
export const SKIN_TYPES = ["dry", "oily", "combination", "normal", "sensitive"] as const;

export const priceRangeSchema = z
  .object({
    min: z.number().min(0).max(10_000_000).optional(),
    max: z.number().min(0).max(10_000_000).optional(),
    currency: z.literal("INR"),
  })
  .refine((r) => r.min !== undefined || r.max !== undefined, "min or max required")
  .refine((r) => r.min === undefined || r.max === undefined || r.min <= r.max, "min must not exceed max");
export type PriceRange = z.infer<typeof priceRangeSchema>;

export const orderItemSchema = z.object({
  variantId: z.string().max(200).optional(),
  title: z.string().max(200),
  quantity: z.number().int().min(1).max(1000),
  /** Unit price in INR rupees. */
  unitPriceINR: z.number().min(0).optional(),
});
export const previousOrderSchema = z.object({
  at: z.string(),
  items: z.array(orderItemSchema).min(1).max(50),
});
export type PreviousOrder = z.infer<typeof previousOrderSchema>;
export const MAX_PREVIOUS_ORDERS = 50;

const list = z.array(z.string().min(1).max(60)).max(50);

export const customerRecordSchema = z.object({
  id: z.string().uuid(),
  store: storeKeySchema,
  identity: z.object({
    kind: z.enum(["shopify", "anonymous"]),
    /** Shopify customer GID or anonymous visitor UUID. Never a token. */
    subject: z.string().min(1).max(200),
  }),
  preferences: z.object({
    skinType: z.enum(SKIN_TYPES).nullable(),
    skinConcerns: list,
    preferredIngredients: list,
    avoidedIngredients: list,
  }),
  shoppingPreferences: z.object({
    clothingSize: z.string().min(1).max(20).nullable(),
    preferredColors: list,
    preferredBrands: list,
    priceRange: priceRangeSchema.nullable().default(null),
  }),
  previousOrders: z.array(previousOrderSchema).max(MAX_PREVIOUS_ORDERS).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CustomerRecord = z.infer<typeof customerRecordSchema>;
export type StoreKey = z.infer<typeof storeKeySchema>;

export interface CustomerIdentity {
  readonly kind: "shopify" | "anonymous";
  readonly subject: string;
  /** Set for shopify identities (the verified store); null for anonymous. */
  readonly store: StoreKey | null;
  /** Verified, normalized email (set only by token verification, never by clients). */
  readonly email?: string;
}

export const CLOTHING_SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;

export const LIST_FIELDS = [
  "skinConcerns",
  "preferredIngredients",
  "avoidedIngredients",
  "preferredColors",
  "preferredBrands",
] as const;
export const SCALAR_FIELDS = ["skinType", "clothingSize"] as const;
export type ListField = (typeof LIST_FIELDS)[number];
export type ScalarField = (typeof SCALAR_FIELDS)[number];
export type PreferenceField = ListField | ScalarField;

export function emptyRecord(
  id: string,
  store: StoreKey,
  identity: Pick<CustomerIdentity, "kind" | "subject">,
  now: string,
): CustomerRecord {
  return {
    id,
    store,
    identity: { kind: identity.kind, subject: identity.subject },
    preferences: {
      skinType: null,
      skinConcerns: [],
      preferredIngredients: [],
      avoidedIngredients: [],
    },
    shoppingPreferences: { clothingSize: null, preferredColors: [], preferredBrands: [], priceRange: null },
    previousOrders: [],
    createdAt: now,
    updatedAt: now,
  };
}
