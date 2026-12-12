import pg from "pg";

/**
 * Neon (Postgres) access for shopper memory. Connection string: DB_CONNECTION_STRING.
 * One table per store keeps GlowLab and UrbanThread data apart; every cart
 * add is also logged (idempotently) in shopper_cart_events.
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS glowlab_shoppers (
  email            text PRIMARY KEY,
  skin_type        text CHECK (skin_type IN ('dry','oily','combination','normal','sensitive')),
  budget_min_inr   numeric,
  budget_max_inr   numeric,
  budget_source    text CHECK (budget_source IN ('stated','cart')),
  shopify_customer boolean,
  recent_items     jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS urbanthread_shoppers (
  email            text PRIMARY KEY,
  size             text CHECK (size IN ('XS','S','M','L','XL','XXL')),
  budget_min_inr   numeric,
  budget_max_inr   numeric,
  budget_source    text CHECK (budget_source IN ('stated','cart')),
  shopify_customer boolean,
  recent_items     jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shopper_cart_events (
  id             text PRIMARY KEY,
  email          text NOT NULL,
  store          text NOT NULL CHECK (store IN ('glowlab','urbanthread')),
  product_id     text,
  variant_id     text NOT NULL,
  title          text NOT NULL,
  variant_title  text,
  unit_price_inr numeric,
  quantity       integer NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shopper_cart_events_email_store ON shopper_cart_events (email, store, created_at DESC);
`;

export class MemoryUnavailableError extends Error {
  constructor() {
    super("Shopper memory is not configured (DB_CONNECTION_STRING is missing).");
    this.name = "MemoryUnavailableError";
  }
}

let pool: pg.Pool | undefined;
let ready: Promise<void> | undefined;

function getPool(): pg.Pool {
  const url = process.env.DB_CONNECTION_STRING?.trim().replace(/^["']|["']$/g, "");
  if (!url) throw new MemoryUnavailableError();
  pool ??= new pg.Pool({
    connectionString: url,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return pool;
}

async function ensureSchema(p: pg.Pool) {
  ready ??= p.query(SCHEMA_SQL).then(
    () => undefined,
    (e) => {
      ready = undefined; // retry on the next call
      throw e;
    },
  );
  return ready;
}

export const isMemoryConfigured = () => Boolean(process.env.DB_CONNECTION_STRING?.trim());

export async function query<R extends pg.QueryResultRow>(text: string, params: unknown[] = []) {
  const p = getPool();
  await ensureSchema(p);
  return (await p.query<R>(text, params)).rows;
}

/** Runs `fn` in a transaction holding an advisory lock on `lockKey`, so writers for one shopper are serialized. */
export async function withLock<T>(lockKey: string, fn: (q: pg.PoolClient) => Promise<T>): Promise<T> {
  const p = getPool();
  await ensureSchema(p);
  const client = await p.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
