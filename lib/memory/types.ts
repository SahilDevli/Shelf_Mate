import { z } from "zod";
import { STORE_KEYS, type StoreKey } from "../shopify/store-config.ts";

export type { StoreKey };
export const storeKeySchema = z.enum(STORE_KEYS);

export const SKIN_TYPES = ["dry", "oily", "combination", "normal", "sensitive"] as const;
export type SkinType = (typeof SKIN_TYPES)[number];
export const skinTypeSchema = z.enum(SKIN_TYPES);

export const CLOTHING_SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type ClothingSize = (typeof CLOTHING_SIZES)[number];
export const clothingSizeSchema = z.enum(CLOTHING_SIZES);

/** Rupee budget. `source` says whether the shopper stated it or it came from what they carted. */
export interface Budget {
  minINR: number | null;
  maxINR: number | null;
  source: "stated" | "cart";
}

/** One item the shopper added to their cart (newest first in profiles). */
export interface CartedItem {
  productId: string | null;
  variantId: string;
  title: string;
  variantTitle: string | null;
  unitPriceINR: number | null;
  quantity: number;
  at: string;
}

/** Saved, per-store profile of a signed-in (email-identified) shopper. */
export interface ShopperProfile {
  store: StoreKey;
  email: string;
  /** GlowLab only. */
  skinType: SkinType | null;
  /** UrbanThread only. */
  size: ClothingSize | null;
  budget: Budget | null;
  recentItems: CartedItem[];
  shopifyCustomer: boolean | null;
  updatedAt: string;
}

/**
 * Needs the shopper stated in this chat that are NOT saved yet. They are
 * promoted into the profile only when the shopper adds a product from that
 * store to their cart.
 */
export const pendingNeedsSchema = z.object({
  skinType: skinTypeSchema.optional(),
  size: clothingSizeSchema.optional(),
  budgetMinINR: z.number().min(0).max(10_000_000).optional(),
  budgetMaxINR: z.number().min(0).max(10_000_000).optional(),
});
export type PendingNeeds = z.infer<typeof pendingNeedsSchema>;

/** Sent by the chat's "Add to cart" button (header, base64url JSON). */
export const cartAddSignalSchema = z.object({
  id: z.string().uuid(),
  store: storeKeySchema,
  variantId: z.string().regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/),
  quantity: z.number().int().min(1).max(100),
});
export type CartAddSignal = z.infer<typeof cartAddSignalSchema>;
