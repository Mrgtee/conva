import { createHmac, randomBytes } from "node:crypto";
import {
  Asset,
  Contract,
  Keypair,
  Networks,
  rpc,
  StrKey,
  Transaction,
  TransactionBuilder,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { Store } from "mppx";
import { getChannelState } from "@stellar/mpp/channel/server";
import { accessKey, readAccess, type Org } from "./access.ts";
import {
  inspectFundedChannel,
  readWithdrawnUnits,
  USDC_SAC,
  USDC_ISSUER,
} from "./network.ts";
import { openOrganisationChannel } from "./transactions.ts";

import {
  MAX_ORGANISATION_DEPOSIT,
  parseOrganisationDeposit,
} from "../domain/organisation-funding.ts";

export const ORG_DEPOSIT = MAX_ORGANISATION_DEPOSIT;
export const ORG_RATE = 400n; // 0.04 USDC per generated second
export const ORG_REFUND_LEDGERS = 17280;
export const ORG_OPEN_MAX_FEE = 2000000n; // 0.20 XLM, includes Soroban resource fee
const MAX_EXIT_FEE = 1000000n; // 0.10 XLM

export function organisationCommitment(secret: string, nonce: string) {
  if (secret.length < 32 || !/^[a-f0-9]{64}$/.test(nonce))
    throw new Error("Invalid commitment configuration");
  return Keypair.fromRawEd25519Seed(
    createHmac("sha256", secret)
      .update("conva:organisation:commitment:v1:" + nonce)
      .digest(),
  );
}
type Config = {
  store: Store.AtomicStore;
  server: rpc.Server;
  rpcUrl: string;
  recipient: string;
  secret: string;
  founderChannel?: string;
  providerLimit?: number;
};
async function org(config: Config, token: string) {
  const value = await readAccess(config.store, token);
  if (!value || value.kind !== "organisation")
    throw new Error("Organisation access required");
  return value;
}
function publicPlan(record: Org) {
  return {
    status: record.status,
    label: record.label,
    funder: record.funder,
    commitmentKey: record.commitmentKey,
    channel: record.channel,
    capUnits: record.capUnits ?? ORG_DEPOSIT.toString(),
    feeStroops: record.feeStroops,
    hash: record.transactionHash,
    xdr: record.status === "prepared" ? record.transactionXdr : undefined,
    expires: record.transactionExpires,
    recipient: undefined,
    rateUnitsPerMillisecond: ORG_RATE.toString(),
    refundWaitingLedgers: ORG_REFUND_LEDGERS,
  };
}
export async function getOrganisation(config: Config, token: string) {
  return {
    ...publicPlan(await org(config, token)),
    recipient: config.recipient,
    currency: USDC_SAC,
    network: Networks.PUBLIC,
  };
}
export async function prepareOrganisation(
  config: Config,
  token: string,
  funder: string,
  deposit: unknown = "1",
) {
  const current = await org(config, token);
  if (config.founderChannel && config.providerLimit !== undefined) {
    const baseline = Number(
      (await config.store.get("conva:live:count:" + config.founderChannel)) ??
        0,
    );
    const used = Number((await config.store.get("conva:provider:global")) ?? 0);
    if (Math.max(baseline, used) >= config.providerLimit)
      throw new Error(
        "Provider budget exhausted; no funding transaction prepared",
      );
  }
  if (
    current.status !== "invited" &&
    !(
      current.status === "prepared" &&
      (current.transactionExpires ?? 0) < Date.now() / 1000
    )
  )
    return getOrganisation(config, token);
  if (current.funder && current.funder !== funder)
    throw new Error("Use the registered funding wallet");
  if (!StrKey.isValidEd25519PublicKey(funder) || funder === config.recipient)
    throw new Error("Choose a separate funded Stellar wallet");
  if ((await config.server.getNetwork()).passphrase !== Networks.PUBLIC)
    throw new Error("Wrong network");
  const nonce = randomBytes(32).toString("hex");
  const commitment = organisationCommitment(config.secret, nonce);
  const recipientLine = await config.server.getTrustline(
    config.recipient,
    new Asset("USDC", USDC_ISSUER),
  );
  if (
    !(recipientLine.flags() & 1) ||
    BigInt(recipientLine.limit().toString()) -
      BigInt(recipientLine.balance().toString()) <
      ORG_DEPOSIT * 5n
  )
    throw new Error(
      "Recipient trustline cannot accept the authorised pilot channels",
    );
  const depositUnits = parseOrganisationDeposit(deposit);
  const funderLine = await config.server.getTrustline(
    funder,
    new Asset("USDC", USDC_ISSUER),
  );
  if (
    !(funderLine.flags() & 1) ||
    BigInt(funderLine.balance().toString()) < depositUnits
  )
    throw new Error("Funding wallet has insufficient authorised USDC");
  const account = await config.server.getAccount(funder);
  const feeStats = await config.server.getFeeStats();
  const fee = BigInt(feeStats.sorobanInclusionFee.p95);
  if (fee > ORG_OPEN_MAX_FEE)
    throw new Error("Network fee exceeds the pilot limit");
  const draft = new TransactionBuilder(account, {
    fee: (fee > 100n ? fee : 100n).toString(),
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(
      openOrganisationChannel({
        funder,
        recipient: config.recipient,
        commitmentKey: commitment.publicKey(),
        depositUnits,
        refundWaitLedgers: ORG_REFUND_LEDGERS,
      }),
    )
    .setTimeout(300)
    .build();
  const transaction = await config.server.prepareTransaction(draft);
  if (BigInt(transaction.fee) > ORG_OPEN_MAX_FEE)
    throw new Error("Network fee exceeds the pilot limit");
  const allocated = await config.store.update(
    "conva:org:funding-slots",
    (value) => {
      const owners = Array.isArray(value) ? (value as string[]) : [];
      const owner = accessKey(token);
      if (owners.includes(owner)) return { op: "noop", result: true };
      if (owners.length >= 5) return { op: "noop", result: false };
      return { op: "set", value: [...owners, owner], result: true };
    },
  );
  if (!allocated) throw new Error("Organisation pilot capacity reached");
  const prepared: Org = {
    ...current,
    status: "prepared",
    funder,
    commitmentKey: commitment.publicKey(),
    nonce,
    capUnits: depositUnits.toString(),
    transactionHash: transaction.hash().toString("hex"),
    transactionXdr: transaction.toXDR(),
    feeStroops: transaction.fee,
    transactionExpires: Number(transaction.timeBounds?.maxTime),
  };
  const saved = await config.store.update(accessKey(token), (previous) => {
    const p = previous as Org | null;
    return p?.kind === "organisation" &&
      p.status === current.status &&
      p.transactionHash === current.transactionHash
      ? { op: "set", value: prepared, result: true }
      : { op: "noop", result: false };
  });
  if (!saved) throw new Error("Another wallet setup was prepared");
  return {
    ...publicPlan(prepared),
    recipient: config.recipient,
    currency: USDC_SAC,
    network: Networks.PUBLIC,
  };
}
export function verifySignedOrganisation(record: Org, signedXdr: string) {
  if (
    record.status !== "prepared" ||
    !record.transactionHash ||
    !record.funder ||
    !record.transactionExpires ||
    record.transactionExpires <= Date.now() / 1000
  )
    throw new Error("Funding plan expired");
  const tx = TransactionBuilder.fromXDR(signedXdr, Networks.PUBLIC);
  if (
    !(tx instanceof Transaction) ||
    tx.hash().toString("hex") !== record.transactionHash ||
    tx.source !== record.funder ||
    tx.fee !== record.feeStroops ||
    Number(tx.timeBounds?.maxTime) !== record.transactionExpires ||
    tx.operations.length !== 1 ||
    tx.signatures.length !== 1 ||
    !Keypair.fromPublicKey(record.funder).verify(
      tx.hash(),
      tx.signatures[0].signature(),
    )
  )
    throw new Error(
      "Wallet did not sign the exact approved funding transaction",
    );
  return tx;
}
export async function submitOrganisation(
  config: Config,
  token: string,
  signedXdr: string,
) {
  const current = await org(config, token);
  if (current.status === "submitted" || current.status === "active")
    return confirmOrganisation(config, token);
  const tx = verifySignedOrganisation(current, signedXdr);
  const reserved = await config.store.update(accessKey(token), (previous) => {
    const p = previous as Org | null;
    return p?.kind === "organisation" &&
      p.status === "prepared" &&
      p.transactionHash === current.transactionHash
      ? {
          op: "set",
          value: { ...p, status: "submitted", transactionXdr: undefined },
          result: true,
        }
      : { op: "noop", result: false };
  });
  if (!reserved) throw new Error("Funding submission already claimed");
  // One signed transaction, submitted once. A timeout requires status reconciliation.
  await config.server.sendTransaction(tx);
  return confirmOrganisation(config, token);
}
export async function confirmOrganisation(config: Config, token: string) {
  const current = await org(config, token);
  if (
    current.status === "active" ||
    current.status !== "submitted" ||
    !current.transactionHash ||
    !current.funder ||
    !current.commitmentKey ||
    !current.capUnits
  )
    return getOrganisation(config, token);
  const result = await config.server.getTransaction(current.transactionHash);
  if (
    result.status !== rpc.Api.GetTransactionStatus.SUCCESS ||
    !result.returnValue
  )
    return {
      ...publicPlan(current),
      chainStatus: result.status,
      recipient: config.recipient,
    };
  const channel = String(scValToNative(result.returnValue));
  if (!StrKey.isValidContract(channel))
    throw new Error("Invalid confirmed contract");
  const policy = {
    channel,
    funder: current.funder,
    recipient: config.recipient,
    commitmentKey: current.commitmentKey,
    rpcUrl: config.rpcUrl,
    capUnits: BigInt(current.capUnits),
    rateUnitsPerMillisecond: ORG_RATE,
  };
  await inspectFundedChannel(policy);
  if ((await readWithdrawnUnits(policy)) !== 0n)
    throw new Error("New channel unexpectedly contains prior settlement");
  const recognized = await config.store.update(
    "conva:org:channel:" + channel,
    (old) =>
      old === accessKey(token)
        ? { op: "noop", result: true }
        : old
          ? { op: "noop", result: false }
          : { op: "set", value: accessKey(token), result: true },
  );
  if (!recognized) throw new Error("Channel already registered");
  await config.store.put("conva:hosted:ready:" + channel, true);
  await config.store.update("conva:org:channels", (old) => {
    const channels = Array.isArray(old) ? (old as string[]) : [];
    return channels.includes(channel)
      ? { op: "noop", result: null }
      : { op: "set", value: [...channels, channel], result: null };
  });
  await config.store.update(accessKey(token), (previous) => {
    const p = previous as Org | null;
    return p?.status === "submitted" &&
      p.transactionHash === current.transactionHash
      ? {
          op: "set",
          value: {
            ...p,
            status: "active",
            channel,
            expiresAt: Date.now() + 30 * 86400000,
          },
          result: null,
        }
      : { op: "noop", result: null };
  });
  return getOrganisation(config, token);
}

// Closing and refund use the original funder's wallet; no wallet private key is held by Conva.
type ExitMethod = "close_start" | "refund";
type ExitPlan = {
  method: ExitMethod;
  status: "prepared" | "submitted";
  funder: string;
  transactionHash: string;
  transactionXdr?: string;
  transactionExpires: number;
  feeStroops: string;
};
const exitKey = (channel: string) => "conva:org:exit:" + channel;
async function activeOrg(config: Config, token: string) {
  const r = await org(config, token);
  if (
    r.status !== "active" ||
    !r.channel ||
    !r.funder ||
    !r.commitmentKey ||
    !r.capUnits
  )
    throw new Error("Active organisation required");
  return r as Org & {
    channel: string;
    funder: string;
    commitmentKey: string;
    capUnits: string;
  };
}
async function chainLifecycle(
  config: Config,
  r: Org & {
    channel: string;
    funder: string;
    commitmentKey: string;
    capUnits: string;
  },
) {
  const policy = {
    channel: r.channel,
    funder: r.funder,
    recipient: config.recipient,
    commitmentKey: r.commitmentKey,
    rpcUrl: config.rpcUrl,
    capUnits: BigInt(r.capUnits),
    rateUnitsPerMillisecond: ORG_RATE,
  };
  const withdrawn = await readWithdrawnUnits(policy); // validates pinned executable
  const chain = await getChannelState({
    channel: r.channel,
    rpcUrl: config.rpcUrl,
    network: "stellar:pubnet",
  });
  if (
    chain.from !== r.funder ||
    chain.to !== config.recipient ||
    chain.token !== USDC_SAC
  )
    throw new Error("Channel identity changed");
  const state = (await config.store.get("conva:state:" + r.channel)) as {
    total?: string;
    pending?: unknown;
  } | null;
  const total = BigInt(state?.total ?? "0");
  if (
    state?.pending ||
    (await config.store.get("conva:live:lock:" + r.channel))
  )
    throw new Error("Wait for payment reconciliation");
  return { chain, withdrawn, total };
}
export async function prepareExit(
  config: Config,
  token: string,
  method: ExitMethod,
) {
  const r = await activeOrg(config, token);
  const key = exitKey(r.channel);
  const previous = (await config.store.get(key)) as ExitPlan | null;
  if (previous?.status === "submitted") return confirmExit(config, token);
  if (
    previous?.status === "prepared" &&
    previous.transactionExpires > Date.now() / 1000
  )
    return { ...previous, network: Networks.PUBLIC };
  const { chain, withdrawn, total } = await chainLifecycle(config, r);
  if (method === "close_start" && chain.closeEffectiveAtLedger !== null)
    throw new Error("Channel closing already started");
  if (
    method === "refund" &&
    (chain.closeEffectiveAtLedger === null || withdrawn < total)
  )
    throw new Error(
      "Close the channel and settle the latest voucher before refunding",
    );
  const account = await config.server.getAccount(r.funder);
  const fees = await config.server.getFeeStats();
  const fee = BigInt(fees.sorobanInclusionFee.p95);
  if (fee > MAX_EXIT_FEE) throw new Error("Network fee exceeds cap");
  const tx = await config.server.prepareTransaction(
    new TransactionBuilder(account, {
      fee: (fee > 100n ? fee : 100n).toString(),
      networkPassphrase: Networks.PUBLIC,
    })
      .addOperation(new Contract(r.channel).call(method))
      .setTimeout(300)
      .build(),
  );
  if (BigInt(tx.fee) > MAX_EXIT_FEE) throw new Error("Network fee exceeds cap");
  const plan: ExitPlan = {
    method,
    status: "prepared",
    funder: r.funder,
    transactionHash: tx.hash().toString("hex"),
    transactionXdr: tx.toXDR(),
    transactionExpires: Number(tx.timeBounds?.maxTime),
    feeStroops: tx.fee,
  };
  const claimed = await config.store.update(key, (v) => {
    const p = v as ExitPlan | null;
    return !p ||
      (p.status === "prepared" && p.transactionExpires <= Date.now() / 1000)
      ? { op: "set", value: plan, result: true }
      : { op: "noop", result: false };
  });
  if (!claimed) throw new Error("Another lifecycle action already prepared");
  return { ...plan, network: Networks.PUBLIC };
}
export async function submitExit(
  config: Config,
  token: string,
  signedXdr: string,
) {
  const r = await activeOrg(config, token),
    key = exitKey(r.channel);
  const plan = (await config.store.get(key)) as ExitPlan | null;
  if (!plan) throw new Error("Prepare a lifecycle action first");
  if (plan.status === "submitted") return confirmExit(config, token);
  const tx = verifySignedOrganisation(
    { kind: "organisation", label: r.label, expiresAt: r.expiresAt, ...plan },
    signedXdr,
  );
  const { withdrawn, total } = await chainLifecycle(config, r);
  if (plan.method === "refund" && withdrawn < total)
    throw new Error("Payment settlement required before refund");
  const claimed = await config.store.update(key, (v) => {
    const p = v as ExitPlan | null;
    return p?.status === "prepared" &&
      p.transactionHash === plan.transactionHash
      ? {
          op: "set",
          value: { ...p, status: "submitted", transactionXdr: undefined },
          result: true,
        }
      : { op: "noop", result: false };
  });
  if (!claimed) throw new Error("Submission already claimed");
  await config.server.sendTransaction(tx);
  return confirmExit(config, token);
}
export async function confirmExit(config: Config, token: string) {
  const r = await activeOrg(config, token),
    key = exitKey(r.channel);
  const plan = (await config.store.get(key)) as ExitPlan | null;
  if (!plan || plan.status === "prepared")
    return { ...plan, network: Networks.PUBLIC };
  const result = await config.server.getTransaction(plan.transactionHash);
  if (
    result.status === rpc.Api.GetTransactionStatus.SUCCESS ||
    result.status === rpc.Api.GetTransactionStatus.FAILED
  ) {
    await config.store.update(key, (v) => {
      const p = v as ExitPlan | null;
      return p?.transactionHash === plan.transactionHash
        ? { op: "delete", result: null }
        : { op: "noop", result: null };
    });
  }
  return {
    method: plan.method,
    status:
      result.status === rpc.Api.GetTransactionStatus.SUCCESS
        ? "confirmed"
        : result.status === rpc.Api.GetTransactionStatus.FAILED
          ? "failed"
          : "submitted",
    hash: plan.transactionHash,
    chainStatus: result.status,
  };
}
