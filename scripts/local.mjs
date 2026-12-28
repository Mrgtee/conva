import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
const defaultWalletConfig = join(homedir(), ".conva-wallet.env");
const walletConfig =
  process.env.CONVA_WALLET_ENV ||
  (existsSync(defaultWalletConfig)
    ? defaultWalletConfig
    : join(homedir(), ".conva-demo.env"));
const children = [
  spawn(
    process.execPath,
    [
      "--env-file-if-exists=.env",
      "--env-file-if-exists=" + walletConfig,
      "--experimental-strip-types",
      "scripts/api.ts",
    ],
    {
      stdio: "inherit",
      env: process.env,
    },
  ),
  spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3000",
    ],
    { stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } },
  ),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
for (const child of children) {
  child.on("error", () => stop(1));
  child.on("exit", (code) => stop(code ?? 0));
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
console.log("Conva: http://127.0.0.1:3000 | Local API: http://127.0.0.1:3001");
