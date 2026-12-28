import { readFileSync, writeFileSync } from "node:fs";
import {
  Keypair,
  Networks,
  rpc,
  StrKey,
  Transaction,
  TransactionBuilder,
  scValToNative,
  type xdr,
} from "@stellar/stellar-sdk";
import {
  closeChannel,
  settleChannel,
  openChannel,
  uploadChannel,
  usdcTrustline,
  CHANNEL_WASM_SHA256,
} from "../src/stellar/transactions.ts";
import { USDC_SAC } from "../src/stellar/network.ts";
function env(key: string): string {
  const v = process.env[key]?.trim();
  if (!v) throw new Error(`Missing ${key}`);
  return v;
}
const rpcUrl = env("STELLAR_RPC_URL");
if (new URL(rpcUrl).protocol !== "https:")
  throw new Error("HTTPS Stellar RPC required");
const server = new rpc.Server(rpcUrl);
const mode = process.argv[2];
const file = process.argv[3];
if (!file)
  throw new Error(
    "Usage: mainnet.ts trustline|upload|open|settle|close|broadcast <private-plan.json> [approval-hash]",
  );
const funder = env("STELLAR_FUNDER"),
  recipient = env("STELLAR_RECIPIENT");
const commitmentKey = env("STELLAR_COMMITMENT_PUBLIC_KEY");
if (![funder, recipient, commitmentKey].every(StrKey.isValidEd25519PublicKey))
  throw new Error("Invalid public addresses");
if (new Set([funder, recipient, commitmentKey]).size !== 3)
  throw new Error("Dedicated separate keys required");
const net = await server.getNetwork();
if (net.passphrase !== Networks.PUBLIC)
  throw new Error("RPC is not on Stellar Mainnet");
const maxFee = BigInt(env("STELLAR_MAX_FEE_STROOPS"));
if (maxFee <= 0n) throw new Error("Positive explicit fee cap required");
type Plan = {
  network: "stellar:pubnet";
  action: string;
  source: string;
  parameters: Record<string, string>;
  hash: string;
  feeStroops: string;
  expires: number;
  xdr: string;
};
if (mode === "broadcast") {
  const plan = JSON.parse(readFileSync(file, "utf8")) as Plan;
  if (!process.argv[4] || process.argv[4] !== plan.hash)
    throw new Error("Require exact operator-approved transaction hash");
  if (plan.network !== "stellar:pubnet" || Date.now() / 1000 >= plan.expires)
    throw new Error("Plan expired or wrong network");
  const tx = TransactionBuilder.fromXDR(plan.xdr, Networks.PUBLIC);
  if (
    !(tx instanceof Transaction) ||
    tx.hash().toString("hex") !== plan.hash ||
    tx.source !== plan.source ||
    tx.fee !== plan.feeStroops ||
    Number(tx.timeBounds?.maxTime) !== plan.expires ||
    BigInt(tx.fee) > maxFee ||
    tx.operations.length !== 1
  )
    throw new Error("Transaction does not match signed-off plan");
  const secret =
    plan.source === funder
      ? env("STELLAR_FUNDER_SECRET")
      : plan.source === recipient
        ? env("STELLAR_RECIPIENT_SECRET")
        : null;
  if (!secret) throw new Error("Unexpected signer");
  const signer = Keypair.fromSecret(secret);
  if (signer.publicKey() !== plan.source)
    throw new Error("Signer does not match source");
  tx.sign(signer);
  const response = await server.sendTransaction(tx);
  if (response.status === "ERROR" || response.status === "TRY_AGAIN_LATER")
    throw new Error(
      `Submission not confirmed: ${response.status}; inspect hash ${plan.hash}; no automatic retry`,
    );
  const confirmed = await server.pollTransaction(response.hash, {
    attempts: 15,
  });
  if (confirmed.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error(
      `Confirmation ${confirmed.status}: ${response.hash}; no automatic retry`,
    );
  const result = {
    action: plan.action,
    network: plan.network,
    hash: response.hash,
    ledger: confirmed.ledger,
    returnValue: confirmed.returnValue
      ? String(scValToNative(confirmed.returnValue))
      : null,
  };
  console.log(JSON.stringify(result, null, 2));
} else {
  let source = funder,
    op: xdr.Operation,
    parameters: Record<string, string> = {};
  if (mode === "trustline") {
    source =
      process.env.STELLAR_TRUSTLINE_ACCOUNT === "recipient"
        ? recipient
        : funder;
    op = usdcTrustline();
    parameters = { asset: USDC_SAC, limit: "1 USDC" };
  } else if (mode === "upload") {
    op = uploadChannel(readFileSync("contracts/wasm/channel.wasm"));
    parameters = { wasmSHA256: CHANNEL_WASM_SHA256 };
  } else if (mode === "open") {
    const deposit = BigInt(env("STELLAR_DEPOSIT_UNITS"));
    const refundWait = Number(process.env.STELLAR_REFUND_WAIT_LEDGERS ?? 17280);
    op = openChannel({
      funder,
      recipient,
      commitmentKey,
      depositUnits: deposit,
      refundWaitLedgers: refundWait,
    });
    parameters = {
      funder,
      recipient,
      commitmentKey,
      token: USDC_SAC,
      depositUnits: deposit.toString(),
      refundWaitLedgers: String(refundWait),
      wasmSHA256: CHANNEL_WASM_SHA256,
    };
  } else if (mode === "close" || mode === "settle") {
    source = recipient;
    const channel = env("STELLAR_CHANNEL_CONTRACT"),
      amount = BigInt(env("STELLAR_CLOSE_AMOUNT_UNITS"));
    const signature = env("STELLAR_CLOSE_SIGNATURE");
    op =
      mode === "settle"
        ? settleChannel(channel, amount, signature)
        : closeChannel(channel, amount, signature);
    parameters = { channel, amountUnits: amount.toString(), recipient };
  } else throw new Error("Unknown operation");
  const acc = await server.getAccount(source);
  const feeStats = await server.getFeeStats();
  const fee = (
    mode === "trustline" ? feeStats.inclusionFee : feeStats.sorobanInclusionFee
  ).p95;
  const baseFee = BigInt(fee) < 100n ? "100" : fee;
  if (BigInt(baseFee) > maxFee)
    throw new Error("Current inclusion fee exceeds cap");
  const builder = new TransactionBuilder(acc, {
    fee: baseFee,
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(op)
    .setTimeout(300);
  const draft = builder.build();
  const tx =
    mode === "trustline" ? draft : await server.prepareTransaction(draft);
  if (BigInt(tx.fee) > maxFee)
    throw new Error(`Fee estimate ${tx.fee} exceeds configured cap ${maxFee}`);
  const plan: Plan = {
    network: "stellar:pubnet",
    action: mode,
    source,
    parameters,
    hash: tx.hash().toString("hex"),
    feeStroops: tx.fee,
    expires: Number(tx.timeBounds?.maxTime),
    xdr: tx.toXDR(),
  };
  writeFileSync(file, JSON.stringify(plan, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log(JSON.stringify({ ...plan, xdr: undefined }, null, 2));
  console.log("Unsigned only. Obtain specific approval before broadcast.");
}
