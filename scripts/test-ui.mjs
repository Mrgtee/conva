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
  if (!ready) throw new Error("Web server did not start");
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
  await page
    .getByRole("button", { name: "Free references", exact: true })
    .click();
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
    .getByText("No matching reference. Your caption is available.")
    .waitFor();
  await page.getByRole("button", { name: "Two", exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector("video")?.getAttribute("src")?.endsWith("two.webm"),
  );
  await page.getByRole("button", { name: "Clear transcript" }).click();
  await page
    .getByText(
      "No messages yet. Start a conversation and your completed messages will appear here.",
    )
    .waitFor();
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
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          channel: "fixture-channel",
          cumulativeUnits: providerCalls ? "15670" : "0",
          settledUnits: "0",
          capUnits: "900000",
        }),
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
  await page.getByRole("button", { name: "Live signing", exact: true }).click();
  await page.locator("#phrase").fill("The train is late.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page
    .getByText(
      "Connect a sponsor session and consent to live signing before generating video.",
    )
    .waitFor();
  assert.equal(providerCalls, 0);
  await page.getByLabel("Live operator token").fill("t".repeat(64));
  await page.getByText("Connected", { exact: true }).waitFor();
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
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 761, height: 1024 },
    { width: 768, height: 1024 },
    { width: 820, height: 1180 },
    { width: 1024, height: 768 },
    { width: 1366, height: 768 },
    { width: 1440, height: 1000 },
  ]) {
    const device = await browser.newPage({
      viewport,
      deviceScaleFactor: 1,
      isMobile: viewport.width < 768,
    });
    await device.goto(base);
    assert.ok(
      await device.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `horizontal overflow at ${viewport.width}px`,
    );
    await device
      .getByRole("link", { name: "How it works", exact: true })
      .first()
      .click();
    await device
      .getByRole("heading", { name: "From speech to sign." })
      .waitFor();
    await device.getByRole("link", { name: "Powered by Stellar" }).waitFor();
    await device
      .getByRole("link", { name: "Stellar proof", exact: true })
      .click();
    await device
      .getByRole("heading", { name: "Access, with proof." })
      .waitFor();
    const settlementLink = device.getByRole("link", {
      name: /View settlement transaction/,
    });
    assert.match(
      await settlementLink.getAttribute("href"),
      /c12c32c20a74457d2b94951318b4ee65ca96bb1c6af726f2c2a96992067c3c89$/,
    );
    await device.close();
  }
  const organisation = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  let registrationEnabled = false;
  await organisation.route("**/api/register", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ enabled: registrationEnabled }),
    }),
  );
  await organisation.goto(base);
  await organisation.getByRole("link", { name: /For organisations/ }).click();
  await organisation
    .getByRole("heading", { name: "Signing for your organisation." })
    .waitFor();
  await organisation
    .getByRole("list", { name: "Organisation setup steps" })
    .waitFor();
  await organisation.getByText(/currently invite-only/).waitFor();
  assert.equal(
    await organisation
      .getByRole("button", { name: "Create or recover organisation code" })
      .count(),
    0,
  );
  assert.ok(
    await organisation.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  registrationEnabled = true;
  await organisation.reload();
  await organisation
    .getByRole("heading", { name: "Create or recover an organisation" })
    .waitFor();
  assert.equal(
    await organisation
      .getByRole("button", { name: "Create or recover organisation code" })
      .isDisabled(),
    true,
  );
  await organisation
    .getByLabel("Organisation name")
    .fill("University reception");
  assert.equal(
    await organisation
      .getByRole("button", { name: "Create or recover organisation code" })
      .isEnabled(),
    true,
  );
  await organisation.close();
  console.log(
    "Browser regression: free reference playback, captions, consent, metered session UI, responsive layouts and organisation onboarding passed.",
  );
} finally {
  await browser?.close();
  server.kill();
}
