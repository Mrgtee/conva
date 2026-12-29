import { spawn } from "node:child_process";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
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
  // The original regression: no wallet installed caused an unbounded SDK request.
  await organisation
    .getByRole("button", { name: "Create or recover organisation code" })
    .click();
  await organisation
    .locator("#signup-status")
    .filter({ hasText: /No Varial\/Freighter wallet detected/ })
    .waitFor({ timeout: 8000 });
  assert.equal(
    await organisation
      .getByRole("button", { name: "Create or recover organisation code" })
      .isEnabled(),
    true,
  );
  assert.equal(
    await organisation.getByRole("link", { name: /Varial/ }).count(),
    1,
  );
  await organisation.close();

  // Exercise the real SDK message protocol using a local fixture wallet. No on-chain
  // transaction or provider credit is used; API state here is intentionally mocked.
  const wallet = Keypair.random();
  const walletAddress = wallet.publicKey();
  const publicNetwork = "Public Global Stellar Network ; September 2015";
  const fixtureToken = "r".repeat(43);
  const challengeMessage = "Conva registration fixture: no payment";
  const fixture = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  await fixture.exposeFunction("signFixtureMessage", (message) =>
    wallet
      .sign(
        createHash("sha256")
          .update("Stellar Signed Message:\n" + message)
          .digest(),
      )
      .toString("base64"),
  );
  await fixture.addInitScript(
    ({ address, network }) => {
      // Simulate a wallet that first has the wrong network, then user cancels, then succeeds.
      window.fixtureMode = "wrong-network";
      window.addEventListener("message", async ({ source, data }) => {
        if (
          source !== window ||
          data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST"
        )
          return;
        let result;
        switch (data.type) {
          case "REQUEST_CONNECTION_STATUS":
            result = { isConnected: true };
            break;
          case "REQUEST_ACCESS":
            result = { publicKey: address };
            break;
          case "REQUEST_NETWORK_DETAILS":
            result = {
              networkDetails: {
                network: "PUBLIC",
                networkUrl: "",
                networkPassphrase:
                  window.fixtureMode === "wrong-network"
                    ? "Test SDF Network ; September 2015"
                    : network,
              },
            };
            break;
          case "REQUEST_ALLOWED_STATUS":
            result = { isAllowed: true };
            break;
          case "SUBMIT_BLOB":
            result =
              window.fixtureMode === "declined"
                ? {
                    apiError: {
                      code: -4,
                      message: "The user rejected this request.",
                    },
                  }
                : {
                    signedBlob: await window.signFixtureMessage(data.blob),
                    signerAddress: address,
                  };
            break;
          default:
            return;
        }
        window.postMessage(
          {
            source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
            messagedId: data.messageId,
            ...result,
          },
          location.origin,
        );
      });
    },
    { address: walletAddress, network: publicNetwork },
  );
  let challengeCount = 0,
    registerCount = 0;
  await fixture.route("**/api/register", async (route) => {
    const request = route.request();
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    let response = { enabled: true };
    let status = 200;
    if (body?.action === "challenge") {
      assert.equal(body.wallet, walletAddress);
      assert.equal(body.label, "University reception");
      challengeCount++;
      response = { challenge: "fixture-challenge", message: challengeMessage };
    }
    if (body?.action === "register") {
      registerCount++;
      assert.equal(body.challenge, "fixture-challenge");
      assert.ok(
        wallet.verify(
          createHash("sha256")
            .update("Stellar Signed Message:\n" + challengeMessage)
            .digest(),
          Buffer.from(body.signature, "base64"),
        ),
      );
      if (registerCount === 1) {
        status = 409;
        response = {
          error:
            "New organisations need an authorised Stellar Mainnet USDC balance of at least 0.50 USDC.",
        };
      } else response = { token: fixtureToken };
    }
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
  let preparedCount = 0;
  await fixture.route("**/api/session", async (route) => {
    assert.equal(
      route.request().headers()["x-conva-operator-token"],
      fixtureToken,
    );
    let response;
    if (route.request().method() === "GET") {
      response = {
        role: "organisation",
        label: "University reception",
        orgStatus: "invited",
        organisationFundingEnabled: true,
        plan: { status: "invited", funder: walletAddress },
      };
    } else {
      const body = route.request().postDataJSON();
      assert.equal(
        body.action,
        "prepare",
        "The test must not submit a transaction",
      );
      assert.equal(body.funder, walletAddress);
      assert.equal(Number(body.deposit), 1);
      preparedCount++;
      response = {
        status: "prepared",
        funder: walletAddress,
        capUnits: "10000000",
        feeStroops: "1285128",
        hash: "fixture-hash",
        xdr: "fixture-xdr",
        network: publicNetwork,
        recipient: walletAddress,
        refundWaitingLedgers: 17280,
        expires:
          Math.floor(Date.now() / 1000) + (preparedCount === 1 ? 3 : 300),
      };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
  await fixture.goto(base + "/sessions");
  await fixture.getByLabel("Organisation name").fill("University reception");
  const createOrg = fixture.getByRole("button", {
    name: "Create or recover organisation code",
  });
  await createOrg.click();
  await fixture
    .locator("#signup-status")
    .filter({ hasText: /Switch your wallet to Stellar Mainnet/ })
    .waitFor();
  assert.equal(challengeCount, 0);
  await fixture.evaluate(() => {
    window.fixtureMode = "declined";
  });
  await createOrg.click();
  await fixture
    .locator("#signup-status")
    .filter({ hasText: /user rejected/ })
    .waitFor();
  assert.equal(registerCount, 0);
  await fixture.evaluate(() => {
    window.fixtureMode = "approved";
  });
  await createOrg.click();
  await fixture
    .locator("#signup-status")
    .filter({ hasText: /at least 0.50 USDC/ })
    .waitFor();
  assert.equal(registerCount, 1);
  await createOrg.click();
  await fixture
    .locator("#connect-session")
    .getByText(/Your organisation is connected/)
    .waitFor();
  await fixture.getByRole("link", { name: /Continue to funding/ }).waitFor();
  assert.equal(
    await fixture.locator("#manage-token").inputValue(),
    fixtureToken,
  );
  assert.equal(registerCount, 2);
  assert.equal(challengeCount, 3);
  await fixture.getByRole("link", { name: /Continue to funding/ }).click();
  await fixture
    .getByRole("heading", { name: "Fund your organisation" })
    .waitFor();
  assert.equal(
    await fixture.locator("#organisation-deposit").inputValue(),
    "1.00",
  );
  await fixture
    .getByRole("button", { name: "Prepare funding transaction" })
    .click();
  await fixture.getByRole("heading", { name: "Review funding" }).waitFor();
  await fixture.getByText(/Proposal expires in/).waitFor();
  const consent = fixture.getByRole("checkbox", {
    name: /experimental channel risk/,
  });
  await consent.check();
  assert.equal(
    await fixture
      .getByRole("button", { name: "Sign and submit funding" })
      .isEnabled(),
    true,
  );
  await fixture.getByText(/This proposal expired/).waitFor({ timeout: 8000 });
  assert.equal(
    await fixture
      .getByRole("button", { name: "Sign and submit funding" })
      .isDisabled(),
    true,
  );
  await fixture
    .getByRole("button", { name: "Prepare fresh funding transaction" })
    .click();
  await fixture.getByText(/Proposal expires in/).waitFor();
  assert.equal(
    await fixture
      .getByRole("button", { name: "Sign and submit funding" })
      .isDisabled(),
    true,
  );
  assert.equal(preparedCount, 2);
  assert.ok(
    await fixture.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await fixture.close();

  console.log(
    "Browser regression: free reference playback, captions, consent, metered session UI, responsive layouts and organisation onboarding passed.",
  );
} finally {
  await browser?.close();
  server.kill();
}
