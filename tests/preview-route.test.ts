import { test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/interpret/route.ts";
function request(body: string, type = "application/json") {
  return new Request("https://conva.example/api/interpret", {
    method: "POST",
    headers: { "content-type": type },
    body,
  });
}
test("public hosted endpoint supports free references and unsupported text", async () => {
  const supported = await POST(request(JSON.stringify({ text: "one" })));
  assert.equal(supported.status, 200);
  assert.equal(supported.headers.get("cache-control"), "no-store");
  const record = await supported.json();
  assert.equal(record.output.clip.id, "one");
  assert.equal(record.chargedUnits, "0");
  const unsupported = await POST(request(JSON.stringify({ text: "not one" })));
  assert.equal((await unsupported.json()).output, null);
});
test("public endpoint validates type, empty text, invalid JSON and oversized content", async () => {
  assert.equal((await POST(request("bad JSON"))).status, 400);
  assert.equal((await POST(request(JSON.stringify({ text: "" })))).status, 400);
  assert.equal(
    (await POST(request(JSON.stringify({ text: "a".repeat(301) })))).status,
    400,
  );
  assert.equal((await POST(request("a".repeat(4097)))).status, 413);
  assert.equal((await POST(request("hello", "text/plain"))).status, 415);
});
