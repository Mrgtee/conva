import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { openSupabaseStore } from "../src/stellar/supabase-store.ts";
import {
  inspectFundedChannel,
  readWithdrawnUnits,
  type ChannelPolicy,
} from "../src/stellar/network.ts";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
}
type Row = { namespace: string; key: string; value: string; revision: string };
async function main() {
  if (process.env.CONVA_MIGRATION_APPROVED !== "1")
    throw new Error("First stop and disable all local paid API processes");
  try {
    await fetch("http://127.0.0.1:3001/health", {
      signal: AbortSignal.timeout(2000),
    });
    throw new Error("Local API still running");
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  const channel = required("STELLAR_CHANNEL_CONTRACT");
  const policy: ChannelPolicy = {
    channel,
    funder: required("STELLAR_FUNDER"),
    recipient: required("STELLAR_RECIPIENT"),
    commitmentKey: required("STELLAR_COMMITMENT_PUBLIC_KEY"),
    rpcUrl: required("STELLAR_RPC_URL"),
    capUnits: BigInt(required("CONVA_SESSION_CAP_UNITS")),
  };
  const config = {
    url: required("SUPABASE_URL"),
    secret: required("SUPABASE_SECRET_KEY"),
  };
  const server = openSupabaseStore(config, "server");
  const client = openSupabaseStore(config, "client");
  const ready = "conva:hosted:ready:" + channel;
  if (await server.get(ready))
    throw new Error("Hosted ledger already initialized; refusing overwrite");
  const rows: Row[] = [];
  for (const [namespace, path] of [
    ["server", required("CONVA_DATA_DB")],
    ["client", required("CONVA_CLIENT_DB")],
  ]) {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      for (const row of db.prepare("SELECT key,value FROM mpp_kv").all()) {
        const key = String(row.key),
          value = String(row.value);
        JSON.parse(value);
        rows.push({ namespace, key, value, revision: randomUUID() });
      }
    } finally {
      db.close();
    }
  }
  function source(namespace: string, key: string) {
    const value = rows.find(
      (r) => r.namespace === namespace && r.key === key,
    )?.value;
    return value === undefined ? null : JSON.parse(value);
  }
  const state = source("server", "conva:state:" + channel);
  const sdk = source("server", "stellar:channel:cumulative:" + channel);
  const counter = source("server", "conva:live:count:" + channel);
  if (
    !state ||
    !sdk ||
    typeof counter !== "number" ||
    state.pending ||
    source("server", "conva:live:lock:" + channel) ||
    rows.some(
      (r) =>
        r.namespace === "server" &&
        r.key.startsWith("conva:live:" + channel + ":") &&
        JSON.parse(r.value).state === "pending",
    )
  )
    throw new Error("Local payment state requires reconciliation");
  if (
    state.total !== sdk.amount ||
    BigInt(state.total) < (await readWithdrawnUnits(policy))
  )
    throw new Error("Local ledger does not match Stellar");
  await inspectFundedChannel(policy);
  // All rows and the ready marker are inserted in a single PostgREST transaction.
  rows.push({
    namespace: "server",
    key: ready,
    value: "true",
    revision: randomUUID(),
  });
  const headers: Record<string, string> = {
    apikey: config.secret,
    "content-type": "application/json",
    prefer: "return=minimal",
  };
  if (!config.secret.startsWith("sb_secret_"))
    headers.authorization = "Bearer " + config.secret;
  const response = await fetch(new URL("/rest/v1/conva_store", config.url), {
    method: "POST",
    headers,
    body: JSON.stringify(rows),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok)
    throw new Error("Migration insert failed; no automatic retry");
  for (const row of rows) {
    const store = row.namespace === "server" ? server : client;
    if (JSON.stringify(await store.get(row.key)) !== row.value)
      throw new Error("Hosted ledger verification failed");
  }
  console.log(
    "Migration verified: " +
      rows.length +
      " records, " +
      state.total +
      " cumulative base units, " +
      counter +
      " provider requests.",
  );
}
main().catch(() => {
  console.error(
    "Migration stopped. Inspect the private configuration and ledger before retrying.",
  );
  process.exitCode = 1;
});
