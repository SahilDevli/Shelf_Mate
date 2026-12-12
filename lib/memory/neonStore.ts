import { createHash } from "node:crypto";
import pg from "pg";
import {
  customerRecordSchema,
  type CustomerRecord,
  type StoreKey,
} from "./memoryTypes.ts";
import type { MemoryStore } from "./memoryStore.ts";

/** One table per store. Names are fixed constants (never built from input). */
const TABLES = {
  glowlab: { table: "glowlab_customers", sizeColumn: null },
  urbanthread: { table: "urbanthread_customers", sizeColumn: "size" },
} as const satisfies Record<StoreKey, { table: string; sizeColumn: string | null }>;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS glowlab_customers (
  email           text PRIMARY KEY,
  skin_type       text,
  budget_min      numeric,
  budget_max      numeric,
  previous_orders jsonb NOT NULL DEFAULT '[]'::jsonb,
  extras          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS urbanthread_customers (
  email           text PRIMARY KEY,
  size            text,
  budget_min      numeric,
  budget_max      numeric,
  previous_orders jsonb NOT NULL DEFAULT '[]'::jsonb,
  extras          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);`;

type Row = {
  email: string;
  skin_type?: string | null;
  size?: string | null;
  budget_min: string | null;
  budget_max: string | null;
  previous_orders: unknown;
  extras: Record<string, unknown> | null;
  created_at: Date;
  updated_at: Date;
};

const uuidFromEmail = (store: StoreKey, email: string) => {
  const h = createHash("sha256").update(`${store}:${email}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const num = (v: string | null) => (v === null ? undefined : Number(v));
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

function toRecord(store: StoreKey, row: Row): CustomerRecord | null {
  const min = num(row.budget_min);
  const max = num(row.budget_max);
  const x = row.extras ?? {};
  const rec = {
    id: uuidFromEmail(store, row.email),
    store,
    identity: { kind: "shopify" as const, subject: row.email },
    preferences: {
      skinType: store === "glowlab" ? (row.skin_type ?? null) : null,
      skinConcerns: arr(x.skinConcerns),
      preferredIngredients: arr(x.preferredIngredients),
      avoidedIngredients: arr(x.avoidedIngredients),
    },
    shoppingPreferences: {
      clothingSize: store === "urbanthread" ? (row.size ?? null) : null,
      preferredColors: arr(x.preferredColors),
      preferredBrands: arr(x.preferredBrands),
      priceRange: min !== undefined || max !== undefined ? { min, max, currency: "INR" as const } : null,
    },
    previousOrders: arr(row.previous_orders),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
  const parsed = customerRecordSchema.safeParse(rec);
  return parsed.success ? parsed.data : null;
}

/**
 * Postgres (Neon) store for signed-in shoppers, keyed by normalized email.
 * Each store has its own table, so GlowLab and UrbanThread data never mix.
 * `update` runs in a transaction guarded by a per-row advisory lock, so
 * concurrent writers for one shopper are serialized.
 */
export class NeonMemoryStore implements MemoryStore {
  private readonly pool: pg.Pool;
  private ready: Promise<void> | undefined;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 3, idleTimeoutMillis: 10_000 });
  }

  private ensureSchema() {
    this.ready ??= this.pool.query(SCHEMA_SQL).then(
      () => undefined,
      (e) => {
        this.ready = undefined; // retry on the next call
        throw e;
      },
    );
    return this.ready;
  }

  async get(store: StoreKey, kind: string, subject: string) {
    if (kind !== "shopify") return null;
    await this.ensureSchema();
    const { rows } = await this.pool.query<Row>(
      `SELECT * FROM ${TABLES[store].table} WHERE email = $1`,
      [subject],
    );
    return rows[0] ? toRecord(store, rows[0]) : null;
  }

  async update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ) {
    if (kind !== "shopify") throw new Error("NeonMemoryStore only stores signed-in (email) shoppers.");
    await this.ensureSchema();
    const { table, sizeColumn } = TABLES[store];
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${table}:${subject}`]);
      const { rows } = await client.query<Row>(`SELECT * FROM ${table} WHERE email = $1`, [subject]);
      const current = rows[0] ? toRecord(store, rows[0]) : null;
      const next = mutate(current ? structuredClone(current) : null);

      if (next === null) {
        await client.query(`DELETE FROM ${table} WHERE email = $1`, [subject]);
        await client.query("COMMIT");
        return null;
      }
      const valid = customerRecordSchema.parse(next);
      const extras = {
        skinConcerns: valid.preferences.skinConcerns,
        preferredIngredients: valid.preferences.preferredIngredients,
        avoidedIngredients: valid.preferences.avoidedIngredients,
        preferredColors: valid.shoppingPreferences.preferredColors,
        preferredBrands: valid.shoppingPreferences.preferredBrands,
      };
      const range = valid.shoppingPreferences.priceRange;
      const typeCol = sizeColumn ?? "skin_type";
      const typeVal = sizeColumn ? valid.shoppingPreferences.clothingSize : valid.preferences.skinType;
      await client.query(
        `INSERT INTO ${table} (email, ${typeCol}, budget_min, budget_max, previous_orders, extras)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
         ON CONFLICT (email) DO UPDATE SET
           ${typeCol} = EXCLUDED.${typeCol},
           budget_min = EXCLUDED.budget_min,
           budget_max = EXCLUDED.budget_max,
           previous_orders = EXCLUDED.previous_orders,
           extras = EXCLUDED.extras,
           updated_at = now()`,
        [subject, typeVal, range?.min ?? null, range?.max ?? null, JSON.stringify(valid.previousOrders), JSON.stringify(extras)],
      );
      await client.query("COMMIT");
      return toRecord(store, (await this.pool.query<Row>(`SELECT * FROM ${table} WHERE email = $1`, [subject])).rows[0]!) ?? valid;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
