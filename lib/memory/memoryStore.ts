import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  customerRecordSchema,
  customersFileSchema,
  type CustomerRecord,
  type StoreKey,
} from "./memoryTypes.ts";

/**
 * Storage contract. A PostgreSQL implementation only needs to satisfy this
 * interface. `update` must be atomic per (store, kind, subject).
 */
export interface MemoryStore {
  get(store: StoreKey, kind: string, subject: string): Promise<CustomerRecord | null>;
  update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ): Promise<CustomerRecord | null>;
}

/**
 * Local JSON file store for development/prototyping. NOT durable on
 * serverless platforms (e.g. Vercel): the filesystem is read-only or ephemeral
 * there. Use a database implementation of MemoryStore in production.
 *
 * Concurrency: in-process promise queue + atomic temp-file rename. It does not
 * protect against several processes writing the same file.
 */
export class JsonFileMemoryStore implements MemoryStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  private async load(): Promise<CustomerRecord[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    if (raw.trim() === "") return [];
    try {
      const file = customersFileSchema.parse(JSON.parse(raw));
      const out: CustomerRecord[] = [];
      for (const item of file.customers) {
        const r = customerRecordSchema.safeParse(item);
        if (r.success) out.push(r.data); // drop invalid records
      }
      return out;
    } catch {
      // Corrupt file: keep a backup and start fresh rather than crash.
      await fs.rename(this.filePath, `${this.filePath}.corrupt-${Date.now()}`).catch(() => {});
      return [];
    }
  }

  private async save(customers: CustomerRecord[]): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ customers }, null, 2), "utf8");
    await fs.rename(tmp, this.filePath);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  get(store: StoreKey, kind: string, subject: string) {
    return this.enqueue(async () => {
      const all = await this.load();
      return all.find(match(store, kind, subject)) ?? null;
    });
  }

  update(
    store: StoreKey,
    kind: "shopify" | "anonymous",
    subject: string,
    mutate: (current: CustomerRecord | null) => CustomerRecord | null,
  ) {
    return this.enqueue(async () => {
      const all = await this.load();
      const idx = all.findIndex(match(store, kind, subject));
      const next = mutate(idx >= 0 ? structuredClone(all[idx]!) : null);
      if (next === null) {
        if (idx >= 0) {
          all.splice(idx, 1);
          await this.save(all);
        }
        return null;
      }
      const valid = customerRecordSchema.parse(next);
      if (idx >= 0) all[idx] = valid;
      else all.push(valid);
      await this.save(all);
      return valid;
    });
  }
}

const match = (store: StoreKey, kind: string, subject: string) => (r: CustomerRecord) =>
  r.store === store && r.identity.kind === kind && r.identity.subject === subject;

let defaultStore: MemoryStore | undefined;
export function getDefaultMemoryStore(): MemoryStore {
  defaultStore ??= new JsonFileMemoryStore(
    path.resolve(process.env.SHELFMATE_MEMORY_FILE ?? path.join(process.cwd(), "memory", "customers.json")),
  );
  return defaultStore;
}
