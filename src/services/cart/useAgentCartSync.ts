import { useEffect, useRef } from 'react';
import type { EveMessage } from 'eve/react';
import {
  applyAgentCartChange,
  hydrateCarts,
  loadProcessedCalls,
  openCart,
  saveProcessedCalls,
  type AgentCartChange,
} from './cartStore';
import { STORE_KEYS, type StoreKey } from './storefrontConfig';

const VARIANT_GID = /^gid:\/\/shopify\/ProductVariant\/\d+$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseItems(v: unknown) {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) =>
    isRecord(x) &&
    typeof x.variantId === 'string' &&
    VARIANT_GID.test(x.variantId) &&
    Number.isInteger(x.quantity) &&
    (x.quantity as number) > 0
      ? [{ variantId: x.variantId, quantity: x.quantity as number }]
      : [],
  );
}

/** Maps an approved + completed Eve cart tool call to a Storefront change. */
function toChange(name: string, input: unknown): AgentCartChange | null {
  if (!isRecord(input)) return null;
  const store = input.store as StoreKey;
  if (!STORE_KEYS.includes(store)) return null;

  if (name === 'createCart') {
    const items = parseItems(input.lineItems);
    return items.length ? { store, mode: 'add', items, removeVariantIds: [] } : null;
  }
  if (name === 'updateCart') {
    const items = parseItems(input.setItems);
    const removeVariantIds = Array.isArray(input.removeVariantIds)
      ? input.removeVariantIds.filter(
          (id): id is string => typeof id === 'string' && VARIANT_GID.test(id),
        )
      : [];
    return items.length || removeVariantIds.length
      ? { store, mode: 'set', items, removeVariantIds }
      : null;
  }
  return null;
}

/**
 * Mirrors approved createCart/updateCart tool calls into the Shopify
 * Storefront cart. Declined or failed calls never reach Shopify.
 */
export function useAgentCartSync(messages: readonly EveMessage[]) {
  const processed = useRef<Set<string> | null>(null);

  useEffect(() => {
    void hydrateCarts();
  }, []);

  useEffect(() => {
    processed.current ??= loadProcessedCalls();
    const seen = processed.current;
    let changed = false;

    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      for (const part of m.parts) {
        if (part.type !== 'tool') continue;
        if (part.name !== 'createCart' && part.name !== 'updateCart' && part.name !== 'placeOrder') continue;
        if (part.state !== 'completed' || seen.has(part.callId)) continue;
        if (part.interaction && part.interaction.outcome !== 'accepted') continue;

        seen.add(part.callId);
        changed = true;
        if (part.name === 'placeOrder') {
          // Tool completion means the shopper approved the handoff. Open the
          // cart drawer; Shopify checkout is still a separate shopper action.
          openCart();
          continue;
        }
        const change = toChange(part.name, part.input);
        if (change) void applyAgentCartChange(change);
      }
    }
    if (changed) saveProcessedCalls(seen);
  }, [messages]);
}
