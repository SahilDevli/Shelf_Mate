import { defineTool } from "eve/tools";
import { z } from "zod";
import { isMemoryConfigured } from "../../lib/memory/db.ts";
import { normalizeEmail } from "../../lib/memory/email.ts";
import { summarizeProfile } from "../../lib/memory/personalize.ts";
import { getProfiles, registerShopper } from "../../lib/memory/profileStore.ts";
import { checkShopifyCustomer, decideCustomerCheck } from "../../lib/memory/shopifyCustomers.ts";
import { issueShopperToken } from "../../lib/memory/shopperToken.ts";
import { updateShopperSession } from "../../lib/memory/shopperSession.ts";

type Result =
  | { ok: false; reason: "invalid_email" | "not_registered" | "memory_unavailable"; message: string }
  | {
      ok: true;
      email: string;
      verifiedWithShopify: boolean;
      /** Signed token for the browser; hidden from the model. */
      token: string;
      saved: ReturnType<typeof summarizeProfile>[];
    };

export default defineTool({
  description:
    "Identify the shopper by the email they registered with the store, so their preferences (GlowLab skin type, " +
    "UrbanThread size, budget) and cart adds are remembered across visits. Only call with an email the shopper " +
    "typed in this conversation. The email is checked against the stores' Shopify customers when possible.",
  inputSchema: z.object({ email: z.string().min(3).max(254) }),
  label: { start: () => "Checking your email" },
  async execute({ email: raw }): Promise<Result> {
    const email = normalizeEmail(raw);
    if (!email) return { ok: false, reason: "invalid_email", message: "That does not look like a valid email." };
    if (!isMemoryConfigured())
      return { ok: false, reason: "memory_unavailable", message: "Remembering shoppers is not set up on this server." };

    const checks = await checkShopifyCustomer(email);
    const decision = decideCustomerCheck(checks);
    if (!decision.accepted)
      return {
        ok: false,
        reason: "not_registered",
        message: "No GlowLab or UrbanThread customer account uses this email.",
      };

    try {
      await registerShopper(email, {
        glowlab: checks.glowlab === "unchecked" ? null : checks.glowlab === "found",
        urbanthread: checks.urbanthread === "unchecked" ? null : checks.urbanthread === "found",
      });
      const profiles = await getProfiles(email);
      updateShopperSession((s) => ({ ...s, email }));
      return {
        ok: true,
        email,
        verifiedWithShopify: decision.verified,
        token: issueShopperToken(email),
        saved: profiles.map(summarizeProfile).filter((s) => Object.keys(s).length > 1),
      };
    } catch (e) {
      console.error("[memory] rememberMe failed:", e instanceof Error ? e.message : e);
      return { ok: false, reason: "memory_unavailable", message: "The shopper database could not be reached." };
    }
  },
  toModelOutput(output) {
    if (!output.ok) return { type: "json", value: output };
    return { type: "json", value: { ...output, token: undefined } };
  },
});
