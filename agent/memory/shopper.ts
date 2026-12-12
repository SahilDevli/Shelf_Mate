import { defineMemory, defineMemoryProvider } from "eve/memory";
import { isMemoryConfigured } from "../../lib/memory/db.ts";
import { formatRecall } from "../../lib/memory/personalize.ts";
import { getProfiles } from "../../lib/memory/profileStore.ts";
import { currentShopper } from "../../lib/memory/shopperIdentity.ts";

const NOT_IDENTIFIED =
  "Shopper is not identified, so nothing about them is saved. When they show buying intent (for example " +
  "before or right after adding something to the cart), ask ONCE for the email they registered with the " +
  "store so you can remember their preferences, then call rememberMe. Do not insist if they decline.";

/** Recalls the shopper's saved Neon profile (by email) at the start of every turn. */
const provider = defineMemoryProvider({
  recall: {
    async "turn.started"(ctx) {
      const shopper = currentShopper(ctx.session.auth.current);
      // Same id every turn, so the latest state replaces the earlier one.
      if (!shopper) return { messages: [{ id: "shopper-profile", content: NOT_IDENTIFIED }] };
      if (!isMemoryConfigured()) return null;
      try {
        const profiles = await getProfiles(shopper.email);
        return { messages: [{ id: "shopper-profile", content: formatRecall(shopper.email, profiles) }] };
      } catch (e) {
        console.error("[memory] Recall failed:", e instanceof Error ? e.message : e);
        return null; // never fail the turn because of the database
      }
    },
  },
});

export default defineMemory({
  description: "Saved shopper profile (email, skin type or size, budget, recent cart adds) per store.",
  provider,
  scope: (ctx) => `session:${ctx.session.id}`,
});
