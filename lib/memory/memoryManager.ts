import { randomUUID } from "node:crypto";
import { addUnique, normalizeBudget, normalizeValue } from "./memoryExtractor.ts";
import { getDefaultMemoryStore, type MemoryStore } from "./memoryStore.ts";
import {
  emptyRecord,
  LIST_FIELDS,
  MAX_PREVIOUS_ORDERS,
  type CustomerIdentity,
  type CustomerRecord,
  type ListField,
  type PreferenceField,
  type PreviousOrder,
  type StoreKey,
} from "./memoryTypes.ts";

type OrderItem = PreviousOrder["items"][number];

export class MemoryError extends Error {}

const GROUP: Record<PreferenceField, "preferences" | "shoppingPreferences"> = {
  skinType: "preferences",
  skinConcerns: "preferences",
  preferredIngredients: "preferences",
  avoidedIngredients: "preferences",
  clothingSize: "shoppingPreferences",
  preferredColors: "shoppingPreferences",
  preferredBrands: "shoppingPreferences",
};
const OPPOSITE: Partial<Record<ListField, ListField>> = {
  preferredIngredients: "avoidedIngredients",
  avoidedIngredients: "preferredIngredients",
};

/** The verified identity fixes the store; the requested store may only fill it in for anonymous visitors. */
export function resolveMemoryStore(identity: CustomerIdentity, requested?: string): StoreKey {
  if (identity.store) {
    if (requested && requested !== identity.store)
      throw new MemoryError("You are signed in to a different store; its memory cannot be accessed here.");
    return identity.store;
  }
  if (requested === "urbanthread" || requested === "glowlab") return requested;
  throw new MemoryError("A valid store (urbanthread or glowlab) is required.");
}

function bucket(r: CustomerRecord, f: PreferenceField): Record<string, unknown> {
  return r[GROUP[f]] as Record<string, unknown>;
}

export class MemoryManager {
  constructor(private readonly store: MemoryStore = getDefaultMemoryStore()) {}

  /** Returns the profile or null; does not create one. */
  get(identity: CustomerIdentity, store: StoreKey) {
    return this.store.get(store, identity.kind, identity.subject);
  }

  /** Sets a scalar (replacing = correction) or adds to a list (deduped). */
  async remember(identity: CustomerIdentity, store: StoreKey, field: PreferenceField, rawValue: string) {
    const n = normalizeValue(field, rawValue);
    if (!n.ok) throw new MemoryError(`Not saved: ${n.reason}.`);
    const now = new Date().toISOString();
    const rec = await this.store.update(store, identity.kind, identity.subject, (cur) => {
      const r = cur ?? emptyRecord(randomUUID(), store, identity, now);
      const b = bucket(r, field);
      if ((LIST_FIELDS as readonly string[]).includes(field)) {
        const lf = field as ListField;
        b[lf] = addUnique(b[lf] as string[], n.value);
        const opp = OPPOSITE[lf];
        if (opp)
          b[opp] = (b[opp] as string[]).filter((v) => v.toLowerCase() !== n.value.toLowerCase());
      } else {
        b[field] = n.value;
      }
      r.updatedAt = now;
      return r;
    });
    return rec!;
  }

  /** Appends one cart-add event to the shopper's history (newest kept, capped). */
  async recordOrder(identity: CustomerIdentity, store: StoreKey, items: OrderItem[]) {
    if (items.length === 0) return null;
    const now = new Date().toISOString();
    return this.store.update(store, identity.kind, identity.subject, (cur) => {
      const r = cur ?? emptyRecord(randomUUID(), store, identity, now);
      r.previousOrders = [...r.previousOrders, { at: now, items }].slice(-MAX_PREVIOUS_ORDERS);
      r.updatedAt = now;
      return r;
    });
  }

  /** Sets (replaces) the preferred spending range in INR. */
  async setBudget(identity: CustomerIdentity, store: StoreKey, min?: number, max?: number) {
    const n = normalizeBudget(min, max);
    if (!n.ok) throw new MemoryError(`Not saved: ${n.reason}.`);
    const now = new Date().toISOString();
    const rec = await this.store.update(store, identity.kind, identity.subject, (cur) => {
      const r = cur ?? emptyRecord(randomUUID(), store, identity, now);
      r.shoppingPreferences.priceRange = n.value;
      r.updatedAt = now;
      return r;
    });
    return rec!;
  }

  async clearBudget(identity: CustomerIdentity, store: StoreKey) {
    let changed = false;
    const rec = await this.store.update(store, identity.kind, identity.subject, (cur) => {
      if (!cur) return null;
      changed = cur.shoppingPreferences.priceRange !== null;
      cur.shoppingPreferences.priceRange = null;
      if (changed) cur.updatedAt = new Date().toISOString();
      return cur;
    });
    return { changed, record: rec };
  }

  /** Removes a scalar value, one list item, or (no value) a whole list. */
  async forget(identity: CustomerIdentity, store: StoreKey, field: PreferenceField, value?: string) {
    let changed = false;
    const rec = await this.store.update(store, identity.kind, identity.subject, (cur) => {
      if (!cur) return null;
      const b = bucket(cur, field);
      if ((LIST_FIELDS as readonly string[]).includes(field)) {
        const before = b[field] as string[];
        const after = value
          ? before.filter((v) => v.toLowerCase() !== value.trim().toLowerCase())
          : [];
        changed = after.length !== before.length;
        b[field] = after;
      } else {
        changed = b[field] !== null;
        b[field] = null;
      }
      if (changed) cur.updatedAt = new Date().toISOString();
      return cur;
    });
    return { changed, record: rec };
  }

  /** Deletes the entire profile for this store. */
  async forgetAll(identity: CustomerIdentity, store: StoreKey) {
    const before = await this.get(identity, store);
    await this.store.update(store, identity.kind, identity.subject, () => null);
    return before !== null;
  }
}

export const memoryManager = new MemoryManager();
