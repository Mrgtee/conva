import { test } from "node:test";
import assert from "node:assert/strict";
import { openSupabaseStore } from "../src/stellar/supabase-store.ts";
import { createLiveService } from "../src/stellar/live.ts";
import { createProvider } from "../src/stellar/provider.ts";
import { openAtomicStore } from "../src/stellar/store.ts";
import { Keypair } from "@stellar/stellar-sdk";
import { USDC_SAC } from "../src/stellar/network.ts";

test("hosted store coordinates independent clients and preserves JSON serialization", async () => {
  type Row = {
    namespace: string;
    key: string;
    revision: string;
    value: string | null;
  };
  const rows = new Map<string, Row>();
  const mock: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const ns = url.searchParams.get("namespace")?.slice(3);
    const keyFilter = url.searchParams.get("key")?.slice(3);
    const key = keyFilter ? JSON.parse(keyFilter) : undefined;
    const id = ns + ":" + key;
    if (init?.method === "POST") {
      const row = JSON.parse(String(init.body)) as Row;
      const id = row.namespace + ":" + row.key;
      if (rows.has(id)) return new Response(null, { status: 409 });
      rows.set(id, row);
      return new Response(null, { status: 201 });
    }
    const current = rows.get(id);
    if (init?.method === "PATCH") {
      if (
        !current ||
        "eq." + current.revision !== url.searchParams.get("revision")
      )
        return Response.json([]);
      const row = { ...current, ...JSON.parse(String(init.body)) };
      rows.set(id, row);
      return Response.json([{ revision: row.revision }]);
    }
    return Response.json(current ? [current] : []);
  };
  const config = {
    url: "https://example.supabase.co",
    secret: "sb_secret_" + "a".repeat(40),
  };
  const a = openSupabaseStore(config, "server", mock);
  const b = openSupabaseStore(config, "server", mock);
  const c = openSupabaseStore(config, "client", mock);
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      (i % 2 ? a : b).update("counter", (old) => ({
        op: "set",
        value: Number(old ?? 0) + 1,
        result: null,
      })),
    ),
  );
  assert.equal(await a.get("counter"), 8);
  assert.equal(await c.get("counter"), null);
  await b.put("segment", { z: 1, a: 2 });
  assert.equal(JSON.stringify(await a.get("segment")), '{"z":1,"a":2}');
  await a.delete("counter");
  assert.equal(await b.get("counter"), null);
  await b.put("counter", 1);
  assert.equal(await a.get("counter"), 1);
  await assert.rejects(
    a.update("counter", () => {
      throw new Error("abort");
    }),
    /abort/,
  );
  assert.equal(await a.get("counter"), 1);
});

test("channel-wide durable lock prevents concurrent generation across service instances", async () => {
  const db = openAtomicStore(":memory:");
  const commitment = Keypair.random();
  const policy = {
    channel: USDC_SAC,
    funder: Keypair.random().publicKey(),
    recipient: Keypair.random().publicKey(),
    commitmentKey: commitment.publicKey(),
    rpcUrl: "https://example.org",
    capUnits: 1000000n,
  };
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  let generated = 0;
  const service = () =>
    createLiveService({
      policy,
      serverStore: db.store,
      clientStore: db.store,
      commitmentSecret: commitment.secret(),
      provider: createProvider(policy, db.store, "a".repeat(64)),
      maxRequests: 2,
      signing: {
        async generate() {
          generated++;
          entered();
          await done;
          throw new Error("test stops before charging");
        },
      },
    });
  try {
    const first = assert.rejects(
      service().run("11111111-1111-4111-8111-111111111111", "hello"),
      /stops before charging/,
    );
    await started;
    await assert.rejects(
      service().run("22222222-2222-4222-8222-222222222222", "goodbye"),
      /in progress/,
    );
    release();
    await first;
    assert.equal(generated, 1);
    assert.equal(await db.store.get("conva:live:lock:" + policy.channel), null);
    assert.equal(await db.store.get("conva:live:count:" + policy.channel), 1);
  } finally {
    release();
    db.close();
  }
});
