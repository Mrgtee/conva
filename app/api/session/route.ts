import { parseOrganisationDeposit } from "../../../src/domain/organisation-funding.ts";
import {
  hostedStores,
  resolveAccess,
  organisationsEnabled,
  orgConfig,
} from "../../../src/api/hosted.ts";
import {
  issueViewer,
  issueOrg,
  revokeInvite,
} from "../../../src/stellar/access.ts";
import {
  getOrganisation,
  prepareOrganisation,
  submitOrganisation,
  confirmOrganisation,
  prepareExit,
  submitExit,
  confirmExit,
} from "../../../src/stellar/organisations.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const response = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
function token(req: Request) {
  return req.headers.get("x-conva-operator-token") ?? "";
}
export async function GET(req: Request) {
  try {
    const access = await resolveAccess(token(req));
    if (!access) return response({ error: "Valid access code required" }, 401);
    const org = access.org;
    return response({
      role: access.role,
      organisationChannels:
        access.role === "founder"
          ? ((await hostedStores().serverStore.get("conva:org:channels")) ?? [])
          : undefined,
      channel: access.channel,
      label: org?.label,
      orgStatus: org?.status,
      organisationFundingEnabled: organisationsEnabled(),
      inviteRemaining: access.invite
        ? Math.max(0, access.invite.maxRequests - access.invite.used)
        : undefined,
      ...(access.role === "organisation" && organisationsEnabled()
        ? { plan: await getOrganisation(orgConfig(), token(req)) }
        : {}),
    });
  } catch {
    return response({ error: "Session management unavailable" }, 503);
  }
}
export async function POST(req: Request) {
  const input = token(req);
  if (!input || input.length > 256)
    return response({ error: "Valid access code required" }, 401);
  if (!req.body || Number(req.headers.get("content-length") ?? 0) > 32000)
    return response({ error: "Invalid request" }, 400);
  let data: any;
  try {
    const reader = req.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.length;
        if (size > 32000) {
          await reader.cancel();
          return response({ error: "Request too large" }, 413);
        }
        chunks.push(item.value);
      }
    } finally {
      reader.releaseLock();
    }
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return response({ error: "Invalid request" }, 400);
  }
  try {
    const access = await resolveAccess(input);
    if (!access) return response({ error: "Valid access code required" }, 401);
    const { serverStore } = hostedStores();
    if (
      data?.action === "issue_viewer" &&
      access.role !== "viewer" &&
      access.channel &&
      typeof data.label === "string"
    )
      return response(
        await issueViewer(serverStore, {
          owner: access.owner,
          channel: access.channel,
          label: data.label,
          maxRequests: data.maxRequests,
          hours: data.hours,
        }),
      );
    if (
      data?.action === "revoke_viewer" &&
      access.role !== "viewer" &&
      typeof data.token === "string"
    )
      return response({
        revoked: await revokeInvite(serverStore, data.token, access.owner),
      });
    if (
      data?.action === "invite_organisation" &&
      access.role === "founder" &&
      organisationsEnabled() &&
      typeof data.label === "string"
    )
      return response(await issueOrg(serverStore, data.label));
    if (access.role === "organisation" && organisationsEnabled()) {
      const config = orgConfig();
      if (data?.action === "prepare" && typeof data.funder === "string") {
        const deposit = data.deposit === undefined ? "1" : data.deposit;
        try {
          parseOrganisationDeposit(deposit);
        } catch {
          return response(
            { error: "Enter a USDC deposit from 0.50 to 1.00." },
            400,
          );
        }
        return response(
          await prepareOrganisation(config, input, data.funder, deposit),
        );
      }
      if (data?.action === "submit" && typeof data.signedXdr === "string")
        return response(
          await submitOrganisation(config, input, data.signedXdr),
        );
      if (
        data?.action === "prepare_exit" &&
        ["close_start", "refund"].includes(data.method)
      )
        return response(await prepareExit(config, input, data.method));
      if (data?.action === "submit_exit" && typeof data.signedXdr === "string")
        return response(await submitExit(config, input, data.signedXdr));
      if (data?.action === "confirm_exit")
        return response(await confirmExit(config, input));
      if (data?.action === "confirm")
        return response(await confirmOrganisation(config, input));
    }
    return response(
      { error: "Action is not available for this access code" },
      403,
    );
  } catch {
    return response(
      {
        error: "Request could not be confirmed. Check status before retrying.",
      },
      409,
    );
  }
}
