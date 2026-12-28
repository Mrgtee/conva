import { randomUUID } from "node:crypto";
import type { Store } from "mppx";

export type SupabaseStoreConfig = { url: string; secret: string };
type Row = { revision: string; value: string | null };

/** REST-backed compare-and-set store. A tombstone retains the revision after deletion. */
export function openSupabaseStore(
  config: SupabaseStoreConfig,
  namespace: string,
  fetcher: typeof fetch = fetch,
): Store.AtomicStore {
  const origin = new URL(config.url);
  if (
    origin.protocol !== "https:" ||
    !/^[a-z0-9]+\.supabase\.co$/.test(origin.hostname) ||
    origin.username ||
    origin.password ||
    origin.port ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("Invalid Supabase project URL");
  if (!config.secret || config.secret.length < 30)
    throw new Error("Missing server-side database credential");
  const base = new URL("/rest/v1/conva_store", origin);
  const headers: Record<string, string> = {
    apikey: config.secret,
    "content-type": "application/json",
    "cache-control": "no-store",
  };
  // Legacy JWT service-role credentials require Bearer; new sb_secret keys use apikey only.
  if (!config.secret.startsWith("sb_secret_"))
    headers.authorization = "Bearer " + config.secret;
  function urlFor(key: string) {
    const url = new URL(base);
    url.searchParams.set("namespace", "eq." + namespace);
    // Quote PostgREST filter values; JSON escaping handles embedded quotes and slashes.
    url.searchParams.set("key", "eq." + JSON.stringify(key));
    return url;
  }
  async function request(url: URL, init: RequestInit = {}) {
    return fetcher(url, {
      ...init,
      headers: { ...headers, ...init.headers },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
  }
  async function read(key: string): Promise<Row | null> {
    const url = urlFor(key);
    url.searchParams.set("select", "revision,value");
    const response = await request(url);
    if (!response.ok) throw new Error("Payment database read failed");
    const rows = (await response.json()) as Row[];
    if (!Array.isArray(rows) || rows.length > 1)
      throw new Error("Invalid payment database response");
    return rows[0] ?? null;
  }
  async function compareAndSet(
    key: string,
    previous: Row | null,
    value: string | null,
  ) {
    const revision = randomUUID();
    if (!previous) {
      const response = await request(base, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ namespace, key, revision, value }),
      });
      if (response.status === 409) return false;
      if (!response.ok) throw new Error("Payment database insert failed");
      return true;
    }
    const url = urlFor(key);
    url.searchParams.set("revision", "eq." + previous.revision);
    url.searchParams.set("select", "revision");
    const response = await request(url, {
      method: "PATCH",
      headers: { prefer: "return=representation" },
      body: JSON.stringify({ revision, value }),
    });
    if (!response.ok) throw new Error("Payment database update failed");
    const rows = (await response.json()) as { revision: string }[];
    return rows.length === 1 && rows[0].revision === revision;
  }
  function decode(row: Row | null): unknown | null {
    return row?.value == null ? null : JSON.parse(row.value);
  }
  const update: Store.AtomicStore["update"] = async (key, fn) => {
    for (let attempt = 0; attempt < 12; attempt++) {
      const previous = await read(key);
      const change = fn(decode(previous));
      if (change.op === "noop") return change.result;
      const value =
        change.op === "delete" ? null : JSON.stringify(change.value);
      if (value === undefined) throw new Error("Cannot store undefined");
      if (await compareAndSet(key, previous, value)) return change.result;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(10 * 2 ** attempt, 250)),
      );
    }
    throw new Error("Payment database contention; retry after status check");
  };
  return {
    async get(key) {
      return decode(await read(key));
    },
    async put(key, value) {
      await update(key, () => ({ op: "set", value, result: null }));
    },
    async delete(key) {
      await update(key, () => ({ op: "delete", result: null }));
    },
    update,
  };
}
