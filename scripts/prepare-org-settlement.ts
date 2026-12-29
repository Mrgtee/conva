import { writeFileSync } from "node:fs";
import {
  Networks,
  rpc,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { getChannelState } from "@stellar/mpp/channel/server";
import { openSupabaseStore } from "../src/stellar/supabase-store.ts";
import { type Org } from "../src/stellar/access.ts";
import { settleOrganisationChannel } from "../src/stellar/transactions.ts";
import { readWithdrawnUnits, USDC_SAC } from "../src/stellar/network.ts";
function required(k: string) {
  const v = process.env[k];
  if (!v) throw new Error("Missing " + k);
  return v;
}
async function main() {
  const channel = process.argv[2],
    file = process.argv[3];
  if (!channel || !StrKey.isValidContract(channel) || !file)
    throw new Error(
      "Usage: prepare-org-settlement.ts CHANNEL /private/plan.json",
    );
  const store = openSupabaseStore(
    { url: required("SUPABASE_URL"), secret: required("SUPABASE_SECRET_KEY") },
    "server",
  );
  const owner = await store.get("conva:org:channel:" + channel);
  if (typeof owner !== "string")
    throw new Error("Unregistered organisation channel");
  const org = (await store.get(owner)) as Org | null;
  if (
    org?.kind !== "organisation" ||
    org.status !== "active" ||
    org.channel !== channel ||
    !org.funder ||
    !org.commitmentKey ||
    !org.capUnits
  )
    throw new Error("Organisation identity unconfirmed");
  const recipient = required("STELLAR_RECIPIENT"),
    rpcUrl = required("STELLAR_RPC_URL"),
    server = new rpc.Server(rpcUrl);
  if ((await server.getNetwork()).passphrase !== Networks.PUBLIC)
    throw new Error("Wrong network");
  const chain = await getChannelState({
    channel,
    rpcUrl,
    network: "stellar:pubnet",
  });
  if (
    chain.from !== org.funder ||
    chain.to !== recipient ||
    chain.token !== USDC_SAC
  )
    throw new Error("Channel identity unconfirmed");
  const withdrawn = await readWithdrawnUnits({
    channel,
    funder: org.funder,
    recipient,
    commitmentKey: org.commitmentKey,
    rpcUrl,
    capUnits: BigInt(org.capUnits),
  });
  const state = (await store.get("conva:state:" + channel)) as {
    total: string;
    pending: unknown;
    accepted: Record<string, { amount: string; signature: string }>;
  } | null;
  if (
    !state ||
    state.pending ||
    (await store.get("conva:live:lock:" + channel))
  )
    throw new Error("No reconciled payment available");
  const amount = BigInt(state.total);
  if (amount <= withdrawn || amount > BigInt(org.capUnits))
    throw new Error("Nothing new to settle");
  const commitment = Object.values(state.accepted).find(
    (entry) => entry.amount === state.total,
  );
  if (!commitment) throw new Error("Latest signed voucher not found");
  const source = await server.getAccount(recipient),
    stats = await server.getFeeStats();
  const fee = BigInt(stats.sorobanInclusionFee.p95);
  const maxFee = BigInt(required("STELLAR_MAX_FEE_STROOPS"));
  if (fee > maxFee) throw new Error("Fee exceeds cap");
  const tx = await server.prepareTransaction(
    new TransactionBuilder(source, {
      fee: (fee < 100n ? 100n : fee).toString(),
      networkPassphrase: Networks.PUBLIC,
    })
      .addOperation(
        settleOrganisationChannel(channel, amount, commitment.signature),
      )
      .setTimeout(300)
      .build(),
  );
  if (BigInt(tx.fee) > maxFee) throw new Error("Fee exceeds cap");
  const plan = {
    network: "stellar:pubnet",
    action: "settle-organisation",
    source: recipient,
    parameters: { channel, amountUnits: amount.toString(), recipient },
    hash: tx.hash().toString("hex"),
    feeStroops: tx.fee,
    expires: Number(tx.timeBounds?.maxTime),
    xdr: tx.toXDR(),
  };
  writeFileSync(file, JSON.stringify(plan, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  console.log(JSON.stringify({ ...plan, xdr: undefined }, null, 2));
  console.log(
    "Unsigned; review and authorize the exact transaction before broadcasting.",
  );
}
main().catch(() => {
  console.error(
    "Settlement preparation stopped; inspect channel and private configuration.",
  );
  process.exitCode = 1;
});
