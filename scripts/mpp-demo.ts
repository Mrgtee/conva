import { Keypair } from "@stellar/stellar-sdk";
import { Challenge, Credential } from "mppx";
import { Mppx } from "mppx/client";
import { stellar } from "@stellar/mpp/channel/client";
import { inspectFundedChannel } from "../src/stellar/network.ts";
import { openAtomicStore } from "../src/stellar/store.ts";
import { FIXED_DEMO_UNITS } from "../src/stellar/provider.ts";
function env(k: string) {
  const v = process.env[k]?.trim();
  if (!v) throw new Error("Missing " + k);
  return v;
}
const ids = ["one", "two", "three"];
const channel = env("STELLAR_CHANNEL_CONTRACT");
// Require explicit operator confirmation of the actual channel for off-chain payment signing.
if (process.argv[2] !== channel)
  throw new Error(
    "Provide the explicitly approved channel address as argument",
  );
const rpcUrl = env("STELLAR_RPC_URL");
const commitmentKey = Keypair.fromSecret(env("STELLAR_COMMITMENT_SECRET"));
if (commitmentKey.publicKey() !== env("STELLAR_COMMITMENT_PUBLIC_KEY"))
  throw new Error("Wrong commitment signer");
const cap = BigInt(env("STELLAR_DEPOSIT_UNITS"));
if (cap > 1000000n || cap < FIXED_DEMO_UNITS * 3n)
  throw new Error(
    "Demo cap must cover three fixed requests and remain under 0.10 USDC",
  );
await inspectFundedChannel({
  channel,
  commitmentKey: commitmentKey.publicKey(),
  funder: env("STELLAR_FUNDER"),
  recipient: env("STELLAR_RECIPIENT"),
  rpcUrl,
  capUnits: cap,
});
const state = openAtomicStore(env("CONVA_CLIENT_DB"));
const mpp = Mppx.create({
  polyfill: false,
  methods: [
    stellar.channel({
      commitmentKey,
      allowedChannels: [channel],
      network: "stellar:pubnet",
      rpcUrl,
      store: state.store,
    }),
  ],
});
const api = process.env.CONVA_API_URL ?? "http://127.0.0.1:3001";
if (!["127.0.0.1", "localhost"].includes(new URL(api).hostname))
  throw new Error("Founder-only demo must target local API");
const headers = { "x-conva-operator-token": env("CONVA_OPERATOR_TOKEN") };
let cumulative = 0n;
try {
  for (const id of ids) {
    const url = `${api}/v1/demo/${id}`;
    let response = await mpp.rawFetch(url, { headers });
    const expected = cumulative + FIXED_DEMO_UNITS;
    if (response.status === 402) {
      const challenge = Challenge.fromResponse(response);
      const req = challenge.request as {
        amount: string;
        channel: string;
        externalId: string;
        methodDetails?: { network?: string; cumulativeAmount?: string };
      };
      if (
        challenge.method !== "stellar" ||
        challenge.intent !== "channel" ||
        req.channel !== channel ||
        req.amount !== FIXED_DEMO_UNITS.toString() ||
        req.externalId !== `demo-${id}` ||
        req.methodDetails?.network !== "stellar:pubnet" ||
        req.methodDetails?.cumulativeAmount !== cumulative.toString() ||
        expected > cap
      )
        throw new Error("Unexpected challenge; no signature created");
      const credential = await mpp.createCredential(response);
      const { payload } = Credential.deserialize<{
        amount: string;
        action: string;
      }>(credential);
      if (
        payload.amount !== expected.toString() ||
        payload.action !== "voucher"
      )
        throw new Error("Unexpected signed credential; no request sent");
      response = await mpp.rawFetch(url, {
        headers: { ...headers, authorization: credential },
      });
    }
    if (response.status !== 200)
      throw new Error(
        `Payment result ${response.status}; inspect operator state before retrying`,
      );
    const data = (await response.json()) as {
      cumulativeUnits?: string;
      receipt?: string;
      recovered?: boolean;
      output?: unknown;
    };
    const receipt = response.headers.get("payment-receipt") ?? data.receipt;
    if (data.cumulativeUnits !== expected.toString() || !receipt)
      throw new Error(
        "Missing or unexpected receipt; reconcile before retrying",
      );
    cumulative = expected;
    console.log(
      JSON.stringify({
        segment: id,
        authorizedUnits: cumulative.toString(),
        receipt,
        output: data.output,
        offChain: true,
        recovered: !!data.recovered,
      }),
    );
  }
  console.log(
    JSON.stringify({
      network: "stellar:pubnet",
      channel,
      cumulativeUnits: cumulative.toString(),
      note: "Off-chain authorizations only. Settlement requires separately approved on-chain close.",
    }),
  );
} finally {
  state.close();
}
