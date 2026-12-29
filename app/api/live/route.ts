import { resolveAccess, hostedLiveService } from "../../../src/api/hosted.ts";

export const runtime = "nodejs";
export const maxDuration = 180;

/** Same-origin proxy for the private authenticated API. */
export async function POST(request: Request) {
  const api = process.env.CONVA_API_URL ?? "http://127.0.0.1:3001";
  const token = request.headers.get("x-conva-operator-token");
  if (!token || token.length < 32 || token.length > 256)
    return Response.json(
      { error: "Operator authorization required" },
      { status: 401 },
    );
  if (
    !request.body ||
    Number(request.headers.get("content-length") ?? 0) > 4096
  )
    return Response.json(
      { error: "Request too large or missing" },
      { status: 400 },
    );
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return Response.json({ error: "Request too large" }, { status: 413 });
      }
      chunks.push(part.value);
    }
  } catch {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  if (process.env.VERCEL || process.env.CONVA_HOSTED === "1") {
    if (!(await resolveAccess(token).catch(() => null)))
      return Response.json(
        { error: "Operator authorization required" },
        { status: 401 },
      );
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (
      !body ||
      typeof body.id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(body.id) ||
      typeof body.text !== "string" ||
      !body.text.trim() ||
      body.text.length > 300 ||
      body.consent !== true
    )
      return Response.json(
        { error: "Invalid request or consent missing" },
        { status: 400 },
      );
    try {
      const service = await hostedLiveService(token);
      return Response.json(await service.run(body.id, body.text), {
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      return Response.json(
        {
          error:
            "Live translation or payment could not be confirmed. Check session state before retrying.",
        },
        { status: 409 },
      );
    }
  }
  try {
    const url = new URL("/v1/live", api);
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname)
      )
    )
      throw Error("API requires HTTPS");
    const response = await fetch(url, {
      method: "POST",
      body: Buffer.concat(chunks),
      headers: {
        "content-type": "application/json",
        "x-conva-operator-token": token,
      },
      signal: AbortSignal.timeout(90000),
      cache: "no-store",
      redirect: "error",
    });
    return new Response(await response.text(), {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json(
      { error: "Live signing service unavailable" },
      { status: 503 },
    );
  }
}

export async function GET(request: Request) {
  const token = request.headers.get("x-conva-operator-token");
  if (!token || token.length < 32 || token.length > 256)
    return Response.json(
      { error: "Operator authorization required" },
      { status: 401 },
    );
  if (process.env.VERCEL || process.env.CONVA_HOSTED === "1") {
    if (!(await resolveAccess(token).catch(() => null)))
      return Response.json(
        { error: "Operator authorization required" },
        { status: 401 },
      );
    try {
      return Response.json(await (await hostedLiveService(token)).status(), {
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      return Response.json(
        { error: "Live session status unavailable" },
        { status: 503 },
      );
    }
  }
  try {
    const url = new URL(
      "/v1/session",
      process.env.CONVA_API_URL ?? "http://127.0.0.1:3001",
    );
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname)
      )
    )
      throw Error("API requires HTTPS");
    const response = await fetch(url, {
      headers: { "x-conva-operator-token": token },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
      redirect: "error",
    });
    return new Response(await response.text(), {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json(
      { error: "Live session status unavailable" },
      { status: 503 },
    );
  }
}
