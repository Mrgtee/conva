import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StrKey, Keypair } from "@stellar/stellar-sdk";
import { USDC_SAC, validatePolicy } from "../src/stellar/network.ts";
import { openAtomicStore } from "../src/stellar/store.ts";

test("native USDC contract is derived and matches the Stellar mainnet guide", () => {
  assert.equal(
    USDC_SAC,
    "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
  );
  assert.equal(StrKey.isValidContract(USDC_SAC), true);
});
test("channel policy rejects reused keys or missing spending caps", () => {
  const funder = Keypair.random().publicKey();
  const recipient = Keypair.random().publicKey();
  const commitmentKey = Keypair.random().publicKey();
  const policy = {
    channel: USDC_SAC,
    funder,
    recipient,
    commitmentKey,
    rpcUrl: "https://rpc.example.org",
    capUnits: 1000000n,
  };
  assert.doesNotThrow(() => validatePolicy(policy));
  assert.throws(
    () => validatePolicy({ ...policy, commitmentKey: funder }),
    /separate/,
  );
  assert.throws(() => validatePolicy({ ...policy, capUnits: 0n }), /cap/);
});
test("atomic store coordinates connections and persists across reopen", async () => {
  const dir = mkdtempSync(join(tmpdir(), "conva-mpp-"));
  let a = openAtomicStore(join(dir, "db.sqlite"));
  const b = openAtomicStore(join(dir, "db.sqlite"));
  try {
    await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        (i % 2 ? a.store : b.store).update("counter", (v) => ({
          op: "set",
          value: Number(v ?? 0) + 1,
          result: null,
        })),
      ),
    );
    assert.equal(await a.store.get("counter"), 100);
    await assert.rejects(
      a.store.update("counter", () => {
        throw new Error("rollback");
      }),
      /rollback/,
    );
    a.close();
    a = openAtomicStore(join(dir, "db.sqlite"));
    assert.equal(await a.store.get("counter"), 100);
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { Challenge } from "mppx";
import { createProvider } from "../src/stellar/provider.ts";
test("official MPP server emits an authentic challenge with exact quote and pinned channel", async () => {
  const db = openAtomicStore(":memory:");
  try {
    // This is a deliberately non-funded fixture. No credential is signed and no RPC call is needed to issue a challenge.
    const policy = {
      channel: USDC_SAC,
      funder: Keypair.random().publicKey(),
      recipient: Keypair.random().publicKey(),
      commitmentKey: Keypair.random().publicKey(),
      rpcUrl: "https://rpc.example.org",
      capUnits: 1000000n,
    };
    const provider = createProvider(policy, db.store, "a".repeat(64));
    const segment = {
      id: "fixture-1",
      durationMs: 2500,
      pricingMode: "metered" as const,
      clipId: "fixture",
      version: "v1",
    };
    const result = await provider.serve(
      new Request("https://conva.example/v1/segments/fixture-1"),
      segment,
    );
    assert.equal(result.status, 402);
    const challenge = Challenge.fromResponse(result);
    assert.equal(challenge.method, "stellar");
    assert.equal(challenge.intent, "channel");
    const req = challenge.request as {
      amount: string;
      channel: string;
      externalId: string;
      methodDetails: { network: string; cumulativeAmount: string };
    };
    assert.equal(req.amount, "25000");
    assert.equal(req.externalId, segment.id);
    assert.equal(req.channel, policy.channel);
    assert.equal(req.methodDetails.network, "stellar:pubnet");
    assert.equal(req.methodDetails.cumulativeAmount, "0");
    const noSpend = await provider.serve(
      new Request("https://conva.example/v1/segments/fixture-2"),
      { ...segment, id: "fixture-2", durationMs: 200000 },
    );
    assert.equal(noSpend.status, 409);
  } finally {
    db.close();
  }
});

import { readFileSync } from "node:fs";
import {
  openChannel,
  uploadChannel,
  closeChannel,
} from "../src/stellar/transactions.ts";
test("pinned original contract artifact and funding cap are enforced before any RPC action", () => {
  const wasm = readFileSync("contracts/wasm/channel.wasm");
  assert.doesNotThrow(() => uploadChannel(wasm));
  assert.throws(() => uploadChannel(Buffer.from("wrong")), /Unrecognized/);
  const params = {
    funder: Keypair.random().publicKey(),
    recipient: Keypair.random().publicKey(),
    commitmentKey: Keypair.random().publicKey(),
    depositUnits: 1000000n,
    refundWaitLedgers: 17280,
    salt: Buffer.alloc(32),
  };
  assert.doesNotThrow(() => openChannel(params));
  assert.throws(
    () => openChannel({ ...params, depositUnits: 1000001n }),
    /0.10 USDC/,
  );
  assert.throws(
    () => openChannel({ ...params, refundWaitLedgers: 0 }),
    /Refund wait/,
  );
  assert.throws(
    () => closeChannel(USDC_SAC, 1000001n, "a".repeat(128)),
    /Invalid closure/,
  );
});
