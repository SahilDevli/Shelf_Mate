import type pg from "pg";
import { query, withLock } from "./db.ts";
import {
  CLOTHING_SIZES,
  SKIN_TYPES,
  type Budget,
  type CartedItem,
  type ClothingSize,
  type PendingNeeds,
  type ShopperProfile,
  type SkinType,
  type StoreKey,
} from "./types.ts";

/** Fixed table/column names (never built from input). */
const TABLE = { glowlab: "glowlab_shoppers", urbanthread: "urbanthread_shoppers" } as const;
const TRAIT = { glowlab: "skin_type", urbanthread: "size" } as const;
const MAX_RECENT = 10;
/** Cart-derived budget looks at this many latest cart adds. */
const BUDGET_WINDOW = 10;

type Row = {
  email: string;
  skin_type?: string | null;
  size?: string | null;
  budget_min_inr: string | null;
  budget_max_inr: string | null;
  budget_source: "stated" | "cart" | null;
  shopify_customer: boolean | null;
  recent_items: unknown;
  updated_at: Date;
};

const num = (v: string | number | null | undefined) => (v === null || v === undefined ? null : Number(v));
const isSkin = (v: unknown): v is SkinType => (SKIN_TYPES as readonly unknown[]).includes(v);
const isSize = (v: unknown): v is ClothingSize => (CLOTHING_SIZES as readonly unknown[]).includes(v);

function toProfile(store: StoreKey, row: Row): ShopperProfile {
  const min = num(row.budget_min_inr);
  const max = num(row.budget_max_inr);
  return {
    store,
    email: row.email,
    skinType: store === "glowlab" && isSkin(row.skin_type) ? row.skin_type : null,
    size: store === "urbanthread" && isSize(row.size) ? row.size : null,
    budget:
      min !== null || max !== null ? { minINR: min, maxINR: max, source: row.budget_source ?? "cart" } : null,
    recentItems: Array.isArray(row.recent_items) ? (row.recent_items as CartedItem[]) : [],
    shopifyCustomer: row.shopify_customer,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function getProfile(store: StoreKey, email: string): Promise<ShopperProfile | null> {
  const rows = await query<Row>(`SELECT * FROM ${TABLE[store]} WHERE email = $1`, [email]);
  return rows[0] ? toProfile(store, rows[0]) : null;
}

export async function getProfiles(email: string): Promise<ShopperProfile[]> {
  const out = await Promise.all((Object.keys(TABLE) as StoreKey[]).map((s) => getProfile(s, email)));
  return out.filter((p): p is ShopperProfile => p !== null);
}

/** Saves the email (rememberMe). Existing preferences are kept. */
export async function registerShopper(email: string, shopifyCustomer: Partial<Record<StoreKey, boolean | null>>) {
  for (const store of Object.keys(TABLE) as StoreKey[]) {
    await query(
      `INSERT INTO ${TABLE[store]} (email, shopify_customer) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET
         shopify_customer = COALESCE(EXCLUDED.shopify_customer, ${TABLE[store]}.shopify_customer),
         updated_at = now()`,
      [email, shopifyCustomer[store] ?? null],
    );
  }
}

async function readLocked(c: pg.PoolClient, store: StoreKey, email: string) {
  const { rows } = await c.query<Row>(`SELECT * FROM ${TABLE[store]} WHERE email = $1`, [email]);
  return rows[0] ? toProfile(store, rows[0]) : null;
}

async function writeLocked(c: pg.PoolClient, p: ShopperProfile) {
  const trait = TRAIT[p.store];
  const traitValue = p.store === "glowlab" ? p.skinType : p.size;
  await c.query(
    `INSERT INTO ${TABLE[p.store]} (email, ${trait}, budget_min_inr, budget_max_inr, budget_source, recent_items)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT (email) DO UPDATE SET
       ${trait} = EXCLUDED.${trait},
       budget_min_inr = EXCLUDED.budget_min_inr,
       budget_max_inr = EXCLUDED.budget_max_inr,
       budget_source = EXCLUDED.budget_source,
       recent_items = EXCLUDED.recent_items,
       updated_at = now()`,
    [
      p.email,
      traitValue,
      p.budget?.minINR ?? null,
      p.budget?.maxINR ?? null,
      p.budget?.source ?? null,
      JSON.stringify(p.recentItems),
    ],
  );
}

const empty = (store: StoreKey, email: string): ShopperProfile => ({
  store,
  email,
  skinType: null,
  size: null,
  budget: null,
  recentItems: [],
  shopifyCustomer: null,
  updatedAt: new Date().toISOString(),
});

const statedBudget = (n: PendingNeeds): Budget | null =>
  n.budgetMinINR !== undefined || n.budgetMaxINR !== undefined
    ? { minINR: n.budgetMinINR ?? null, maxINR: n.budgetMaxINR ?? null, source: "stated" }
    : null;

export interface CartAddRecord {
  eventId: string;
  item: Omit<CartedItem, "at">;
  /** Size option of the carted variant (UrbanThread). */
  variantSize: ClothingSize | null;
  /** Needs stated in this chat; promoted into the profile now. */
  pending: PendingNeeds;
}

/**
 * Records one cart add and updates the profile. Idempotent per eventId.
 * - GlowLab: skin type = the skin type stated in this chat (else unchanged).
 * - UrbanThread: size = the carted variant's size (else the stated size).
 * - Budget: a stated budget wins; otherwise the price range of recent cart adds.
 */
export async function recordCartAdd(store: StoreKey, email: string, rec: CartAddRecord) {
  return withLock(`${TABLE[store]}:${email}`, async (c) => {
    const inserted = await c.query(
      `INSERT INTO shopper_cart_events (id, email, store, product_id, variant_id, title, variant_title, unit_price_inr, quantity)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [
        rec.eventId,
        email,
        store,
        rec.item.productId,
        rec.item.variantId,
        rec.item.title,
        rec.item.variantTitle,
        rec.item.unitPriceINR,
        rec.item.quantity,
      ],
    );
    const current = await readLocked(c, store, email);
    if (inserted.rowCount === 0) return { recorded: false, profile: current };

    const p = current ?? empty(store, email);
    if (store === "glowlab" && rec.pending.skinType) p.skinType = rec.pending.skinType;
    if (store === "urbanthread") p.size = rec.variantSize ?? rec.pending.size ?? p.size;

    const stated = statedBudget(rec.pending);
    if (stated) p.budget = stated;
    else if (p.budget?.source !== "stated") {
      const { rows } = await c.query<{ min: string | null; max: string | null }>(
        `SELECT min(unit_price_inr) AS min, max(unit_price_inr) AS max FROM (
           SELECT unit_price_inr FROM shopper_cart_events
           WHERE email = $1 AND store = $2 AND unit_price_inr IS NOT NULL
           ORDER BY created_at DESC LIMIT ${BUDGET_WINDOW}) t`,
        [email, store],
      );
      const min = num(rows[0]?.min);
      const max = num(rows[0]?.max);
      if (min !== null && max !== null) p.budget = { minINR: min, maxINR: max, source: "cart" };
    }

    const at = new Date().toISOString();
    p.recentItems = [{ ...rec.item, at }, ...p.recentItems.filter((i) => i.variantId !== rec.item.variantId)].slice(
      0,
      MAX_RECENT,
    );
    await writeLocked(c, p);
    return { recorded: true, profile: await readLocked(c, store, email) };
  });
}

export interface ProfileCorrection {
  skinType?: SkinType | null;
  size?: ClothingSize | null;
  budgetMinINR?: number | null;
  budgetMaxINR?: number | null;
  clearBudget?: boolean;
}

/** Explicit save/correction the shopper asked for ("update my skin type to oily"). */
export async function correctProfile(store: StoreKey, email: string, fix: ProfileCorrection) {
  return withLock(`${TABLE[store]}:${email}`, async (c) => {
    const p = (await readLocked(c, store, email)) ?? empty(store, email);
    if (store === "glowlab" && fix.skinType !== undefined) p.skinType = fix.skinType;
    if (store === "urbanthread" && fix.size !== undefined) p.size = fix.size;
    if (fix.clearBudget) p.budget = null;
    else if (fix.budgetMinINR !== undefined || fix.budgetMaxINR !== undefined)
      p.budget = { minINR: fix.budgetMinINR ?? null, maxINR: fix.budgetMaxINR ?? null, source: "stated" };
    await writeLocked(c, p);
    return readLocked(c, store, email);
  });
}

/** Deletes everything saved for this email (one store or both). */
export async function forgetShopper(email: string, store?: StoreKey) {
  const stores = store ? [store] : (Object.keys(TABLE) as StoreKey[]);
  for (const s of stores) {
    await query(`DELETE FROM ${TABLE[s]} WHERE email = $1`, [email]);
    await query(`DELETE FROM shopper_cart_events WHERE email = $1 AND store = $2`, [email, s]);
  }
  return stores;
}
