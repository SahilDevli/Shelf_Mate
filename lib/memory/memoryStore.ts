import { createHash, randomUUID } from "node:crypto";
import { NeonMemoryStore } from "./neonStore.ts";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  customerRecordSchema,
  type CustomerRecord,
  type StoreKey,
} from "./memoryTypes.ts";

/** Storage contract. `update` must be atomic per (store, kind, subject). */
export interface MemoryStore {
  get(store: StoreKey, kind: string, subject: string): Promise<CustomerRecord | null>;
  update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ): Promise<CustomerRecord | null>;
}

const match = (store: StoreKey, kind: string, subject: string) => (r: CustomerRecord) =>
  r.store === store && r.identity.kind === kind && r.identity.subject === subject;

/**
 * One JSON file per customer and store under `dir` (default memory/customer).
 * The file name is a hash of the email, so no email text or path characters
 * reach the filesystem path; the email itself lives inside the file.
 */
export class JsonDirMemoryStore implements MemoryStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {}

  private fileFor(store: StoreKey, kind: string, subject: string) {
    const id = createHash("sha256").update(`${kind}:${subject}`).digest("hex").slice(0, 40);
    return path.join(this.dir, `${store}-${kind}-${id}.json`);
  }

  private async read(file: string, store: StoreKey, kind: string, subject: string) {
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
    try {
      const rec = customerRecordSchema.parse(JSON.parse(raw));
      return match(store, kind, subject)(rec) ? rec : null;
    } catch {
      await fs.rename(file, `${file}.corrupt-${Date.now()}`).catch(() => {});
      return null;
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  get(store: StoreKey, kind: string, subject: string) {
    return this.enqueue(() => this.read(this.fileFor(store, kind, subject), store, kind, subject));
  }

  update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ) {
    return this.enqueue(async () => {
      const file = this.fileFor(store, kind, subject);
      const current = await this.read(file, store, kind, subject);
      const next = mutate(current ? structuredClone(current) : null);
      if (next === null) {
        await fs.rm(file, { force: true });
        return null;
      }
      const valid = customerRecordSchema.parse(next);
      await fs.mkdir(this.dir, { recursive: true });
      const tmp = `${file}.${randomUUID()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(valid, null, 2), "utf8");
      await fs.rename(tmp, file);
      return valid;
    });
  }
}

/** Signed-in (email) shoppers go to the database; anonymous visitors stay in local JSON files. */
export class RoutingMemoryStore implements MemoryStore {
  constructor(
    private readonly signedIn: MemoryStore,
    private readonly anonymous: MemoryStore,
  ) {}

  get(store: StoreKey, kind: string, subject: string) {
    return (kind === "shopify" ? this.signedIn : this.anonymous).get(store, kind, subject);
  }

  update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ) {
    return (kind === "shopify" ? this.signedIn : this.anonymous).update(store, kind, subject, mutate);
  }
}

let defaultStore: MemoryStore | undefined;
export function getDefaultMemoryStore(): MemoryStore {
  if (!defaultStore) {
    const local = new JsonDirMemoryStore(
      path.resolve(process.env.SHELFMATE_MEMORY_DIR ?? path.join(process.cwd(), "memory", "customer")),
    );
    const url = process.env.DB_CONNECTION_STRING;
    defaultStore = url ? new RoutingMemoryStore(new NeonMemoryStore(url), local) : local;
  }
  return defaultStore;
}
