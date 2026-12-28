import { test } from "node:test";
import assert from "node:assert/strict";
import { createSignStream } from "../src/signs/signstream.ts";
test("sends arbitrary English to the BSL provider and caches the OAuth token", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const mock: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    if (String(input).endsWith("/token"))
      return Response.json({ access_token: "dummy-token", expires_in: 900 });
    return new Response(null, {
      status: 303,
      headers: { location: "https://cdn.example.test/output.mp4" },
    });
  };
  const provider = createSignStream(
    { publishableKey: "public-test", secretKey: "secret-test" },
    mock,
  );
  const sentence = "The train to Middlesbrough is delayed by fifteen minutes.";
  const output = await provider.generate(sentence);
  assert.equal(output.label, sentence);
  assert.equal(output.kind, "generated");
  assert.equal(output.language, "BSL");
  await provider.generate("Bring the documents tomorrow.");
  assert.equal(calls.length, 3);
  assert.equal(
    (calls[0].init?.body as FormData).get("grant_type"),
    "client_credentials",
  );
  const json = JSON.parse(String(calls[1].init?.body));
  assert.equal(json.content.data, sentence);
  assert.equal(json.output.delivery.config.language, "BSL");
  assert.equal(
    (calls[1].init?.headers as Record<string, string>).authorization,
    "Bearer dummy-token",
  );
  assert.equal(calls[1].init?.redirect, "manual");
});
test("fails closed on provider errors without retrying billable generation", async () => {
  let calls = 0;
  const provider = createSignStream(
    { publishableKey: "test", secretKey: "test" },
    async (input) => {
      calls++;
      return String(input).endsWith("/token")
        ? Response.json({ access_token: "test", expires_in: 900 })
        : new Response(null, { status: 503 });
    },
  );
  await assert.rejects(provider.generate("An arbitrary utterance"), /503/);
  assert.equal(calls, 2);
  await assert.rejects(provider.generate(" ".repeat(301)), RangeError);
  assert.equal(calls, 2);
});
test("rejects unsafe media URLs", async () => {
  const provider = createSignStream(
    { publishableKey: "test", secretKey: "test" },
    async (input) =>
      String(input).endsWith("/token")
        ? Response.json({ access_token: "test", expires_in: 900 })
        : new Response(null, {
            status: 303,
            headers: { location: "http://localhost/private" },
          }),
  );
  await assert.rejects(provider.generate("New sentence"), /unsafe/);
});
