import { z } from "zod";
import { STORE_KEYS } from "../shopify/store-config.ts";

export const storeKeySchema = z.enum(STORE_KEYS);
export const SKIN_TYPES = ["dry", "oily", "combination", "normal", "sensitive"] as const;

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
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const customersFileSchema = z.object({ customers: z.array(z.unknown()) });

export type CustomerRecord = z.infer<typeof customerRecordSchema>;
export type StoreKey = z.infer<typeof storeKeySchema>;

export interface CustomerIdentity {
  readonly kind: "shopify" | "anonymous";
  readonly subject: string;
  /** Set for shopify identities (the verified store); null for anonymous. */
  readonly store: StoreKey | null;
}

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
    shoppingPreferences: { clothingSize: null, preferredColors: [], preferredBrands: [] },
    createdAt: now,
    updatedAt: now,
  };
}
