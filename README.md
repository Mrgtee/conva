# Conva

**Speech, made visible.**

Conva helps staff communicate with Deaf people who use British Sign Language (BSL). They can speak into a microphone or type a message, and Conva generates a BSL video and displays the English caption. The organisation pays for the signing in Stellar USDC; the visitor does not need a wallet or an account.

[Open Conva](https://conva-ten.vercel.app) · [Watch the walkthrough](https://youtu.be/WIHbDRvxWU0) · [Manage sessions](https://conva-ten.vercel.app/sessions) · [Mainnet evidence](#stellar-mainnet-evidence) · [How to run](#how-to-run) · [Automated checks](https://github.com/Mrgtee/conva/actions)

## The problem

Imagine a receptionist telling a Deaf visitor where to wait, or a member of station staff explaining where to find a platform. Giving someone written instructions can help, but English and BSL are different languages. The UK Government estimates that around 150,000 people use BSL, including 87,000 Deaf people. In the 2021 Census, 22,000 people aged three or older in England and Wales reported BSL as their main language.

We built Conva for organisations such as universities, transport operators and service desks that need to make routine conversations more accessible. The organisation funds access and its staff use the service when someone needs it. Conva is intended for everyday communication, not situations that require a qualified interpreter.

Sources: [UK Government accessible communication formats](https://www.gov.uk/government/publications/inclusive-communication/accessible-communication-formats) and [ONS Census 2021 language bulletin](https://www.ons.gov.uk/peoplepopulationandcommunity/culturalidentity/language/bulletins/languageenglandandwales/census2021).

## What works today

| Feature                                     | Status                                                                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| English microphone input and typed messages | Live captions in supported browsers, with typed input as a fallback                                                               |
| Free BSL references                         | Real attributed dictionary/reference media; no wallet or credentials                                                              |
| Generated BSL                               | Signapse SignStream generates video from completed English messages, not a fixed phrase library                                   |
| Stellar MPP payment                         | Three real Stellar Mainnet USDC channels; duration-based cumulative vouchers and on-chain partial settlements verified            |
| Hosted service                              | Next.js on Vercel, with durable Supabase state, sponsored and organisation-funded sessions                                        |
| Team access                                 | Expiring, revocable, request-limited viewer codes; live creation, connection and revocation verified                              |
| Organisation funding                        | Wallet-connected 0.50–1.00 USDC pilot; 0.95 and 0.50 USDC deposits, with 0.12 and 0.06 USDC settlements, verified                 |
| Public self-registration                    | Controlled wallet-authenticated pilot for up to three registrations, with shared provider quota and a five-channel capacity limit |

Conva generates a video after each short spoken or typed message is complete. It plays the clips in order; it is not a continuous simultaneous interpreter, and generated signing can contain errors.

## Try Conva

### No wallet or sign-in required

1. Open [conva-ten.vercel.app](https://conva-ten.vercel.app).
2. Select **Free references**, enter `one`, and press **Send**. A reference video plays without charging anything.
3. Enter an unrelated sentence. If there is no matching dictionary reference, Conva displays the caption instead.
4. Try the microphone if your browser supports speech recognition, or type instead.

### Generate a new BSL video

1. Obtain a limited private access code from the project team or a sponsoring organisation. No payment or wallet is required from a sponsored viewer.
2. Open [Conva](https://conva-ten.vercel.app), select **Live signing**, enter the code, and review the consent notice.
3. Speak or type a short, new English message, such as “Where is the nearest train station?”
4. Watch the generated BSL output, the caption and the Stellar payment status. The charged amount depends on the actual generated video duration, not the length of the original message.
5. The payment status distinguishes a verified voucher from a payment that has already settled on Mainnet.

Access codes are private, expire, and can be revoked. Do not put a sponsor credential in a public README or a URL. Judges who want to test a new paid generation can obtain a limited code from the submission team.

### Set up an organisation

1. Open [For organisations](https://conva-ten.vercel.app/sessions) in a desktop browser with a supported Stellar wallet extension ([Varial](https://varialwallet.com/) or Freighter) installed and unlocked. Enter your organisation name, connect Mainnet and sign the ownership message to create or recover your private admin code. Registration is free. For funding, your wallet needs at least 0.50 native Stellar USDC and enough XLM to cover network fees.
2. Connect the wallet, select 0.50–1.00 USDC and review the exact channel deposit, XLM network fee and refund conditions. Sign only if you agree.
3. Once the channel is confirmed, choose **Invite your team**, enter a label and set a translation limit and expiry. Create a private viewer code.
4. Staff and visitors enter that code in the signing workspace; they need neither a wallet nor access to the admin code.
5. Monitor the signing budget and settlement status. To close an organisation channel, follow the [organisation lifecycle guide](docs/ORGANISATIONS.md).

The public pilot is not unlimited paid access. The global generation budget also covers founder-sponsored signing. The contract is experimental and unaudited; only use a small, approved amount.

## How it works

When a staff member finishes speaking or submits a typed message, Conva sends the English text to Signapse SignStream to generate the BSL video. The backend checks the video, measures its length and calculates the amount due from the organisation's budget. It authorises that payment before releasing the signing video. The English caption is available while the video is being generated.

```mermaid
flowchart LR
  A[Speech or typed English] --> B[Completed transcript]
  B --> C[Signapse SignStream]
  C --> D[Verify and measure video]
  D --> E[Stellar MPP cumulative voucher]
  E --> F[BSL video and captions]
  E --> G[Durable receipt ledger]
  G --> H[Mainnet settlement]
  I[Organisation sponsor] --> J[Soroban USDC channel]
  J --> E
```

The browser never receives wallet seeds or provider keys. The server validates the sponsor and request budget, handles SignStream and MPP, and persists payment state. Supabase maintains atomic compare-and-set records across hosted instances, including the provider request budget, prepared media and payment recovery data.

### Why Stellar

A conventional subscription charges for access whether or not somebody needs signing. Sending an on-chain transaction for each short utterance would add network overhead and a user-facing wallet interaction. Conva instead uses Stellar's Machine Payments Protocol (MPP) and a native USDC Soroban channel:

- **Fund once:** the sponsor authorizes a capped channel deposit.
- **Meter actual delivery:** the backend measures the generated video's milliseconds and signs an exact cumulative MPP voucher.
- **Settle independently:** the recipient may submit the latest voucher on-chain; a successful voucher is not necessarily already settled. The channel supports closure and refunds under its contract rules.
- **Prevent double charging:** requests carry stable IDs and durable state. Replaying an accepted request recovers the same receipt rather than generating or paying again.

Stellar makes it possible to charge only for the signing delivered, without asking the visitor to pay or requiring a new wallet confirmation for every sentence. The [Stellar MPP channel reference project](https://stellar.org/frontier/projects/mpp-channel-demo/) illustrates the underlying payment capability; Conva applies it to organisation-sponsored accessibility, with measured video delivery, access budgets and wallet-free viewers.

### Pricing and pilot economics

| Session type        | Rate per generated second | Purpose                                 |
| ------------------- | ------------------------- | --------------------------------------- |
| Free references     | 0 USDC                    | Public, limited reference library       |
| Founder-sponsored   | 0.001 USDC                | Subsidised controlled evaluation        |
| Organisation-funded | 0.04 USDC                 | Proposed pilot rate, 1 USDC channel cap |

A 2.167-second founder-sponsored signing video was charged 0.002167 USDC exactly. Generated milliseconds map to integer USDC base units (one USDC is 10,000,000 base units); no floating-point rounding is used in vouchers. A real organisation-funded 3-second video was charged 0.12 USDC at the pilot rate.

SignStream provider credits are separate from the Stellar ledger. The listed [provider pricing](https://www.signapse.ai/signstream-pricing) is volume-dependent; actual production unit costs, minimum purchase, commercial terms, and sustainable rates require validation. The founder rate is subsidised, not a claim of profitability. The organisation rate is an initial pricing assumption; we have not yet established a sustainable commercial price.

## Stellar Mainnet evidence

The following operations were verified during the build. Each link opens a public Stellar Explorer record; no private key or provider account is needed.

| Resource                              | Proof                                                                                                                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network                               | Stellar Mainnet (public network)                                                                                                                                     |
| Native USDC SAC                       | `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`                                                                                                           |
| Payment channel                       | [CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ](https://stellar.expert/explorer/public/contract/CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ) |
| Wallet activation and USDC trustlines | [414f063f…16692](https://stellar.expert/explorer/public/tx/414f063ff815fdcf26b04c99637e0d10f447a66a39be550b0f52c439e2416692)                                         |
| WASM upload                           | [ca622eea…ace6](https://stellar.expert/explorer/public/tx/ca622eea664197b7637f4428792636159e93fe9c8e1f62008561a4a60057ace6)                                          |
| 0.10 USDC channel opening             | [5cf55b91…0f59](https://stellar.expert/explorer/public/tx/5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59)                                          |
| 0.002167 USDC partial settlement      | [d3bc2b11…c741](https://stellar.expert/explorer/public/tx/d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741)                                          |
| Recipient trustline adjustment        | [3d1f614a…4613](https://stellar.expert/explorer/public/tx/3d1f614a7678f7da02ffa6395dc12920c7af13bc9ce1a2c9bf6bd9c1f37f4613)                                          |

A real request, “Please meet me at the station,” produced a 2.167-second BSL video. The service authorized a 21,670-base-unit voucher, delivered and decoded the 1080p video, and settled 0.002167 USDC to the recipient. At ledger 66240703, the channel held the remaining 0.097833 USDC. After migration to the hosted service, the same request recovered its exact receipt without a new generation or payment.

Receipt checksum (SHA-256): `e1d031be7d2bd120d528017be609730970f2d522534ce06b28ba4985832ee9b7`.

### Independently funded organisation: 29 December 2026

| Resource                                      | Proof                                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separate organisation channel                 | [CBI5QOXRRNF2I5KAUVVDQYVPHJPUIPOLUTJNY4AU2XUP4I6FPGPPD5PR](https://stellar.expert/explorer/public/contract/CBI5QOXRRNF2I5KAUVVDQYVPHJPUIPOLUTJNY4AU2XUP4I6FPGPPD5PR) |
| 0.95 USDC channel opening, ledger 66249475    | [3d7d04fa…a486](https://stellar.expert/explorer/public/tx/3d7d04fadd9df683b119c0a6b6b719bcd2b9ea043dd3d3b036d8414bad13a486)                                          |
| 0.12 USDC partial settlement, ledger 66249548 | [c12c32c2…3c89](https://stellar.expert/explorer/public/tx/c12c32c20a74457d2b94951318b4ee65ca96bb1c6af726f2c2a96992067c3c89)                                          |

A new English request, “Where is the nearest train station?”, was sent to the actual hosted service. It returned a generated 1920 × 1080 BSL video after approximately 15 seconds. Its independently measured duration was exactly 3 seconds. The organisation voucher authorized 1,200,000 USDC base units (0.12 USDC), and replay recovered the identical receipt without another generation or charge. The recipient then settled the voucher on Mainnet; the channel was independently verified still open with 0.83 USDC remaining.

Receipt SHA-256: `7b4d849a57de30b9ee4cc077cc1da5f06a63456f8ae375d071a341a0fdeebb1a`.
Generated media SHA-256: `191388bb3497968af35b5eb91d9e571497be77c05f4baa8e05f9a6dc3da1392c`.

### Public self-service wallet verification: 29 December 2026

To test the full organisation journey, we registered a new organisation on the live website with a Varial browser wallet. The wallet owner signed the SEP-53 ownership challenge, reviewed the 0.50 USDC funding transaction and approved it in the wallet. Once the channel was confirmed, the dashboard became active. We created a limited viewer code, checked that it worked and revoked it. This confirmed that an organisation can register and fund its own signing channel without the project team setting it up manually.

| Resource                              | Proof                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Self-service organisation channel     | [CAZWR3BB…ZOI3Q](https://stellar.expert/explorer/public/contract/CAZWR3BBTITRRGR36GBG33QXEWFGRSG5OU64365YS7YAPSHTZ7QZOI3Q)  |
| 0.50 USDC funding, ledger 66251006    | [e59d6c06…f4c7](https://stellar.expert/explorer/public/tx/e59d6c067c36d59ed6e57db6f1e0c11d4166138c230728d9ffd424b821f9f4c7) |
| 0.06 USDC settlement, ledger 66251332 | [f3030ce8…640e](https://stellar.expert/explorer/public/tx/f3030ce875500ff5a3e21dc1db5ccaa99aac237f0ab474ff3ee87246909b640e) |

“Please take a seat” returned an actual 1920 × 1080 generated BSL clip lasting 1.500 seconds after approximately 17 seconds. A 600,000-base-unit voucher was accepted at the pilot rate of 0.04 USDC per second, then settled on Mainnet. On-chain balance and hosted meter both showed 0.44 USDC remaining.

Receipt SHA-256: `3d503bf28d7af5d96188940173c3c978b7b001052e521e64e29f720998bf2273`.

Generated media SHA-256: `a2147fb930c820c12f1a9e3426e59ee33cc4c6668554c03df378fc98951ba8a7`.

These measurements come from the specific requests above. They do not establish average translation speed or accuracy. Each funded channel has its own balance. Since the pilot shares a ten-request generation budget, contact the team if you would like to test a new generated video.

After installing dependencies, independently verify the exact successful funding and settlement transactions for all three channels, amounts, asset issuer, participants and vendored WASM hash using:

```bash
npm run verify:mainnet
```

This is read-only, queries public Stellar Horizon and requires no secrets. An optional HTTPS Mainnet `STELLAR_RPC_URL` additionally checks the currently open channels' WASM, asset, participants and balances. See [contract provenance](contracts/README.md). The on-chain code is a compiled, source-pinned build of [Stellar's upstream one-way-channel](https://github.com/stellar-experimental/one-way-channel/tree/25dea1b303495a7a4184af7605bbb7671ff08da6), not a custom contract claimed to have been written from scratch.

## How to run

### Local, credential-free mode

Prerequisites: Git, Node.js 24.x and npm. From a new checkout:

```bash
git clone https://github.com/Mrgtee/conva.git
cd conva
npm ci
npm run local
```

Open **http://127.0.0.1:3000**. The local Fastify API listens on port 3001. No environment file, wallet, provider account or database is required for free references. Press Ctrl+C to stop both processes.

If the microphone is unavailable in your browser, use typed input. The local server does not generate paid signing by default.

### Enable actual live signing

Start with `cp .env.example .env` (or copy the file using your operating system). Supply your own credentials and a verified, dedicated funded channel; never use the founder's private keys or start a second issuer for an existing hosted channel. The [live signing guide](docs/LIVE_SIGNING.md) and [contract runbook](contracts/README.md) provide the complete provisioning steps.

| Environment variable                                                   | Purpose                                                               |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `STELLAR_RPC_URL`                                                      | HTTPS Stellar Mainnet RPC endpoint                                    |
| `STELLAR_CHANNEL_CONTRACT`                                             | Verified funded Soroban channel ID                                    |
| `STELLAR_FUNDER`, `STELLAR_RECIPIENT`, `STELLAR_COMMITMENT_PUBLIC_KEY` | Public channel participants                                           |
| `STELLAR_COMMITMENT_SECRET`                                            | Server-only commitment signing key                                    |
| `MPP_SECRET_KEY`                                                       | Server-only MPP authentication secret                                 |
| `SIGNSTREAM_PUBLISHABLE_KEY`, `SIGNSTREAM_SECRET_KEY`                  | SignStream developer credentials                                      |
| `CONVA_OPERATOR_TOKEN`                                                 | Private sponsor credential                                            |
| `CONVA_SESSION_CAP_UNITS`, `CONVA_LIVE_MAX_REQUESTS`                   | Explicit USDC and provider usage limits                               |
| `CONVA_DATA_DB`, `CONVA_CLIENT_DB`                                     | Persistent local SQLite files                                         |
| `CONVA_ENABLE_LIVE_SIGNSTREAM`                                         | Set to 1 only when the funded channel and budget are verified         |
| `DEEPGRAM_API_KEY`, `NEXT_PUBLIC_CONVA_AUDIO_WS`                       | Optional speech relay; not required for browser speech or typed input |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY`                                  | Hosted state only; service key stays server-side                      |
| `CONVA_ORGANISATIONS_ENABLED`, `CONVA_SELF_SERVICE_ENABLED`            | Controlled pilot switches, default off                                |

See [organisation sessions](docs/ORGANISATIONS.md) for access codes, signed funding plans and channel closure, and [Vercel deployment](docs/VERCEL_DEPLOYMENT.md) for the Supabase schema, production configuration and migration. The complete list of configuration names and safe defaults is in [`.env.example`](.env.example).

## Code and tests

| Path           | Purpose                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| `app/`         | Responsive Next.js interface and same-origin API routes                         |
| `src/speech/`  | Browser speech, segmentation and optional speech relay                          |
| `src/signs/`   | Free references, SignStream integration and media measurement                   |
| `src/stellar/` | Channel validation, voucher pricing, access scope, funding and atomic state     |
| `src/api/`     | Authenticated local and hosted signing services                                 |
| `supabase/`    | PostgreSQL schema for hosted durability and restricted access                   |
| `contracts/`   | Upstream Rust sources, pinned WASM and provenance                               |
| `scripts/`     | Start, test, migration, read-only verification and reviewed transaction tooling |
| `tests/`       | Application regression tests                                                    |

```bash
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:ui
npm run verify:mainnet
```

The automated application tests cover exact pricing, quotas, consent, provider/media checks, access-code isolation, signed transaction binding, optimistic concurrency and payment replay. CI browser tests exercise actual free reference playback and captions, plus a **mocked** paid UI response to avoid consuming provider credits. The real Mainnet payment evidence above is separate from those fixtures. The upstream Rust contract suite includes 26 tests covering settlement, closure, invalid signatures and refunds. [GitHub Actions](https://github.com/Mrgtee/conva/actions) runs the application and contract checks.

## Limitations and next steps

- BSL generation quality has not been assessed by independent Deaf BSL users or qualified interpreters. Captions are not BSL. Use a qualified interpreter for clinical, legal, emergency or other high-stakes communication, in line with [Signapse's AI governance guidance](https://www.signapse.ai/ai-governance-framework-easy-read).
- The current product handles completed short English utterances and plays generated segments sequentially. Speech recognition and provider latency vary by browser and connection. Other languages and continuous interpretation are not claimed.
- Explicit consent is required before sending finalized text to the signing provider; optional speech processing has its own configuration. Do not enter sensitive personal information into the pilot. Reference media attribution is documented [here](docs/media-rights.md).
- The upstream contract is experimental and unaudited. The founder-sponsored and organisation-funded pilots share a strict global request budget. Organisation funding and public registration remain deliberately limited. Unattended or large third-party deposits need security review, settlement monitoring and commercial approval.

Our next step is a supervised trial with Deaf BSL users and reception staff. We want to learn whether the messages are understood, how long people wait for a video, how much signing costs, and whether the service makes their interactions easier. We will use that feedback to improve Conva before expanding to more organisations.

**Powered by Stellar.**
