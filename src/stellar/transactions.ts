import {
  MIN_ORGANISATION_DEPOSIT,
  MAX_ORGANISATION_DEPOSIT,
} from "../domain/organisation-funding.ts";
import { createHash, randomBytes } from "node:crypto";
import {
  Address,
  Asset,
  Contract,
  Networks,
  Operation,
  StrKey,
  nativeToScVal,
  type xdr,
} from "@stellar/stellar-sdk";
import { USDC_ISSUER, USDC_SAC } from "./network.ts";
import { CHANNEL_WASM_SHA256 } from "./contract-pin.ts";
export { CHANNEL_WASM_SHA256 } from "./contract-pin.ts";
export function uploadChannel(wasm: Buffer) {
  if (createHash("sha256").update(wasm).digest("hex") !== CHANNEL_WASM_SHA256)
    throw new Error("Unrecognized channel WASM");
  return Operation.uploadContractWasm({ wasm });
}
type OpenChannelParams = {
  funder: string;
  recipient: string;
  commitmentKey: string;
  depositUnits: bigint;
  refundWaitLedgers: number;
  salt?: Buffer;
};
export function openChannel(params: OpenChannelParams): xdr.Operation {
  return buildChannel(params, 1000000n);
}
export function openOrganisationChannel(
  params: OpenChannelParams,
): xdr.Operation {
  if (params.depositUnits < MIN_ORGANISATION_DEPOSIT)
    throw new Error("Organisation pilot deposit must be at least 0.50 USDC");
  return buildChannel(params, MAX_ORGANISATION_DEPOSIT);
}
function buildChannel(
  params: OpenChannelParams,
  maximum: bigint,
): xdr.Operation {
  const {
    funder,
    recipient,
    commitmentKey,
    depositUnits,
    refundWaitLedgers,
    salt = randomBytes(32),
  } = params;
  if (
    ![funder, recipient, commitmentKey].every(StrKey.isValidEd25519PublicKey) ||
    new Set([funder, recipient, commitmentKey]).size !== 3
  )
    throw new Error("Separate valid public keys required");
  if (depositUnits <= 0n || depositUnits > maximum)
    throw new Error(
      maximum === 1000000n
        ? "Operator channel deposit must not exceed 0.10 USDC"
        : "Organisation pilot deposit must not exceed 1 USDC",
    );
  if (
    !Number.isSafeInteger(refundWaitLedgers) ||
    refundWaitLedgers < 720 ||
    refundWaitLedgers > 17280
  )
    throw new Error("Refund wait outside channel policy");
  if (salt.length !== 32) throw new Error("Invalid salt");
  return Operation.createCustomContract({
    address: new Address(funder),
    wasmHash: Buffer.from(CHANNEL_WASM_SHA256, "hex"),
    salt,
    constructorArgs: [
      new Address(USDC_SAC).toScVal(),
      new Address(funder).toScVal(),
      nativeToScVal(StrKey.decodeEd25519PublicKey(commitmentKey), {
        type: "bytes",
      }),
      new Address(recipient).toScVal(),
      nativeToScVal(depositUnits, { type: "i128" }),
      nativeToScVal(refundWaitLedgers, { type: "u32" }),
    ],
  });
}
function channelSettlement(
  method: "close" | "settle",
  channel: string,
  cumulativeUnits: bigint,
  signature: string,
  maxAmount = 1000000n,
): xdr.Operation {
  if (
    !StrKey.isValidContract(channel) ||
    cumulativeUnits < 0n ||
    cumulativeUnits > maxAmount ||
    !/^[a-fA-F0-9]{128}$/.test(signature)
  )
    throw new Error("Invalid closure parameters");
  return new Contract(channel).call(
    method,
    nativeToScVal(cumulativeUnits, { type: "i128" }),
    nativeToScVal(Buffer.from(signature, "hex"), { type: "bytes" }),
  );
}
export function closeChannel(
  channel: string,
  cumulativeUnits: bigint,
  signature: string,
) {
  return channelSettlement("close", channel, cumulativeUnits, signature);
}
export function settleChannel(
  channel: string,
  cumulativeUnits: bigint,
  signature: string,
) {
  return channelSettlement("settle", channel, cumulativeUnits, signature);
}
export function usdcTrustline() {
  return Operation.changeTrust({
    asset: new Asset("USDC", USDC_ISSUER),
    limit: "1.0000000",
  });
}
export const PUBLIC_NETWORK = Networks.PUBLIC;

export function settleOrganisationChannel(
  channel: string,
  cumulativeUnits: bigint,
  signature: string,
) {
  return channelSettlement(
    "settle",
    channel,
    cumulativeUnits,
    signature,
    10000000n,
  );
}
