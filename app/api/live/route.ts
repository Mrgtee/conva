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
