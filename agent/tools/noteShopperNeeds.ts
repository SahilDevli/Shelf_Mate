import { defineTool } from "eve/tools";
import { z } from "zod";
import { updateShopperSession } from "../../lib/memory/shopperSession.ts";
import { clothingSizeSchema, skinTypeSchema, storeKeySchema } from "../../lib/memory/types.ts";

export default defineTool({
  description:
    "Note a need the shopper EXPLICITLY stated in this chat (e.g. 'I have dry skin', 'I wear M', 'under ₹1,000'). " +
    "It is NOT saved yet: it is saved to their profile only when they add a product from that store to their cart. " +
    "skinType is for glowlab only; size is for urbanthread only. Budget in rupees. Never guess or infer.",
  inputSchema: z
    .object({
      store: storeKeySchema,
      skinType: skinTypeSchema.optional(),
      size: clothingSizeSchema.optional(),
      budgetMinINR: z.number().min(0).max(10_000_000).optional(),
      budgetMaxINR: z.number().min(0).max(10_000_000).optional(),
    })
    .refine((v) => v.store === "glowlab" || v.skinType === undefined, "skinType applies to glowlab only")
    .refine((v) => v.store === "urbanthread" || v.size === undefined, "size applies to urbanthread only")
    .refine(
      (v) => v.budgetMinINR === undefined || v.budgetMaxINR === undefined || v.budgetMinINR <= v.budgetMaxINR,
      "budgetMinINR must not exceed budgetMaxINR",
    ),
  label: { start: () => "Noting your preferences" },
  async execute({ store, ...needs }) {
    let pending = {};
    updateShopperSession((s) => {
      pending = { ...s.pending[store], ...needs };
      return { ...s, pending: { ...s.pending, [store]: pending } };
    });
    return { ok: true as const, store, pending, savedWhen: "the shopper adds a product from this store to the cart" };
  },
});
