import { defineTool } from "eve/tools";
import { z } from "zod";
import { summarizeProfile } from "../../lib/memory/personalize.ts";
import { correctProfile } from "../../lib/memory/profileStore.ts";
import { currentShopper } from "../../lib/memory/shopperIdentity.ts";
import { clothingSizeSchema, skinTypeSchema, storeKeySchema } from "../../lib/memory/types.ts";

export default defineTool({
  description:
    "Save or correct the identified shopper's profile immediately, ONLY when they explicitly ask " +
    "(e.g. 'update my skin type to oily', 'change my size to L', 'forget my budget'). " +
    "For needs merely mentioned while shopping use noteShopperNeeds instead. Pass null to clear a field.",
  inputSchema: z
    .object({
      store: storeKeySchema,
      skinType: skinTypeSchema.nullable().optional(),
      size: clothingSizeSchema.nullable().optional(),
      budgetMinINR: z.number().min(0).max(10_000_000).optional(),
      budgetMaxINR: z.number().min(0).max(10_000_000).optional(),
      clearBudget: z.boolean().optional(),
    })
    .refine((v) => v.store === "glowlab" || v.skinType === undefined, "skinType applies to glowlab only")
    .refine((v) => v.store === "urbanthread" || v.size === undefined, "size applies to urbanthread only"),
  label: { start: () => "Updating your profile" },
  async execute({ store, ...fix }, ctx) {
    const shopper = currentShopper(ctx.session.auth.current);
    if (!shopper) return { ok: false as const, error: "The shopper is not identified; ask for their registered email first." };
    try {
      const profile = await correctProfile(store, shopper.email, fix);
      return { ok: true as const, saved: profile ? summarizeProfile(profile) : { store } };
    } catch {
      return { ok: false as const, error: "The profile could not be saved right now." };
    }
  },
});
