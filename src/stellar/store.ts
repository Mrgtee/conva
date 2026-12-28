import { DatabaseSync } from "node:sqlite";
import type { Store } from "mppx";

/** Durable local store. BEGIN IMMEDIATE serializes each compare-and-set across connections. */
export function openAtomicStore(filename: string): {
  store: Store.AtomicStore;
  close(): void;
} {
  const db = new DatabaseSync(filename);
  db.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS mpp_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  const read = db.prepare("SELECT value FROM mpp_kv WHERE key = ?");
  const upsert = db.prepare(
    "INSERT INTO mpp_kv(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  );
  const remove = db.prepare("DELETE FROM mpp_kv WHERE key = ?");
  function get(key: string): unknown | null {
    const row = read.get(key);
    return row ? JSON.parse(String(row.value)) : null;
  }
  function put(key: string, value: unknown): void {
    upsert.run(key, JSON.stringify(value));
  }
  const store: Store.AtomicStore = {
    async get(key) {
      return get(key);
    },
    async put(key, value) {
      put(key, value);
    },
    async delete(key) {
      remove.run(key);
    },
    async update(key, fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const change = fn(get(key));
        if (change.op === "set") put(key, change.value);
        else if (change.op === "delete") remove.run(key);
        db.exec("COMMIT");
        return change.result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { store, close: () => db.close() };
}
