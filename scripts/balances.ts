import { Asset, Networks, rpc } from "@stellar/stellar-sdk";
import { USDC_ISSUER } from "../src/stellar/network.ts";
import { getChannelState } from "@stellar/mpp/channel/server";
const rpcUrl = process.env.STELLAR_RPC_URL,
  channel = process.env.STELLAR_CHANNEL_CONTRACT,
  funder = process.env.STELLAR_FUNDER,
  recipient = process.env.STELLAR_RECIPIENT;
if (!rpcUrl || !channel || !funder || !recipient)
  throw new Error("Configure public RPC and channel participants");
const server = new rpc.Server(rpcUrl);
if ((await server.getNetwork()).passphrase !== Networks.PUBLIC)
  throw new Error("Expected Mainnet");
const asset = new Asset("USDC", USDC_ISSUER);
const [funderBalance, recipientBalance, state] = await Promise.all([
  server.getTrustline(funder, asset),
  server.getTrustline(recipient, asset),
  getChannelState({ channel, rpcUrl, network: "stellar:pubnet" }),
]);
console.log(
  JSON.stringify(
    {
      network: "stellar:pubnet",
      channel,
      funder,
      recipient,
      funderBalanceUnits: funderBalance.balance().toString(),
      funderTrustlineLimitUnits: funderBalance.limit().toString(),
      recipientBalanceUnits: recipientBalance.balance().toString(),
      recipientTrustlineLimitUnits: recipientBalance.limit().toString(),
      channelBalanceUnits: state.balance.toString(),
      closedAtLedger: state.closeEffectiveAtLedger,
      observedLedger: state.currentLedger,
    },
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  ),
);
