import { test } from "node:test";
import assert from "node:assert/strict";
import { buildApi } from "../src/api/server.ts";
test("free reference lookup works without credentials; payment API fails closed", async () => {
  const api = await buildApi({
    allowedOrigin: "http://localhost:3000",
    operatorToken: "a".repeat(64),
  });
  try {
    const health = await api.inject({ method: "GET", url: "/health" });
    assert.equal(health.json().paymentsConfigured, false);
    const supported = await api.inject({
      method: "POST",
      url: "/v1/interpret",
      payload: { text: "one" },
    });
    assert.equal(supported.statusCode, 200);
    assert.equal(supported.json().output.clip.id, "one");
    assert.equal(supported.json().chargedUnits, "0");
    const unsupported = await api.inject({
      method: "POST",
      url: "/v1/interpret",
      payload: { text: "not one" },
    });
    assert.equal(unsupported.json().output, null);
    assert.equal(unsupported.json().chargedUnits, "0");
    const unauthorized = await api.inject({
      method: "GET",
      url: "/v1/session",
    });
    assert.equal(unauthorized.statusCode, 401);
    const disabled = await api.inject({
      method: "GET",
      url: "/v1/session",
      headers: { "x-conva-operator-token": "a".repeat(64) },
    });
    assert.equal(disabled.statusCode, 503);
    const liveUnauthorized = await api.inject({
      method: "POST",
      url: "/v1/live",
      payload: {
        id: "12345678-1234-1234-1234-123456789abc",
        text: "The train is late",
        consent: true,
      },
    });
    assert.equal(liveUnauthorized.statusCode, 401);
    const liveDisabled = await api.inject({
      method: "POST",
      url: "/v1/live",
      payload: {
        id: "12345678-1234-1234-1234-123456789abc",
        text: "The train is late",
        consent: true,
      },
      headers: { "x-conva-operator-token": "a".repeat(64) },
    });
    assert.equal(liveDisabled.statusCode, 503);
  } finally {
    await api.close();
  }
});
