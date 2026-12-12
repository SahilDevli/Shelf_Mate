import { defineMemory, defineMemoryProvider } from "eve/memory";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { identityFromAuth } from "../../lib/memory/identityFromAuth.ts";
import { MemoryError, memoryManager, resolveMemoryStore } from "../../lib/memory/memoryManager.ts";
import { formatRecall, STORES_FOR_RECALL, summarizeProfile } from "../../lib/memory/memoryRetriever.ts";
import { LIST_FIELDS, SCALAR_FIELDS, storeKeySchema } from "../../lib/memory/memoryTypes.ts";

const field = z.enum([...SCALAR_FIELDS, ...LIST_FIELDS]);
const storeInput = storeKeySchema
  .optional()
  .describe("Store the preference belongs to. Required only for anonymous shoppers; ignored-and-enforced for signed-in shoppers.");

const provider = defineMemoryProvider({
  recall: {
    async "turn.started"(ctx) {
      const identity = identityFromAuth(ctx.session.auth.current);
      if (!identity) return null;
      const records = [];
      for (const s of STORES_FOR_RECALL(identity.store)) {
        const r = await memoryManager.get(identity, s).catch(() => null); // never fail the turn
        if (r) records.push(r);
      }
      const content = formatRecall(records);
      return content ? { messages: [{ id: "shopper-preferences", content }] } : null;
    },
  },
  async tools(ctx) {
    const identity = identityFromAuth(ctx.session.auth.current);
    const guard = async <T>(fn: (id: NonNullable<typeof identity>) => Promise<T>) => {
      if (!identity) return { ok: false as const, error: "Memory is unavailable for this session." };
      try {
        return { ok: true as const, ...(await fn(identity)) };
      } catch (e) {
        if (e instanceof MemoryError) return { ok: false as const, error: e.message };
        throw e;
      }
    };
    return {
      remember: defineTool({
        description:
          "Save or correct ONE preference the shopper EXPLICITLY stated (e.g. 'I have dry skin', 'I wear size M'). " +
          "Never call for guesses, hedged statements, or anything inferred from purchases or browsing. " +
          "Setting skinType/clothingSize again replaces the old value (correction). Never store passwords, tokens or payment data.",
        inputSchema: z.object({ store: storeInput, field, value: z.string().min(1).max(60) }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            const r = await memoryManager.remember(id, store, i.field, i.value);
            return { store, saved: summarizeProfile(r) };
          }),
      }),
      forget: defineTool({
        description:
          "Delete a remembered preference when the shopper asks. Give field (and value for a single list item; " +
          "omit value to clear the whole list or scalar).",
        inputSchema: z.object({ store: storeInput, field, value: z.string().max(60).optional() }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            const { changed, record } = await memoryManager.forget(id, store, i.field, i.value);
            return { store, removed: changed, remaining: record ? summarizeProfile(record) : {} };
          }),
      }),
      setBudget: defineTool({
        description:
          "Save the shopper's EXPLICITLY stated usual spending range in INR rupees (e.g. 'I usually buy under ₹1,000' => max 1000). " +
          "Do not infer from a single purchase. Replaces any earlier budget.",
        inputSchema: z.object({
          store: storeInput,
          min: z.number().min(0).optional().describe("Rupees, not paise"),
          max: z.number().min(0).optional().describe("Rupees, not paise"),
        }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            const r = await memoryManager.setBudget(id, store, i.min, i.max);
            return { store, saved: summarizeProfile(r) };
          }),
      }),
      clearBudget: defineTool({
        description: "Forget the remembered spending range when the shopper asks.",
        inputSchema: z.object({ store: storeInput }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            const { changed, record } = await memoryManager.clearBudget(id, store);
            return { store, removed: changed, remaining: record ? summarizeProfile(record) : {} };
          }),
      }),
      clearAll: defineTool({
        description: "Delete EVERYTHING remembered about this shopper for a store. Only when the shopper asks to clear/reset their data.",
        inputSchema: z.object({ store: storeInput }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            return { store, cleared: await memoryManager.forgetAll(id, store) };
          }),
      }),
      show: defineTool({
        description: "Show everything remembered about this shopper for a store, when they ask.",
        inputSchema: z.object({ store: storeInput }),
        execute: (i) =>
          guard(async (id) => {
            const store = resolveMemoryStore(id, i.store);
            const r = await memoryManager.get(id, store);
            return { store, remembered: r ? summarizeProfile(r) : {} };
          }),
      }),
    };
  },
});

export default defineMemory({
  description: "Per-shopper, per-store preferences the shopper explicitly stated.",
  provider,
  // Trusted identity only. No identity => slot off.
  scope: (ctx) => {
    const id = identityFromAuth(ctx.session.auth.current);
    return id ? `${id.kind}:${id.subject}` : null;
  },
});
