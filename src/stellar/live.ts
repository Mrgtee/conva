import { createHash, randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { Challenge, Credential, type Store } from "mppx";
import { Mppx } from "mppx/client";
import { stellar } from "@stellar/mpp/channel/client";
import {
  quoteSupportedSegment,
  STELLAR_NETWORK,
  USDC_UNITS_PER_MILLISECOND,
} from "../domain/pricing.ts";
import { type ChannelPolicy, readWithdrawnUnits } from "./network.ts";
import { type createProvider, type PreparedSegment } from "./provider.ts";
import { type SignStream } from "../signs/signstream.ts";
import { measureGeneratedMedia } from "../signs/measure-media.ts";

type Record =
  | { state: "pending"; textHash: string }
  | {
      state: "ready";
      textHash: string;
      mediaUrl: string;
      segment: PreparedSegment & { pricingMode: "metered"; durationMs: number };
    };
export function createLiveService(config: {
  policy: ChannelPolicy;
  commitmentSecret: string;
  clientStore: Store.AtomicStore;
  serverStore: Store.AtomicStore;
  provider: ReturnType<typeof createProvider>;
  signing: SignStream;
  maxRequests: number;
  beforeGeneration?: () => Promise<boolean>;
  minimumRemainingUnits?: bigint;
}) {
  const { policy, clientStore, serverStore, provider, signing } = config;
  const key = Keypair.fromSecret(config.commitmentSecret);
  if (key.publicKey() !== policy.commitmentKey)
    throw new Error("Incorrect session commitment key");
  if (
    !Number.isSafeInteger(config.maxRequests) ||
    config.maxRequests < 1 ||
    config.maxRequests > 100
  )
    throw new Error("Invalid live translation provider request limit");
  const mpp = Mppx.create({
    polyfill: false,
    methods: [
      stellar.channel({
        commitmentKey: key,
        allowedChannels: [policy.channel],
        network: STELLAR_NETWORK,
        rpcUrl: policy.rpcUrl,
        store: clientStore,
      }),
    ],
  });
  const lockKey = "conva:live:lock:" + policy.channel;
  const stateKey = "conva:state:" + policy.channel;
  const counterKey = "conva:live:count:" + policy.channel;
  async function run(id: string, text: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !text.trim() || text.length > 300)
      throw new Error("Invalid translation request");
    const owner = randomUUID();
    const acquired = await serverStore.update(lockKey, (current) =>
      current
        ? { op: "noop", result: false }
        : { op: "set", value: owner, result: true },
    );
    if (!acquired)
      throw new Error(
        "Another translation is in progress or requires recovery",
      );
    try {
      const textHash = createHash("sha256").update(text.trim()).digest("hex");
      const recordKey = "conva:live:" + policy.channel + ":" + id;
      let record = (await serverStore.get(recordKey)) as Record | null;
      if (record && record.textHash !== textHash)
        throw new Error("Translation request identity changed");
      if (record?.state === "pending")
        throw new Error(
          "Previous generation status uncertain; no automatic retry",
        );
      const before = (await serverStore.get(stateKey)) as {
        total?: string;
        pending?: unknown;
      } | null;
      if (before?.pending) throw new Error("Payment recovery required");
      const total = BigInt(before?.total ?? "0");
      if (!record) {
        if (
          total >= policy.capUnits ||
          policy.capUnits - total < (config.minimumRemainingUnits ?? 1n)
        )
          throw new Error("Session budget exhausted");
        const claimed = await serverStore.update(recordKey, (current) =>
          current
            ? { op: "noop", result: false }
            : {
                op: "set",
                value: { state: "pending", textHash },
                result: true,
              },
        );
        if (!claimed) throw new Error("Translation request already claimed");
        const permitted = await serverStore.update(counterKey, (value) => {
          const count = typeof value === "number" ? value : 0;
          return count >= config.maxRequests
            ? { op: "noop", result: false }
            : { op: "set", value: count + 1, result: true };
        });
        if (!permitted)
          throw new Error("Authorized provider request limit exhausted");
        if (config.beforeGeneration && !(await config.beforeGeneration())) {
          await serverStore.delete(recordKey);
          throw new Error("Shared provider or invite budget exhausted");
        }
        const generated = await signing.generate(text.trim());
        const media = await measureGeneratedMedia(generated.mediaUrl);
        const segment = {
          id: "live-" + id,
          clipId: "generated-bsl",
          version: media.sha256,
          pricingMode: "metered" as const,
          durationMs: media.durationMs,
        };
        record = {
          state: "ready",
          textHash,
          mediaUrl: generated.mediaUrl,
          segment,
        };
        await serverStore.put(recordKey, record);
      }
      const segment = record.segment;
      const requestUrl = "https://conva.local/v1/live/" + id;
      let response = await provider.serve(new Request(requestUrl), segment);
      if (response.status === 402) {
        const quote = quoteSupportedSegment(
          segment.durationMs,
          total,
          policy.capUnits,
          true,
          policy.rateUnitsPerMillisecond,
        );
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
          req.amount !== quote.units.toString() ||
          req.channel !== policy.channel ||
          req.externalId !== segment.id ||
          req.methodDetails?.network !== STELLAR_NETWORK ||
          req.methodDetails?.cumulativeAmount !== total.toString()
        )
          throw new Error("Unexpected payment challenge; no voucher signed");
        const credential = await mpp.createCredential(response);
        const { payload } = Credential.deserialize<{
          amount: string;
          action: string;
        }>(credential);
        if (
          payload.amount !== quote.nextCumulativeUnits.toString() ||
          payload.action !== "voucher"
        )
          throw new Error("Unexpected signed amount; no voucher sent");
        response = await provider.serve(
          new Request(requestUrl, { headers: { authorization: credential } }),
          segment,
        );
      }
      if (response.status !== 200)
        throw new Error(
          "Voucher not confirmed (" +
            response.status +
            "); reconcile before retrying",
        );
      const result = (await response.json()) as {
        cumulativeUnits?: string;
        receipt?: string;
        recovered?: boolean;
      };
      const receipt = response.headers.get("payment-receipt") ?? result.receipt;
      if (!receipt || !result.cumulativeUnits)
        throw new Error("Missing payment receipt; reconcile before retrying");
      return {
        output: {
          kind: "generated",
          provider: "Signapse SignStream",
          language: "BSL",
          label: text.trim(),
          mediaUrl: record.mediaUrl,
        },
        payment: {
          network: STELLAR_NETWORK,
          channel: policy.channel,
          durationMs: segment.durationMs,
          chargedUnits: (
            BigInt(segment.durationMs) *
            (policy.rateUnitsPerMillisecond ?? USDC_UNITS_PER_MILLISECOND)
          ).toString(),
          cumulativeUnits: result.cumulativeUnits,
          receipt,
          recovered: !!result.recovered,
          settled:
            !!result.recovered &&
            (await readWithdrawnUnits(policy).catch(() => 0n)) >=
              BigInt(result.cumulativeUnits),
        },
      };
    } finally {
      await serverStore.update(lockKey, (current) =>
        current === owner
          ? { op: "delete", result: null }
          : { op: "noop", result: null },
      );
    }
  }
  async function status() {
    const stored = (await serverStore.get(stateKey)) as {
      total?: string;
      pending?: unknown;
    } | null;
    const total = BigInt(stored?.total ?? "0");
    const withdrawn = await readWithdrawnUnits(policy);
    const requested = await serverStore.get(counterKey);
    return {
      channel: policy.channel,
      rateUnitsPerMillisecond: (
        policy.rateUnitsPerMillisecond ?? USDC_UNITS_PER_MILLISECOND
      ).toString(),
      cumulativeUnits: total.toString(),
      settledUnits: withdrawn.toString(),
      capUnits: policy.capUnits.toString(),
      remainingUnits: (policy.capUnits > total
        ? policy.capUnits - total
        : 0n
      ).toString(),
      providerRequests: typeof requested === "number" ? requested : 0,
      providerRequestLimit: config.maxRequests,
      recoveryRequired: !!stored?.pending || !!(await serverStore.get(lockKey)),
    };
  }
  return { run, status };
}
