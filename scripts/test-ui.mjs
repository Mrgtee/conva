import { spawn } from "node:child_process";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const port = 3091,
  base = `http://127.0.0.1:${port}`;
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  { stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } },
);
let browser;
try {
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(base)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) throw new Error("Preview server did not start");
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CONVA_BROWSER_EXECUTABLE
      ? {
          executablePath: process.env.CONVA_BROWSER_EXECUTABLE,
          args: ["--no-sandbox", "--disable-dev-shm-usage"],
        }
      : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 1400, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(base);
  await page.locator("#phrase").fill("one");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const video = page.locator("video");
  await video.waitFor({ state: "visible" });
  await page.waitForFunction(
    () => document.querySelector("video")?.readyState >= 2,
  );
  const referenceSrc = await video.getAttribute("src");
  assert.ok(referenceSrc.endsWith("one.webm"));
  await page.locator("#phrase").fill("not one");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByText("Unsupported utterance. Caption only. No charge.")
    .waitFor();
  await page.getByRole("button", { name: "Two", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector("video")?.getAttribute("src")?.endsWith("two.webm"),
  );
  await page.getByRole("button", { name: "Clear transcript" }).click();
  await page.getByText("No finalized utterances yet.").waitFor();
  await page.getByRole("button", { name: "Hello", exact: true }).click();
  await page.getByTitle("Free BSL dictionary reference for Hello").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Open source video" }).count(),
    1,
  );
  // The third-party player may be unavailable; the source fallback is independently available.
  await page.getByRole("button", { name: "Next sign" }).click();
  // Exercise the browser's live-mode UI without consuming provider credits.
  // This uses a mocked API response; it does not claim a funded Mainnet voucher.
  let providerCalls = 0;
  await page.route("**/api/live", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Fixture only" }),
      });
      return;
    }
    providerCalls++;
    const data = route.request().postDataJSON();
    assert.equal(data.consent, true);
    assert.equal(data.text, "The train is late.");
    assert.equal(
      route.request().headers()["x-conva-operator-token"],
      "t".repeat(64),
    );
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        output: {
          kind: "generated",
          language: "BSL",
          provider: "Signapse SignStream",
          label: data.text,
          mediaUrl: referenceSrc,
        },
        payment: {
          channel: "fixture-channel",
          cumulativeUnits: "15670",
          receipt: "fixture-receipt",
        },
      }),
    });
  });
  await page
    .getByRole("checkbox", { name: "Live AI signing with Stellar" })
    .check();
  await page.locator("#phrase").fill("The train is late.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByText(
      "Live translation paused. Operator authorization and consent are required.",
    )
    .waitFor();
  assert.equal(providerCalls, 0);
  await page.getByLabel("Live operator token").fill("t".repeat(64));
  await page
    .getByRole("checkbox", { name: /I authorize sending finalized utterances/ })
    .check();
  await page.locator("#phrase").fill("The train is late.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByText(
      "Generated BSL queued. Stellar voucher verified; on-chain settlement pending.",
    )
    .waitFor();
  assert.equal(providerCalls, 1);
  await page.getByText("0.0015670").waitFor();
  await page.getByText("Voucher verified", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  await mobile.goto(base);
  assert.ok(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  console.log(
    "Preview UI: decoded local video; no-charge fallback; queue; external reference source link; mobile layout; no page errors.",
  );
} finally {
  await browser?.close();
  server.kill();
}
