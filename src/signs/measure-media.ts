import { createHash } from "node:crypto";
const MAX_BYTES = 24 * 1024 * 1024;
const MAX_DURATION_MS = 60000;
function readBox(buf: Buffer, pos: number, end: number) {
  if (pos + 8 > end) throw new Error("Truncated MP4 box");
  let size = buf.readUInt32BE(pos),
    header = 8;
  const kind = buf.toString("ascii", pos + 4, pos + 8);
  if (size === 1) {
    if (pos + 16 > end) throw new Error("Truncated extended MP4 box");
    const large = buf.readBigUInt64BE(pos + 8);
    if (large > BigInt(end - pos)) throw new Error("Oversized MP4 box");
    size = Number(large);
    header = 16;
  } else if (size === 0) size = end - pos;
  if (size < header || pos + size > end) throw new Error("Invalid MP4 box");
  return { kind, start: pos + header, end: pos + size };
}
export function mp4DurationMs(buf: Buffer): number {
  let sawVideo = false;
  for (let p = 0; p < buf.length;) {
    const box = readBox(buf, p, buf.length);
    p = box.end;
    if (box.kind === "ftyp") sawVideo = true;
    if (box.kind !== "moov") continue;
    if (!sawVideo) throw new Error("Not a supported MP4");
    for (let q = box.start; q < box.end;) {
      const inner = readBox(buf, q, box.end);
      q = inner.end;
      if (inner.kind !== "mvhd") continue;
      const start = inner.start,
        version = buf[start];
      let scale: number, duration: bigint;
      if (version === 0 && inner.end >= start + 20) {
        scale = buf.readUInt32BE(start + 12);
        duration = BigInt(buf.readUInt32BE(start + 16));
      } else if (version === 1 && inner.end >= start + 32) {
        scale = buf.readUInt32BE(start + 20);
        duration = buf.readBigUInt64BE(start + 24);
      } else throw new Error("Invalid movie header");
      if (!scale || duration <= 0n)
        throw new Error("No measurable video duration");
      const ms = (duration * 1000n + BigInt(scale) - 1n) / BigInt(scale);
      if (ms > BigInt(MAX_DURATION_MS))
        throw new Error("Video duration exceeds authorized segment limit");
      return Number(ms);
    }
  }
  throw new Error("MP4 duration missing");
}
export async function measureGeneratedMedia(
  mediaUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const url = new URL(mediaUrl);
  const allowed =
    ["cdn.production.signapsesolutions.com", "cdn.signapse.com"].includes(
      url.hostname,
    ) || url.hostname.endsWith(".amazonaws.com");
  if (
    url.protocol !== "https:" ||
    !allowed ||
    url.username ||
    url.password ||
    url.port
  )
    throw new Error("Unrecognized provider media origin");
  const response = await fetcher(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !response.body)
    throw new Error("Generated video unavailable");
  if (Number(response.headers.get("content-length")) > MAX_BYTES)
    throw new Error("Generated media too large");
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new Error("Generated media too large");
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  return {
    durationMs: mp4DurationMs(bytes),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
