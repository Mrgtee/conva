# Conva

**Communication without barriers.**

Conva is a speech-to-British Sign Language accessibility service with organisation-sponsored Stellar micropayments. It transcribes English, generates signed video through Signapse SignStream, and meters the delivered signing duration. Deaf recipients do not need a wallet. A separately labelled free reference workspace remains available when the live service is not configured.

## What it does today

- A responsive Next.js studio accepts typed English and supports browser speech recognition when available. It displays final and interim captions separately and routes complete utterances to the configured signing service.
- Three source-labelled, CC BY 4.0 local videos show BSL number references. Ten additional greetings and routine responses use free, publisher-authorized SignBSL embeds. Unsupported or uncertain input remains caption-only. The free reference mode does not concatenate signs; live mode uses a separate generative BSL provider.
- A local Fastify API provides free reference lookup and a configurable Deepgram WebSocket relay. The utterance assembler processes finalized segments and measures active speech from the provider's word timestamps without charging for silence.
- A live, operator-authenticated translation path sends novel English utterances to SignStream, measures the returned MP4 duration, and releases the video after a verified MPP voucher. Generated signs are not independently linguistically validated.\n- The Stellar integration uses the actual `@stellar/mpp` channel protocol, a native USDC SAC, a pinned Soroban channel artifact, a durable atomic voucher store, an explicitly scoped founder-only API and a separate machine client. A separate fixed-price developer fixture remains for tests; the actual generated-signing route uses measured video duration and a real cumulative voucher. It is not a charge for public reference footage.

**Current verification (28 December 2026):** 22 application tests, 26 upstream contract tests, strict typecheck, production build and reference browser flow passed. SignStream returned a real generated BSL MP4 for the novel sentence “The bus is running late.” with a measured duration of 1.567 seconds. Mainnet RPC, dedicated wallet activation and both native USDC trustlines are verified. The Soroban contract upload, 0.10 USDC channel open, generated BSL delivery with a 0.002167 USDC MPP voucher, replay recovery, and actual on-chain partial settlement all succeeded on Mainnet. The channel remains open with 0.097833 USDC. No fabricated contract IDs, transaction hashes, customer adoption or sign quality guarantees are claimed.

## Who it is for

University reception teams and routine customer-service desks often need communication support for short exchanges, such as greetings, waiting and calling a numbered queue. Conva's initial use case is on-demand AI-generated BSL and captions for routine conversations, not a replacement for professional interpreters. Institutions would pay the accessibility service operator as they use it instead of asking recipients to handle the billing. This value proposition still requires co-design and validation with Deaf BSL users and qualified interpreters. No pilot, customer adoption or measured linguistic accuracy is claimed.

## Why Stellar

Stellar's Machine Payments Protocol (MPP) Session makes frequent micro-payments possible with a funded Soroban channel and growing off-chain commitments. Rather than submit and pay fees on every supported segment, an institution authorizes a capped session and can later settle the channel in one transaction. Native Stellar USDC provides a common unit of account. The recipient-facing accessibility interface does not depend on a recipient's wallet.

This is intended as a real accessibility use of machine payments, not a token launch, a wallet prompt for every phrase or a decorative blockchain dashboard.

## How to run

**Requirements:** Node.js 24.x, npm, Git. A microphone-capable Chromium browser supports the optional browser recognition path; typed input works without microphone permissions. No account, wallet, service credentials or payment is required for the public preview.

```bash
git clone https://github.com/Mrgtee/conva.git
cd conva
npm ci
npm run local
```

Open **http://127.0.0.1:3000** for the studio. The local startup loads the ignored .env and private wallet configuration for the API only. Select live AI signing, enter the dedicated operator token, and explicitly consent to metered provider use. Without configured provider credentials and channel, use free references. The free local API starts at **http://127.0.0.1:3001**. Try `one`, `two`, `three`, `hello`, or `thank you`; try `not one` to verify the caption-only fallback. Embedded references may depend on the publisher's service; an attributed source link remains available. Select microphone mode only with consent; browser speech recognition may be processed by the browser provider.

To run the web app alone, use `npm run dev`. To start the free local API alone, use `npm run api`. The Next.js app also exposes the same zero-cost `POST /api/interpret` route, suitable for Vercel.

For Windows setup and local Git handoff, see [Local Windows testing](docs/LOCAL_TEST_WINDOWS.md). For the planned public deployment, see [Vercel deployment](docs/VERCEL_DEPLOYMENT.md).

```bash
curl -X POST http://127.0.0.1:3001/v1/interpret \
  -H 'Content-Type: application/json' \
  -d '{"text":"one"}'
```

The free endpoint returns the caption and either a reference or `null`. It always reports zero charged units. No audio is stored by the app.

### Optional Deepgram operator relay

Use a server-side Deepgram API key and a dedicated operator token of at least 32 characters; the browser client expects a 64-character hexadecimal token. Configure the variables in `.env.example` in a **private** local environment outside Git. The public `NEXT_PUBLIC_CONVA_AUDIO_WS` is a URL only. Start the API with `node --env-file=<private-env> --experimental-strip-types scripts/api.ts`; start the web app with the audio URL configured, e.g. `ws://127.0.0.1:3001/v1/audio`. The UI shows an operator-only relay mode; enter the dedicated operator token, never the Deepgram key. The relay limits stream time and bytes, verifies origin and authentication, and sends interim and complete utterances. This path is free and is disabled without credentials.

## Architecture

```mermaid
flowchart LR
  U[Institution operator] --> S[Speech or text]
  S --> A[Browser speech / optional Deepgram relay]
  A --> F[Complete utterance and caption]
  F --> R[Free reference routing]
  R -->|Matched| V[BSL reference and caption]
  R -->|Unsupported| C[Caption only, free]
  F --> G[Live SignStream generation]
  G --> Q[Verify MP4 and meter actual duration]
  Q --> M[Authorized sponsor machine client]
  M -->|HTTP 402, cumulative voucher| P[MPP API]
  P --> D[Durable atomic voucher/receipt store]
  P -->|Verified voucher| W[Generated BSL video player]
  M -->|Pre-funded cap| K[Soroban channel / Stellar USDC]
  D -->|Separately authorized close| K
  K --> E[On-chain settlement and refund evidence]
```

The free dictionary references and paid generated signing service are explicitly separate. The live service requires an authenticated sponsor, valid provider and funded channel. Source-labelled dictionary contents are not sold. `[src/speech]`, `[src/signs]`, `[src/domain]`, `[src/stellar]`, `[src/api]` and `[app]` keep data processing, sign routing, integer pricing, payment verification, HTTP/WS adapters and UI separated. The contract is vendored under `contracts/upstream-channel` with its original Apache-2.0 license; its source commit and WASM digest are explicitly recorded.

## Verify

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:ui
```

Use `CONVA_BROWSER_EXECUTABLE` for an already installed compatible Chromium executable if required by your environment. The browser test checks a real decoded video, unsupported text fallback, queue advancement, reference-source fallback and mobile layout. It does **not** represent a live microphone or Mainnet payment test. Contract test instructions and source provenance are in [contracts/README.md](contracts/README.md).

Observed local verification (28 Dec 2026): 17 TypeScript tests passed, strict typecheck passed, Next.js production build passed, Chromium preview flow passed, Soroban WASM compiled, and 26 upstream contract tests passed. The GitHub Actions workflow repeats these checks; see repository CI for actual remote run status. See [implementation status](docs/implementation-status.md) for assumptions and pending gates.

## Mainnet payment lifecycle

This is an operator-only integration for a fresh, dedicated funded channel. The experimental upstream contract has **not been audited**. Never put personal wallet keys or third-party funds into this demo. The founder-only cap is at most 0.10 USDC, and the three fixed developer API calls are 0.001 USDC each. These are explicit test-service prices, not fabricated speech durations or fees for freely available footage. No real transaction is sent by the one-command preview.

1. Review [contract provenance and unsigned planning commands](contracts/README.md). Prepare separate funder, recipient and commitment keys in a protected private configuration outside the repo. Fund only the isolated account(s) after specific operator approval and establish native USDC trustlines. Use a reachable public-network RPC.
2. Plan/simulate the WASM upload (if not present) and channel initialization. Verify exact operation, recipient, deposit, simulated fee, expiry and spending cap. Broadcast only the approved exact XDR hash. Record the actual deployed contract ID and transactions.
3. Configure the public channel reference and the private local parameters from `.env.example`, including `CONVA_ENABLE_MAINNET_DEMO=1`, `CONVA_DATA_DB`, `CONVA_CLIENT_DB` and the operator token. Start the API. Startup checks the Mainnet network passphrase, pinned WASM, native USDC asset, participants, commitment key, refund period, balance and channel state before enabling payments.
4. Run the explicitly authorized machine client:

   ```bash
   node --env-file=<private-env> --experimental-strip-types scripts/mpp-demo.ts <approved-channel-id>
   ```

   Each request first obtains a real MPP HTTP 402 challenge. The client checks the expected price, channel, network, segment and cumulative budget before creating a credential, then retries once. The server verifies and persists the voucher and receipt; duplicate delivery returns the prior result. An ambiguous outcome pauses the channel for recovery rather than signing another credential. The client must run on a local authenticated API.

5. Read balances and inspect the highest accepted voucher. `scripts/voucher-status.ts` exports the signed closing commitment only to an explicitly selected private file outside Git. Simulate, separately approve and submit the exact close transaction using the Mainnet planning tool. Use `scripts/balances.ts` before and after closing to verify recipient payout, remaining channel funds and refund. An automatic refund may fail; reconcile before claiming success.

### Chain evidence

| Field                                       | Status                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network                                     | Stellar Mainnet (`stellar:pubnet`) verified                                                                                                                                                                                                                                                                                                                    |
| Native USDC SAC                             | `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` (derived from the official issuer, not our deployed contract)                                                                                                                                                                                                                                       |
| Pinned contract source                      | `25dea1b303495a7a4184af7605bbb7671ff08da6`                                                                                                                                                                                                                                                                                                                     |
| Local channel WASM SHA-256                  | `cd17a410e043e2346cbe541c9299c6eb4ccc396b4f7219c3b3e6b9ba431bc2f7`                                                                                                                                                                                                                                                                                             |
| Wallet activation and USDC trustlines       | [Confirmed Mainnet transaction, ledger 66240451](https://stellar.expert/explorer/public/tx/414f063ff815fdcf26b04c99637e0d10f447a66a39be550b0f52c439e2416692)                                                                                                                                                                                                   | \n  | Actual deployed Conva channel ID | [`CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ`](https://stellar.expert/explorer/public/contract/CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ) |
| Upload/open/settlement transaction hashes   | [Upload](https://stellar.expert/explorer/public/tx/ca622eea664197b7637f4428792636159e93fe9c8e1f62008561a4a60057ace6), [open](https://stellar.expert/explorer/public/tx/5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59), [settle](https://stellar.expert/explorer/public/tx/d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741) |
| Actual payout and remaining channel balance | 0.002167 USDC paid to recipient; 0.097833 USDC retained in the open channel                                                                                                                                                                                                                                                                                    |

Confirmed settlement ledger: 66240700. The live input “Please meet me at the station.” produced a real 2.167-second generated BSL MP4. The accepted MPP voucher authorized 21,670 native USDC base units. Replaying the exact request returned the identical receipt with unchanged cumulative total. Receipt SHA-256: `e1d031be7d2bd120d528017be609730970f2d522534ce06b28ba4985832ee9b7`. Reconciliation at ledger 66240703 confirmed the recipient and contract withdrawn balance both 21,670 units, and 978,330 units retained. This is actual founder-funded testing, not evidence of independent customer adoption.

## Safety and limitations

- BSL is a language with independent grammar, not a sequence of English words. Live AI generation accepts novel English sentences, but accuracy and language coverage are not guaranteed. Conva does not claim clinical/legal accuracy or replace qualified interpreting support. Community and linguistic review are needed before customer pilots.
- Clip provenance and rights are documented in [media rights](docs/media-rights.md). Keep attribution and free reference access; the separate SignStream AI-generated output is explicitly labelled and is not human-reviewed.
- Public payment handling is disabled. The live operator API enforces the dedicated operator token, a fixed cap, actual metering and fail-closed recoverability. SQL transactions persist cumulative state atomically, but horizontal scaling, full audit, monitoring and independent security evaluation are not complete.
- Browser audio needs permission and may be processed by a browser vendor. The optional Deepgram relay forwards audio to the authorized provider; it stores no raw audio and limits connections.
- Never commit private keys, database files, API tokens, audio recordings or confidential user data. See the [implementation plan](CONVA_BUILD_PLAN.md) for the full production roadmap rather than treating it as already implemented.

## Project documentation

- [Official hackathon judging and evidence checklist](docs/hackathon.md)
- [Soroban source, build, test and approval flow](contracts/README.md)
- [Media provenance and attribution](docs/media-rights.md)
- [Observed implementation status](docs/implementation-status.md)

Built for Stellar Hacks: Full Orbit. The official rules and deadline are documented in the hackathon checklist.

## Live AI signing integration

The provider-backed path now supports new English utterances rather than only fixed sign references. See [live signing setup, metering, and verification gates](docs/LIVE_SIGNING.md). The local founder-controlled path is configured with a verified open channel and 0.09 USDC cumulative voucher cap; deployment to a public service still requires a secure durable backend and production review.
