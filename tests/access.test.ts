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
  prepareOrganisation,
  ORG_DEPOSIT,
  ORG_OPEN_MAX_FEE,
  ORG_RATE,
} from "../src/stellar/organisations.ts";
import {
  openOrganisationChannel,
  openChannel,
} from "../src/stellar/transactions.ts";
import { quoteSupportedSegment } from "../src/domain/pricing.ts";
import {
  parseOrganisationDeposit,
  MIN_ORGANISATION_DEPOSIT,
} from "../src/domain/organisation-funding.ts";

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
test("organisation deposits are exact, bounded, and default to the existing cap", () => {
  assert.equal(parseOrganisationDeposit(), ORG_DEPOSIT);
  assert.equal(parseOrganisationDeposit("0.95"), 9500000n);
  assert.equal(
    parseOrganisationDeposit("0.5000001"),
    MIN_ORGANISATION_DEPOSIT + 1n,
  );
  for (const invalid of [
    "0.4999999",
    "1.0000001",
    "0.95000001",
    "1e0",
    "",
    "NaN",
    0.95,
    null,
  ])
    assert.throws(() => parseOrganisationDeposit(invalid), /0.50 to 1.00/);
});
test("organisation funding prepares the chosen amount once and preserves the approved plan", async () => {
  const store = Store.memory();
  const recipient = Keypair.random().publicKey();
  const funder = Keypair.random().publicKey();
  const { token } = await issueOrg(store, "Funded reception");
  let simulations = 0;
  let simulatedFee: bigint | undefined;
  const server = {
    async getNetwork() {
      return { passphrase: Networks.PUBLIC };
    },
    async getTrustline(address: string) {
      return {
        flags: () => 1,
        limit: () => "100000000",
        balance: () => (address === recipient ? "0" : "9830408"),
      };
    },
    async getAccount(address: string) {
      return new Account(address, "100");
    },
    async getFeeStats() {
      return { sorobanInclusionFee: { p95: "100" } };
    },
    async prepareTransaction(tx: unknown) {
      simulations++;
      return simulatedFee === undefined ? tx : { fee: simulatedFee.toString() };
    },
  } as unknown as rpc.Server;
  const config = {
    store,
    server,
    recipient,
    secret: "s".repeat(64),
    rpcUrl: "https://rpc.example.com",
  };
  await assert.rejects(
    prepareOrganisation(config, token, funder, "1"),
    /insufficient/,
  );
  assert.equal(simulations, 0);
  simulatedFee = ORG_OPEN_MAX_FEE + 1n;
  await assert.rejects(
    prepareOrganisation(config, token, funder, "0.95"),
    /fee exceeds/,
  );
  assert.equal(((await readAccess(store, token)) as Org).status, "invited");
  simulatedFee = undefined;
  simulations = 0;
  const plan = await prepareOrganisation(config, token, funder, "0.95");
  assert.equal(plan.status, "prepared");
  assert.equal(plan.capUnits, "9500000");
  assert.equal(simulations, 1);
  const same = await prepareOrganisation(config, token, funder, "0.5");
  assert.equal(same.capUnits, "9500000");
  assert.equal(same.hash, plan.hash);
  assert.equal(simulations, 1);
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
  assert.throws(
    () =>
      openOrganisationChannel({
        ...params,
        depositUnits: MIN_ORGANISATION_DEPOSIT - 1n,
      }),
    /0.50 USDC/,
  );
  const tx = new TransactionBuilder(new Account(funder.publicKey(), "100"), {
    networkPassphrase: Networks.PUBLIC,
    fee: "100",
  })
    .addOperation(
      openOrganisationChannel({
        ...params,
        depositUnits: parseOrganisationDeposit("0.95"),
      }),
    )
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
    capUnits: "9500000",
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
  const poor = Keypair.random();
  const poorProof = make(poor);
  const poorConfig = {
    ...cfg,
    server: {
      async getNetwork() {
        return { passphrase: Networks.PUBLIC };
      },
      async getAssetBalance() {
        return { balanceEntry: { amount: "4999999", authorized: true } };
      },
    } as unknown as rpc.Server,
  };
  await assert.rejects(
    registerWallet(poorConfig, poorProof.challenge, poorProof.signature),
    /at least 0.50 USDC/,
  );
  assert.equal((await store.get("conva:registration:wallets")) ?? null, null);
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
