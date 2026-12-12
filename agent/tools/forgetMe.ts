import { defineTool } from "eve/tools";
import { z } from "zod";
import { forgetShopper } from "../../lib/memory/profileStore.ts";
import { currentShopper } from "../../lib/memory/shopperIdentity.ts";
import { updateShopperSession } from "../../lib/memory/shopperSession.ts";
import { storeKeySchema } from "../../lib/memory/types.ts";

export default defineTool({
  description:
    "Delete everything remembered about the shopper (email, preferences, cart history) when they ask. " +
    "Omit store to delete both stores' data and stop recognising them on this device.",
  inputSchema: z.object({ store: storeKeySchema.optional() }),
  label: { start: () => "Forgetting your saved data" },
  async execute({ store }, ctx) {
    const shopper = currentShopper(ctx.session.auth.current);
    if (!shopper) return { ok: false as const, error: "Nothing is saved for this shopper." };
    try {
      const stores = await forgetShopper(shopper.email, store);
      if (!store) updateShopperSession(() => ({ email: null, pending: {} }));
      return { ok: true as const, forgotten: stores, signedOut: !store };
    } catch {
      return { ok: false as const, error: "The saved data could not be deleted right now." };
    }
  },
});
