import { Credential, type Store } from "mppx";
import { Mppx } from "mppx/server";
import { stellar } from "@stellar/mpp/channel/server";
import {
  formatUsdc,
  quoteSupportedSegment,
  STELLAR_NETWORK,
} from "../domain/pricing.ts";
import { type ChannelPolicy, USDC_SAC, validatePolicy } from "./network.ts";

export type PreparedSegment = {
  id: string;
  clipId: string;
  version: string;
} & (
  { pricingMode: "metered"; durationMs: number } | { pricingMode: "fixed-demo" }
);
export const FIXED_DEMO_UNITS = 10000n;
type Accepted = {
  segment: PreparedSegment;
  amount: string;
  signature: string;
  receipt: string | null;
};
type State = {
  total: string;
  pending: null | {
    segment: PreparedSegment;
    amount: string;
    signature: string;
  };
  accepted: Record<string, Accepted>;
};
const emptyState = (): State => ({ total: "0", pending: null, accepted: {} });

/** A single operator-controlled channel. No close credential or automatic spend is enabled here. */
export function createProvider(
  policy: ChannelPolicy,
  store: Store.AtomicStore,
  secret: string,
) {
  validatePolicy(policy);
  if (secret.length < 32)
    throw new Error("MPP secret must be at least 32 characters");
  const mpp = Mppx.create({
    secretKey: secret,
    methods: [
      stellar.channel({
        channel: policy.channel,
        commitmentKey: policy.commitmentKey,
        currency: USDC_SAC,
        recipient: policy.recipient,
        network: STELLAR_NETWORK,
        rpcUrl: policy.rpcUrl,
        store,
      }),
    ],
  });
  const stateKey = `conva:state:${policy.channel}`;
  let lock = Promise.resolve();
  const bad = (status: number, error: string) =>
    Response.json({ error }, { status });
  async function serve(
    request: Request,
    segment: PreparedSegment,
  ): Promise<Response> {
    // This must be called only with an immutable, prepared, available segment.
    if (
      !/^[a-zA-Z0-9_-]{1,128}$/.test(segment.id) ||
      !segment.clipId ||
      !segment.version ||
      (segment.pricingMode !== "fixed-demo" &&
        (segment.pricingMode !== "metered" || segment.durationMs <= 0))
    )
      return bad(400, "Invalid prepared segment");
    const state = ((await store.get(stateKey)) as State | null) ?? emptyState();
    if (state.pending)
      return bad(409, "Recovery required; no additional vouchers accepted");
    const accepted = Object.hasOwn(state.accepted, segment.id)
      ? state.accepted[segment.id]
      : undefined;
    if (accepted) {
      if (JSON.stringify(accepted.segment) !== JSON.stringify(segment))
        return bad(409, "Segment identity changed");
      return Response.json({
        segment: accepted.segment,
        cumulativeUnits: accepted.amount,
        receipt: accepted.receipt,
        recovered: true,
      });
    }
    let quote;
    try {
      if (segment.pricingMode === "fixed-demo") {
        const nextCumulativeUnits = BigInt(state.total) + FIXED_DEMO_UNITS;
        if (nextCumulativeUnits > policy.capUnits)
          throw new Error("Budget exceeded");
        quote = { units: FIXED_DEMO_UNITS, nextCumulativeUnits };
      } else
        quote = quoteSupportedSegment(
          segment.durationMs,
          BigInt(state.total),
          policy.capUnits,
          true,
        );
    } catch {
      return bad(409, "Budget exhausted or invalid quote");
    }
    const handle = mpp.channel({
      amount: formatUsdc(quote.units),
      externalId: segment.id,
      description:
        segment.pricingMode === "fixed-demo"
          ? `Conva founder-only developer fixture ${segment.id}`
          : `Conva signed segment ${segment.id}`,
    });
    const header = request.headers.get("authorization");
    if (!header) {
      const result = await handle(request);
      if (result.status !== 402) return bad(500, "Expected payment challenge");
      return result.challenge;
    }
    let credential: ReturnType<typeof Credential.deserialize>;
    try {
      credential = Credential.deserialize(header);
    } catch {
      return bad(401, "Invalid payment credential");
    }
    const proof = credential.payload as {
      action?: unknown;
      amount?: unknown;
      signature?: unknown;
    } | null;
    const challengeRequest = credential.challenge.request as {
      amount?: unknown;
      channel?: unknown;
      externalId?: unknown;
      methodDetails?: { network?: unknown; cumulativeAmount?: unknown };
    };
    if (
      !proof ||
      proof.action !== "voucher" ||
      typeof proof.amount !== "string" ||
      proof.amount !== quote.nextCumulativeUnits.toString() ||
      typeof proof.signature !== "string" ||
      !/^[a-f0-9]{128}$/i.test(proof.signature) ||
      challengeRequest.externalId !== segment.id ||
      challengeRequest.amount !== quote.units.toString() ||
      challengeRequest.channel !== policy.channel ||
      challengeRequest.methodDetails?.network !== STELLAR_NETWORK ||
      challengeRequest.methodDetails?.cumulativeAmount !== state.total
    )
      return bad(
        400,
        "Credential does not match current prepared quote or payment cap",
      );
    // Persist the exact candidate before invoking the SDK. Any interruption after
    // this point fails closed, rather than automatically issuing another charge.
    const candidate = {
      segment,
      amount: proof.amount,
      signature: proof.signature,
    };
    const claimed = await store.update(stateKey, (previous) => {
      const current = (previous as State | null) ?? emptyState();
      if (
        current.pending ||
        current.total !== state.total ||
        Object.hasOwn(current.accepted, segment.id)
      )
        return { op: "noop", result: false };
      return {
        op: "set",
        value: { ...current, pending: candidate },
        result: true,
      };
    });
    if (!claimed)
      return bad(409, "Channel changed; retry only after status check");
    let result: Awaited<ReturnType<typeof handle>>;
    try {
      result = await handle(request);
    } catch {
      return bad(409, "Payment status uncertain; recovery required");
    }
    if (result.status === 402) {
      // The SDK returned a rejection rather than a successful receipt. Restore
      // only when its exact cumulative record still matches our previous total.
      const sdk = (await store.get(
        `stellar:channel:cumulative:${policy.channel}`,
      )) as { amount?: string } | null;
      if ((sdk?.amount ?? "0") === state.total)
        await store.put(stateKey, { ...state, pending: null });
      return result.challenge;
    }
    const receiptResponse = result.withReceipt(
      Response.json({ segment, cumulativeUnits: candidate.amount }),
    );
    const receipt = receiptResponse.headers.get("payment-receipt");
    if (!receipt) return bad(409, "Receipt missing; recovery required");
    const finalized: State = {
      total: candidate.amount,
      pending: null,
      accepted: { ...state.accepted, [segment.id]: { ...candidate, receipt } },
    };
    await store.put(stateKey, finalized);
    return receiptResponse;
  }
  return {
    async serve(request: Request, segment: PreparedSegment): Promise<Response> {
      let resolve!: () => void;
      const previous = lock;
      lock = new Promise<void>((r) => {
        resolve = r;
      });
      await previous;
      try {
        return await serve(request, segment);
      } finally {
        resolve();
      }
    },
  };
}
