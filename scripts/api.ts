import { buildApi, type ApiConfig } from "../src/api/server.ts";
function env(k: string) {
  const v = process.env[k];
  if (!v) throw new Error("Missing " + k);
  return v;
}
const config: ApiConfig = {
  operatorToken: process.env.CONVA_OPERATOR_TOKEN,
  deepgramKey: process.env.DEEPGRAM_API_KEY,
  allowedOrigin: process.env.CONVA_ALLOWED_ORIGIN ?? "http://127.0.0.1:3000",
};
if (
  process.env.CONVA_ENABLE_MAINNET_DEMO === "1" ||
  process.env.CONVA_ENABLE_LIVE_SIGNSTREAM === "1"
)
  config.payment = {
    policy: {
      channel: env("STELLAR_CHANNEL_CONTRACT"),
      funder: env("STELLAR_FUNDER"),
      recipient: env("STELLAR_RECIPIENT"),
      commitmentKey: env("STELLAR_COMMITMENT_PUBLIC_KEY"),
      rpcUrl: env("STELLAR_RPC_URL"),
      capUnits: BigInt(
        process.env.CONVA_SESSION_CAP_UNITS || env("STELLAR_DEPOSIT_UNITS"),
      ),
    },
    secret: env("MPP_SECRET_KEY"),
    database: env("CONVA_DATA_DB"),
  };
if (process.env.CONVA_ENABLE_LIVE_SIGNSTREAM === "1")
  config.live = {
    publishableKey: env("SIGNSTREAM_PUBLISHABLE_KEY"),
    secretKey: env("SIGNSTREAM_SECRET_KEY"),
    commitmentSecret: env("STELLAR_COMMITMENT_SECRET"),
    clientDatabase: env("CONVA_CLIENT_DB"),
    maxRequests: Number(process.env.CONVA_LIVE_MAX_REQUESTS ?? 10),
  };
const app = await buildApi(config);
await app.listen({
  host: "127.0.0.1",
  port: Number(process.env.CONVA_API_PORT ?? 3001),
});
console.log(
  "Conva API listening locally; Mainnet enabled: " + !!config.payment,
);
