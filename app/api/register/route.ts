import { organisationsEnabled, orgConfig } from "../../../src/api/hosted.ts";
import {
  createRegistrationChallenge,
  registerWallet,
  RegistrationError,
} from "../../../src/stellar/registration.ts";
export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
function enabled() {
  return (
    organisationsEnabled() &&
    process.env.CONVA_SELF_SERVICE_ENABLED === "1" &&
    process.env.VERCEL_ENV !== "preview"
  );
}
export async function GET() {
  return reply({ enabled: enabled() });
}
export async function POST(req: Request) {
  if (!enabled()) return reply({ error: "Self-service pilot is closed" }, 503);
  if (!req.body || Number(req.headers.get("content-length") ?? 0) > 4096)
    return reply({ error: "Invalid request" }, 400);
  try {
    const reader = req.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.length;
        if (size > 4096) {
          await reader.cancel();
          return reply({ error: "Request too large" }, 413);
        }
        chunks.push(item.value);
      }
    } finally {
      reader.releaseLock();
    }
    let data;
    try {
      data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return reply({ error: "Invalid registration request" }, 400);
    }
    if (!data || typeof data !== "object")
      return reply({ error: "Invalid registration request" }, 400);
    const config = orgConfig();
    if (
      data.action === "challenge" &&
      typeof data.wallet === "string" &&
      typeof data.label === "string"
    )
      return reply(
        createRegistrationChallenge(config.secret, data.wallet, data.label),
      );
    if (
      data.action === "register" &&
      typeof data.challenge === "string" &&
      typeof data.signature === "string"
    )
      return reply(
        await registerWallet(config, data.challenge, data.signature),
      );
    return reply({ error: "Invalid registration request" }, 400);
  } catch (error) {
    if (error instanceof RegistrationError)
      return reply({ error: error.message }, error.status);
    return reply(
      {
        error:
          "Registration service temporarily unavailable. Try again to recover your code; no payment was submitted.",
      },
      503,
    );
  }
}
