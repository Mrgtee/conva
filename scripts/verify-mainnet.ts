import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CHANNEL_WASM_SHA256 } from "../src/stellar/contract-pin.ts";
import {
  inspectFundedChannel,
  readWithdrawnUnits,
  USDC_ISSUER,
  USDC_SAC,
} from "../src/stellar/network.ts";

const channel = "CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ";
const funder = "GAGEL4ZLJPGBGHZKNLJQVCZR7NSONRER7VR2VAZC7IQUPZGP2XEDIKWL";
const recipient = "GC365LM2DAV253Q6FGFC474WGTSSBVWYBRLPEE3H6L3JXS7EDYN7FAOM";
const commitmentKey =
  "GAG3GK3GYOX35THFLG3UEKDBRPBVLGC3UENIKVEVAUFRO7N4ODKWV2TO";
const organisationChannel =
  "CBI5QOXRRNF2I5KAUVVDQYVPHJPUIPOLUTJNY4AU2XUP4I6FPGPPD5PR";
const organisationCommitmentKey =
  "GCLVDBAJICBFPT7OKHJGMUWWUBVXF6WNKLL3H4Q5BFZYL3GG6SE2PKG7";
const selfServiceChannel =
  "CAZWR3BBTITRRGR36GBG33QXEWFGRSG5OU64365YS7YAPSHTZ7QZOI3Q";
const selfServiceFunder =
  "GBZPWAAJ5V2QJFMFWQT4ZPVFRVWQU4GRHBJINZ43LT6S3IDSUEIJHZUL";
const selfServiceCommitmentKey =
  "GCBEW5XSYHNSZRUR2W34LAZLFWVAA6U7RSTCLAD6B3YAZHFSAXFNOAFA";

type Transfer = {
  type: string;
  asset_code: string;
  asset_issuer: string;
  from: string;
  to: string;
  amount: string;
};
type Operation = {
  type: string;
  source_account: string;
  asset_balance_changes?: Transfer[];
};
type Transaction = {
  hash: string;
  successful: boolean;
  source_account: string;
  ledger: number;
};

async function horizon<T>(path: string): Promise<T> {
  const response = await fetch("https://horizon.stellar.org" + path, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Horizon returned HTTP ${response.status}`);
  return (await response.json()) as T;
}

const expected = [
  {
    label: "Founder channel funding",
    hash: "5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59",
    from: funder,
    to: channel,
    amount: "0.1000000",
  },
  {
    label: "Founder partial settlement",
    hash: "d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741",
    from: channel,
    to: recipient,
    amount: "0.0021670",
  },
  {
    label: "Organisation channel funding",
    hash: "3d7d04fadd9df683b119c0a6b6b719bcd2b9ea043dd3d3b036d8414bad13a486",
    from: funder,
    to: organisationChannel,
    amount: "0.9500000",
  },
  {
    label: "Organisation partial settlement",
    hash: "c12c32c20a74457d2b94951318b4ee65ca96bb1c6af726f2c2a96992067c3c89",
    from: organisationChannel,
    to: recipient,
    amount: "0.1200000",
  },
  {
    label: "Self-service organisation funding",
    hash: "e59d6c067c36d59ed6e57db6f1e0c11d4166138c230728d9ffd424b821f9f4c7",
    from: selfServiceFunder,
    to: selfServiceChannel,
    amount: "0.5000000",
  },
  {
    label: "Self-service organisation partial settlement",
    hash: "f3030ce875500ff5a3e21dc1db5ccaa99aac237f0ab474ff3ee87246909b640e",
    from: selfServiceChannel,
    to: recipient,
    amount: "0.0600000",
  },
];
const wasmHash = createHash("sha256")
  .update(
    readFileSync(new URL("../contracts/wasm/channel.wasm", import.meta.url)),
  )
  .digest("hex");
assert.equal(
  wasmHash,
  CHANNEL_WASM_SHA256,
  "Vendored WASM differs from the pinned build.",
);
console.log("Verified native USDC SAC:", USDC_SAC);
console.log("Verified local WASM SHA-256:", wasmHash);

for (const item of expected) {
  const path = "/transactions/" + item.hash;
  const [tx, ops] = await Promise.all([
    horizon<Transaction>(path),
    horizon<{ _embedded: { records: Operation[] } }>(path + "/operations"),
  ]);
  assert.equal(tx.hash, item.hash);
  assert.equal(tx.successful, true, item.label + " was not successful");
  assert.ok(
    ops._embedded.records.some(
      (op) =>
        op.type === "invoke_host_function" &&
        op.asset_balance_changes?.some(
          (change) =>
            change.type === "transfer" &&
            change.asset_code === "USDC" &&
            change.asset_issuer === USDC_ISSUER &&
            change.from === item.from &&
            change.to === item.to &&
            change.amount === item.amount,
        ),
    ),
    item.label + " did not contain the expected native USDC movement",
  );
  console.log(
    `${item.label}: ${item.amount} USDC, ledger ${tx.ledger}\n  ${tx.hash}`,
  );
}

// Optional current-state check, not required to verify historical transactions.
// Never signs, broadcasts, requests a video, or needs wallet credentials.
if (process.env.STELLAR_RPC_URL) {
  for (const item of [
    {
      channel,
      funder,
      commitmentKey,
      capUnits: 1000000n,
      rateUnitsPerMillisecond: 10n,
    },
    {
      channel: organisationChannel,
      funder,
      commitmentKey: organisationCommitmentKey,
      capUnits: 9500000n,
      rateUnitsPerMillisecond: 400n,
    },
    {
      channel: selfServiceChannel,
      funder: selfServiceFunder,
      commitmentKey: selfServiceCommitmentKey,
      capUnits: 5000000n,
      rateUnitsPerMillisecond: 400n,
    },
  ]) {
    const policy = {
      ...item,
      recipient,
      rpcUrl: process.env.STELLAR_RPC_URL,
    };
    const state = await inspectFundedChannel(policy);
    const withdrawn = await readWithdrawnUnits(policy);
    console.log(
      "Current open channel: pinned WASM, native USDC and participants verified.",
      item.channel,
    );
    console.log("Balance (base units):", state.balance.toString());
    console.log("Settled (base units):", withdrawn.toString());
    console.log("Observed ledger:", state.currentLedger);
  }
}
console.log("Mainnet evidence verified without any payment or private key.");
