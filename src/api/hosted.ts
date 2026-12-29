import { timingSafeEqual } from "node:crypto";
import { rpc } from "@stellar/stellar-sdk";
import { createSignStream } from "../signs/signstream.ts";
import { createLiveService } from "../stellar/live.ts";
import {
  inspectFundedChannel,
  readWithdrawnUnits,
  type ChannelPolicy,
} from "../stellar/network.ts";
import { createProvider } from "../stellar/provider.ts";
import { openSupabaseStore } from "../stellar/supabase-store.ts";
import {
  readAccess,
  reserveInvite,
  reserveGlobal,
  scopedId,
  accessKey,
  type Org,
} from "../stellar/access.ts";
import { organisationCommitment, ORG_RATE } from "../stellar/organisations.ts";

export function required(name: string) {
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
export function hostedStores() {
  if (
    process.env.CONVA_ENABLE_LIVE_SIGNSTREAM !== "1" ||
    process.env.VERCEL_ENV === "preview"
  )
    throw new Error("Hosted signing is disabled");
  const config = {
    url: required("SUPABASE_URL"),
    secret: required("SUPABASE_SECRET_KEY"),
  };
  return {
    serverStore: openSupabaseStore(config, "server"),
    clientStore: openSupabaseStore(config, "client"),
  };
}
export function organisationsEnabled() {
  return process.env.CONVA_ORGANISATIONS_ENABLED === "1";
}
export function orgConfig() {
  if (!organisationsEnabled())
    throw new Error("Organisation funding is not enabled");
  const { serverStore } = hostedStores();
  const rpcUrl = required("STELLAR_RPC_URL");
  return {
    store: serverStore,
    server: new rpc.Server(rpcUrl),
    rpcUrl,
    recipient: required("STELLAR_RECIPIENT"),
    secret: required("MPP_SECRET_KEY"),
    founderChannel: required("STELLAR_CHANNEL_CONTRACT"),
    providerLimit: Number(required("CONVA_LIVE_MAX_REQUESTS")),
  };
}
export async function resolveAccess(token: string) {
  const { serverStore } = hostedStores();
  if (authorized(token))
    return {
      role: "founder" as const,
      owner: "founder",
      channel: required("STELLAR_CHANNEL_CONTRACT"),
    };
  const access = await readAccess(serverStore, token);
  if (!access) return null;
  if (access.kind === "organisation")
    return {
      role: "organisation" as const,
      owner: accessKey(token),
      channel: access.channel,
      org: access,
    };
  if (
    access.owner === "founder" &&
    access.channel === required("STELLAR_CHANNEL_CONTRACT")
  )
    return {
      role: "viewer" as const,
      owner: "founder",
      channel: access.channel,
      invite: access,
    };
  const org = (await serverStore.get(access.owner)) as Org | null;
  if (
    !org ||
    org.kind !== "organisation" ||
    org.status !== "active" ||
    org.channel !== access.channel ||
    org.expiresAt <= Date.now()
  )
    return null;
  return {
    role: "viewer" as const,
    owner: access.owner,
    channel: access.channel,
    org,
    invite: access,
  };
}
export async function hostedLiveService(
  token = required("CONVA_OPERATOR_TOKEN"),
) {
  const { serverStore, clientStore } = hostedStores();
  const access = await resolveAccess(token);
  if (!access || !access.channel) throw new Error("Active session required");
  const org = access.org;
  if (
    org &&
    (!organisationsEnabled() ||
      org.status !== "active" ||
      !org.nonce ||
      !org.funder ||
      !org.commitmentKey ||
      !org.capUnits)
  )
    throw new Error("Organisation session unavailable");
  const policy: ChannelPolicy = org
    ? {
        channel: access.channel,
        funder: org.funder!,
        recipient: required("STELLAR_RECIPIENT"),
        commitmentKey: org.commitmentKey!,
        rpcUrl: required("STELLAR_RPC_URL"),
        capUnits: BigInt(org.capUnits!),
        rateUnitsPerMillisecond: ORG_RATE,
      }
    : {
        channel: required("STELLAR_CHANNEL_CONTRACT"),
        funder: required("STELLAR_FUNDER"),
        recipient: required("STELLAR_RECIPIENT"),
        commitmentKey: required("STELLAR_COMMITMENT_PUBLIC_KEY"),
        rpcUrl: required("STELLAR_RPC_URL"),
        capUnits: BigInt(required("CONVA_SESSION_CAP_UNITS")),
      };
  if (policy.capUnits > (org ? 10000000n : 1000000n))
    throw new Error("Channel cap exceeded");
  if ((await serverStore.get("conva:hosted:ready:" + policy.channel)) !== true)
    throw new Error("Payment state has not been initialized");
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
  const maxRequests = Number(required("CONVA_LIVE_MAX_REQUESTS"));
  const originalCount = await serverStore.get(
    "conva:live:count:" + required("STELLAR_CHANNEL_CONTRACT"),
  );
  const baseline = typeof originalCount === "number" ? originalCount : 0;
  const service = createLiveService({
    policy,
    serverStore,
    clientStore,
    provider,
    commitmentSecret: org
      ? organisationCommitment(required("MPP_SECRET_KEY"), org.nonce!).secret()
      : required("STELLAR_COMMITMENT_SECRET"),
    signing: createSignStream({
      publishableKey: required("SIGNSTREAM_PUBLISHABLE_KEY"),
      secretKey: required("SIGNSTREAM_SECRET_KEY"),
    }),
    maxRequests,
    minimumRemainingUnits: org ? 4000000n : undefined,
    async beforeGeneration() {
      if (
        access.role === "viewer" &&
        !(await reserveInvite(serverStore, token))
      )
        return false;
      return reserveGlobal(serverStore, baseline, maxRequests);
    },
  });
  return {
    async run(id: string, text: string) {
      if (org && text.trim().length > 100)
        throw new Error(
          "Organisation pilot supports up to 100 characters per message",
        );
      return service.run(
        access.role === "viewer" ? scopedId(token, id) : id,
        text,
      );
    },
    async status() {
      const result = await service.status();
      return {
        ...result,
        scope: access.role,
        maxTextLength: org ? 100 : 300,
        globalProviderRemaining: Math.max(
          0,
          maxRequests -
            Math.max(
              baseline,
              Number((await serverStore.get("conva:provider:global")) ?? 0),
            ),
        ),
        inviteRemaining: access.invite
          ? Math.max(0, access.invite.maxRequests - access.invite.used)
          : undefined,
      };
    },
  };
}
