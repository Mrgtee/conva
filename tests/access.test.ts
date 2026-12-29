import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "mppx";
import {
  Account,
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
} from "@stellar/stellar-sdk";
import {
  accessKey,
  issueOrg,
  issueViewer,
  readAccess,
  reserveInvite,
  reserveGlobal,
  revokeInvite,
  scopedId,
  type Org,
} from "../src/stellar/access.ts";
import {
  organisationCommitment,
  verifySignedOrganisation,
  ORG_DEPOSIT,
  ORG_RATE,
} from "../src/stellar/organisations.ts";
import {
  openOrganisationChannel,
  openChannel,
} from "../src/stellar/transactions.ts";
import { quoteSupportedSegment } from "../src/domain/pricing.ts";

test("viewer codes are private, independently scoped, limited and revocable by their owner", async () => {
  const store = Store.memory();
  const a = await issueViewer(store, {
    owner: "org-a",
    channel: "channel-a",
    label: "Reception",
    maxRequests: 1,
    hours: 24,
  });
  const b = await issueViewer(store, {
    owner: "org-b",
    channel: "channel-b",
    label: "Reception",
    maxRequests: 2,
    hours: 24,
  });
  assert.equal((await readAccess(store, a.token))?.kind, "viewer");
  assert.notEqual(accessKey(a.token), "conva:access:" + a.token);
  assert.notEqual(
    scopedId(a.token, "12345678-1234-1234-1234-123456789abc"),
    scopedId(b.token, "12345678-1234-1234-1234-123456789abc"),
  );
  assert.equal(
    (
      await Promise.all([
        reserveInvite(store, a.token),
        reserveInvite(store, a.token),
      ])
    ).filter(Boolean).length,
    1,
  );
  assert.equal(await reserveInvite(store, b.token), true);
  assert.equal(await revokeInvite(store, b.token, "org-a"), false);
  assert.equal(await revokeInvite(store, b.token, "org-b"), true);
  assert.equal(await readAccess(store, b.token), null);
  const org = await issueOrg(store, "University");
  assert.equal((await readAccess(store, org.token))?.kind, "organisation");
  assert.equal(await reserveInvite(store, org.token), false);
  await assert.rejects(
    issueViewer(store, {
      owner: "x",
      channel: "x",
      label: "x",
      maxRequests: 999,
      hours: 24,
    }),
  );
});
test("global provider budget includes prior use and cannot be multiplied by organisations", async () => {
  const store = Store.memory();
  const granted = await Promise.all(
    Array.from({ length: 10 }, () => reserveGlobal(store, 3, 10)),
  );
  assert.equal(granted.filter(Boolean).length, 7);
  assert.equal(await store.get("conva:provider:global"), 10);
});
test("organisation wallet authorization binds exact transaction, signer, fee and deadline", () => {
  const funder = Keypair.random(),
    recipient = Keypair.random(),
    commit = organisationCommitment("s".repeat(64), "a".repeat(64));
  assert.equal(
    commit.publicKey(),
    organisationCommitment("s".repeat(64), "a".repeat(64)).publicKey(),
  );
  assert.notEqual(
    commit.publicKey(),
    organisationCommitment("s".repeat(64), "b".repeat(64)).publicKey(),
  );
  const params = {
    funder: funder.publicKey(),
    recipient: recipient.publicKey(),
    commitmentKey: commit.publicKey(),
    depositUnits: ORG_DEPOSIT,
    refundWaitLedgers: 17280,
  };
  assert.throws(() => openChannel(params), /0.10/);
  assert.throws(
    () =>
      openOrganisationChannel({ ...params, depositUnits: ORG_DEPOSIT + 1n }),
    /1 USDC/,
  );
  const tx = new TransactionBuilder(new Account(funder.publicKey(), "100"), {
    networkPassphrase: Networks.PUBLIC,
    fee: "100",
  })
    .addOperation(openOrganisationChannel(params))
    .setTimeout(300)
    .build();
  const org: Org = {
    kind: "organisation",
    label: "University",
    expiresAt: Date.now() + 3600000,
    status: "prepared",
    funder: funder.publicKey(),
    transactionHash: tx.hash().toString("hex"),
    transactionExpires: Number(tx.timeBounds?.maxTime),
    feeStroops: tx.fee,
  };
  assert.throws(() => verifySignedOrganisation(org, tx.toXDR()), /exact/);
  tx.sign(funder);
  assert.equal(
    verifySignedOrganisation(org, tx.toXDR()).hash().toString("hex"),
    org.transactionHash,
  );
  assert.throws(
    () =>
      verifySignedOrganisation(
        { ...org, transactionHash: "a".repeat(64) },
        tx.toXDR(),
      ),
    /exact/,
  );
  assert.throws(
    () =>
      verifySignedOrganisation({ ...org, transactionExpires: 1 }, tx.toXDR()),
    /expired/,
  );
  assert.equal(
    quoteSupportedSegment(1000, 0n, ORG_DEPOSIT, true, ORG_RATE).units,
    400000n,
  );
});

import { createHash } from "node:crypto";
import {
  createRegistrationChallenge,
  verifyRegistrationChallenge,
  registerWallet,
} from "../src/stellar/registration.ts";
import type { rpc } from "@stellar/stellar-sdk";
test("wallet registration proves SEP-53 ownership and bounds publicly funded pilot accounts", async () => {
  const secret = "x".repeat(64),
    store = Store.memory(),
    recipient = Keypair.random().publicKey();
  const server = {
    async getNetwork() {
      return { passphrase: Networks.PUBLIC };
    },
    async getAssetBalance() {
      return { balanceEntry: { amount: "10000000", authorized: true } };
    },
  } as unknown as rpc.Server;
  const cfg = { secret, store, recipient, server };
  const make = (wallet: Keypair) => {
    const challenge = createRegistrationChallenge(
      secret,
      wallet.publicKey(),
      "Test organisation",
    );
    const signature = wallet
      .sign(
        createHash("sha256")
          .update("Stellar Signed Message:\n" + challenge.message)
          .digest(),
      )
      .toString("base64");
    return { ...challenge, signature };
  };
  const wallet = Keypair.random(),
    proof = make(wallet);
  assert.equal(
    verifyRegistrationChallenge(secret, proof.challenge, proof.signature)
      .wallet,
    wallet.publicKey(),
  );
  assert.throws(() =>
    verifyRegistrationChallenge(
      secret,
      proof.challenge,
      Keypair.random().sign(Buffer.alloc(32)).toString("base64"),
    ),
  );
  const token = (await registerWallet(cfg, proof.challenge, proof.signature))
    .token;
  await assert.rejects(
    registerWallet(cfg, proof.challenge, proof.signature),
    /already used/,
  );
  const again = make(wallet);
  assert.equal(
    (await registerWallet(cfg, again.challenge, again.signature)).token,
    token,
  );
  for (let i = 0; i < 2; i++) {
    const p = make(Keypair.random());
    await registerWallet(cfg, p.challenge, p.signature);
  }
  const fourth = make(Keypair.random());
  await assert.rejects(
    registerWallet(cfg, fourth.challenge, fourth.signature),
    /full/,
  );
});
