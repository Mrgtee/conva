import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mp4DurationMs,
  measureGeneratedMedia,
} from "../src/signs/measure-media.ts";
function box(kind: string, data: Buffer) {
  const out = Buffer.alloc(data.length + 8);
  out.writeUInt32BE(out.length);
  out.write(kind, 4);
  data.copy(out, 8);
  return out;
}
test("meters actual MP4 movie duration in milliseconds", () => {
  const header = Buffer.alloc(20);
  header.writeUInt32BE(1000, 12);
  header.writeUInt32BE(2401, 16);
  const bytes = Buffer.concat([
    box("ftyp", Buffer.from("isom")),
    box("moov", box("mvhd", header)),
  ]);
  assert.equal(mp4DurationMs(bytes), 2401);
  assert.throws(() => mp4DurationMs(bytes.subarray(0, 15)));
});
test("rejects unsupported host without fetching", async () => {
  await assert.rejects(
    measureGeneratedMedia("https://localhost/test", async () => {
      throw Error("unexpected fetch");
    }),
    /origin/,
  );
});
