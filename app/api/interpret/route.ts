import { interpretReference } from "../../../src/signs/interpret.ts";

/** Public, credential-free BSL reference API. No payment operations are performed by this endpoint. */
export async function POST(request: Request) {
  const limit = 4096;
  if (!request.headers.get("content-type")?.includes("application/json"))
    return Response.json(
      { error: "Expected application/json" },
      { status: 415 },
    );
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > limit)
    return Response.json({ error: "Request too large" }, { status: 413 });
  if (!request.body)
    return Response.json({ error: "Request body required" }, { status: 400 });
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return Response.json({ error: "Request too large" }, { status: 413 });
      }
      chunks.push(result.value);
    }
  } catch {
    return Response.json({ error: "Unable to read request" }, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const result = interpretReference(input);
  if (!result.ok)
    return Response.json({ error: result.error }, { status: 400 });
  return Response.json(result.result, {
    headers: { "Cache-Control": "no-store" },
  });
}
