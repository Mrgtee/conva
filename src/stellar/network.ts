import {
  Address,
  Asset,
  Networks,
  StrKey,
  xdr,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { getChannelState } from "@stellar/mpp/channel/server";
import { STELLAR_NETWORK } from "../domain/pricing.ts";
import { CHANNEL_WASM_SHA256 } from "./contract-pin.ts";

// Official Stellar agentic-payments guide lists this native USDC issuer.
// Derive the SAC instead of using the malformed constant in @stellar/mpp 0.7.1.
export const USDC_ISSUER =
  "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const USDC_SAC = new Asset("USDC", USDC_ISSUER).contractId(
  Networks.PUBLIC,
);
export type ChannelPolicy = {
  channel: string;
  funder: string;
  recipient: string;
  commitmentKey: string;
  rpcUrl: string;
  capUnits: bigint;
  rateUnitsPerMillisecond?: bigint;
};

export function validatePolicy(policy: ChannelPolicy): void {
  if (
    !StrKey.isValidContract(policy.channel) ||
    !StrKey.isValidEd25519PublicKey(policy.funder) ||
    !StrKey.isValidEd25519PublicKey(policy.recipient) ||
    !StrKey.isValidEd25519PublicKey(policy.commitmentKey)
  )
    throw new Error("Invalid public channel or account identifier");
  if (
    policy.funder === policy.recipient ||
    policy.funder === policy.commitmentKey ||
    policy.recipient === policy.commitmentKey
  )
    throw new Error("Use separate funder, recipient and commitment keys");
  if (
    policy.rateUnitsPerMillisecond !== undefined &&
    (policy.rateUnitsPerMillisecond < 1n ||
      policy.rateUnitsPerMillisecond > 400n)
  )
    throw new Error("Invalid metered rate");
  if (policy.capUnits <= 0n) throw new Error("Explicit positive cap required");
  if (new URL(policy.rpcUrl).protocol !== "https:")
    throw new Error("HTTPS RPC required");
}

export async function inspectFundedChannel(policy: ChannelPolicy) {
  validatePolicy(policy);
  const server = new rpc.Server(policy.rpcUrl);
  const network = await server.getNetwork();
  if (network.passphrase !== Networks.PUBLIC)
    throw new Error("RPC network mismatch");
  const instanceKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(policy.channel).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const instanceResponse = await server.getLedgerEntries(instanceKey);
  const instance = instanceResponse.entries[0]?.val
    .contractData()
    .val()
    .instance();
  if (
    !instance ||
    instance.executable().switch().name !== "contractExecutableWasm" ||
    instance.executable().wasmHash().toString("hex") !== CHANNEL_WASM_SHA256
  )
    throw new Error("Channel WASM does not match the pinned source build");
  const storedKey = instance
    .storage()
    ?.find((entry) => {
      const k = entry.key();
      return (
        k.switch().name === "scvVec" &&
        k.vec()?.length === 1 &&
        k.vec()?.[0].switch().name === "scvSymbol" &&
        k.vec()?.[0].sym().toString() === "CommitmentKey"
      );
    })
    ?.val();
  if (
    !storedKey ||
    storedKey.switch().name !== "scvBytes" ||
    !Buffer.from(storedKey.bytes()).equals(
      StrKey.decodeEd25519PublicKey(policy.commitmentKey),
    )
  )
    throw new Error("Channel commitment key mismatch");
  const state = await getChannelState({
    channel: policy.channel,
    rpcUrl: policy.rpcUrl,
    network: STELLAR_NETWORK,
  });
  const settled = policy.rateUnitsPerMillisecond
    ? await readWithdrawnUnits(policy)
    : 0n;
  if (
    state.token !== USDC_SAC ||
    state.from !== policy.funder ||
    state.to !== policy.recipient ||
    state.closeEffectiveAtLedger !== null ||
    state.refundWaitingPeriod < 720 ||
    state.balance + settled < policy.capUnits
  )
    throw new Error(
      "Channel does not match the approved funding, currency, recipient or lifecycle policy",
    );
  return state;
}

/** Read cumulative amount already withdrawn by the pinned, verified channel. */
export async function readWithdrawnUnits(
  policy: ChannelPolicy,
): Promise<bigint> {
  validatePolicy(policy);
  const server = new rpc.Server(policy.rpcUrl);
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(policy.channel).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const instance = (await server.getLedgerEntries(key)).entries[0]?.val
    .contractData()
    .val()
    .instance();
  if (
    !instance ||
    instance.executable().switch().name !== "contractExecutableWasm" ||
    instance.executable().wasmHash().toString("hex") !== CHANNEL_WASM_SHA256
  )
    throw new Error("Unknown channel code");
  const value = instance
    .storage()
    ?.find((entry) => {
      const k = entry.key();
      return (
        k.switch().name === "scvVec" &&
        k.vec()?.length === 1 &&
        k.vec()?.[0].switch().name === "scvSymbol" &&
        k.vec()?.[0].sym().toString() === "WithdrawnAmount"
      );
    })
    ?.val();
  if (!value) return 0n;
  const amount = scValToNative(value);
  if (typeof amount !== "bigint" || amount < 0n)
    throw new Error("Invalid withdrawn amount");
  return amount;
}
