import { timingSafeEqual } from "node:crypto";
import { createSignStream } from "../signs/signstream.ts";
import { createLiveService } from "../stellar/live.ts";
import {
  inspectFundedChannel,
  readWithdrawnUnits,
  type ChannelPolicy,
} from "../stellar/network.ts";
import { createProvider } from "../stellar/provider.ts";
import { openSupabaseStore } from "../stellar/supabase-store.ts";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
}

export function authorized(input: string | null) {
  const expected = process.env.CONVA_OPERATOR_TOKEN;
  if (!input || !expected || expected.length < 32) return false;
  const a = Buffer.from(input),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hostedLiveService() {
  if (
    process.env.CONVA_ENABLE_LIVE_SIGNSTREAM !== "1" ||
    process.env.VERCEL_ENV === "preview"
  )
    throw new Error("Hosted signing is disabled");
  const policy: ChannelPolicy = {
    channel: required("STELLAR_CHANNEL_CONTRACT"),
    funder: required("STELLAR_FUNDER"),
    recipient: required("STELLAR_RECIPIENT"),
    commitmentKey: required("STELLAR_COMMITMENT_PUBLIC_KEY"),
    rpcUrl: required("STELLAR_RPC_URL"),
    capUnits: BigInt(required("CONVA_SESSION_CAP_UNITS")),
  };
  if (policy.capUnits > 1000000n) throw new Error("Channel cap exceeded");
  const config = {
    url: required("SUPABASE_URL"),
    secret: required("SUPABASE_SECRET_KEY"),
  };
  const serverStore = openSupabaseStore(config, "server");
  const clientStore = openSupabaseStore(config, "client");
  // Never start a funded hosted channel with an empty or partially migrated ledger.
  if ((await serverStore.get("conva:hosted:ready:" + policy.channel)) !== true)
    throw new Error("Payment state has not been migrated");
  await inspectFundedChannel(policy);
  const stored = (await serverStore.get("conva:state:" + policy.channel)) as {
    total?: string;
  } | null;
  const sdk = (await serverStore.get(
    "stellar:channel:cumulative:" + policy.channel,
  )) as { amount?: string } | null;
  const total = BigInt(stored?.total ?? "0");
  if (
    BigInt(sdk?.amount ?? "0") !== total ||
    total < (await readWithdrawnUnits(policy))
  )
    throw new Error("Payment state must be reconciled");
  const provider = createProvider(
    policy,
    serverStore,
    required("MPP_SECRET_KEY"),
  );
  return createLiveService({
    policy,
    serverStore,
    clientStore,
    provider,
    commitmentSecret: required("STELLAR_COMMITMENT_SECRET"),
    signing: createSignStream({
      publishableKey: required("SIGNSTREAM_PUBLISHABLE_KEY"),
      secretKey: required("SIGNSTREAM_SECRET_KEY"),
    }),
    maxRequests: Number(required("CONVA_LIVE_MAX_REQUESTS")),
  });
}
