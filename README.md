# Conva

Speech, made visible.

Conva makes everyday English conversations accessible through live captions and generated British Sign Language (BSL). A sponsoring organisation funds signing through a Stellar USDC payment channel, so the person receiving the message does not need a wallet.

## What Conva does

- Accepts spoken English or typed messages, with live and completed captions.
- Generates BSL video for new messages through Signapse SignStream, and plays signed output in sequence.
- Offers a free reference library of licensed or publisher-authorised BSL greetings and number signs.
- Measures each generated video's actual duration and authorizes a corresponding Stellar MPP voucher.
- Keeps cumulative payment state in a durable store, with replay protection and separately approved on-chain settlement.

The primary use case is routine communication in reception areas, universities and service desks. Conva is designed to supplement, not replace, qualified human interpreting.

## How it works

An operator opens a sponsored session. The participant speaks or types; Conva captures the completed English message and requests a signed video. The service measures the video, verifies the corresponding payment-channel voucher and releases the output. Captions remain available while signing is prepared.

```mermaid
flowchart LR
    A[Speech or typed English] --> B[Completed transcript]
    B --> C[SignStream BSL generation]
    C --> D[Measure and verify video]
    D --> E[Stellar MPP voucher]
    E --> F[Signed video and captions]
    E --> G[Durable receipt store]
    G --> H[Mainnet settlement]
```

### Why Stellar

Conva uses the Stellar payment-channel intent in Machine Payments Protocol (MPP). A sponsor opens a funded Soroban channel in native USDC. Each delivered signing segment increases the cumulative authorized amount; the signed commitment can then be settled on-chain without a separate on-chain transaction for every message. The current rate is **0.001 USDC per second of generated signing video**.

## Run locally

Requires Node.js 24.x, npm and Git.

```bash
git clone https://github.com/Mrgtee/conva.git
cd conva
npm ci
npm run local
```

Open **http://localhost:3000**. The local Fastify API runs at port 3001. Choose **Free references** to explore the dictionary without credentials. The browser may require microphone permission; typing works even when browser speech recognition is unavailable.

To enable **Live signing**, configure the server-side credentials and the funded Stellar channel according to [live signing setup](docs/LIVE_SIGNING.md). Enter the dedicated operator session token in Conva and consent to signing and metered payment. Keep wallet keys, provider credentials and the payment database outside Git. The operator controls spending and provider credit limits; never enter a wallet private key into the browser.

The [organisation guide](docs/ORGANISATIONS.md) covers limited team access codes, wallet-funded pilot channels, metered rates and closing/refund.

The [deployment guide](docs/VERCEL_DEPLOYMENT.md) explains how to deploy the complete service on Vercel with Supabase-backed payment state.

## Stellar Mainnet evidence

The following transactions and contract state were independently verified on 28 December 2026.

| Resource                            | Evidence                                                                                                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network                             | Stellar Mainnet                                                                                                                                                      |
| Native USDC contract                | `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`                                                                                                           |
| Payment channel                     | [CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ](https://stellar.expert/explorer/public/contract/CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ) |
| Wallet activation & USDC trustlines | [414f063f…16692](https://stellar.expert/explorer/public/tx/414f063ff815fdcf26b04c99637e0d10f447a66a39be550b0f52c439e2416692)                                         |
| Soroban WASM upload                 | [ca622eea…ace6](https://stellar.expert/explorer/public/tx/ca622eea664197b7637f4428792636159e93fe9c8e1f62008561a4a60057ace6)                                          |
| Channel opening                     | [5cf55b91…0f59](https://stellar.expert/explorer/public/tx/5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59)                                          |
| Partial settlement                  | [d3bc2b11…c741](https://stellar.expert/explorer/public/tx/d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741)                                          |

The message “Please meet me at the station” produced a 2.167-second BSL video. Conva authorized a 21,670-base-unit voucher (0.002167 USDC), delivered the actual video, and recovered the identical receipt on retry without additional provider usage or payment. The settlement transferred 0.002167 USDC to the recipient; 0.097833 USDC remained in the open channel at ledger 66240703. The browser decoded the 1080p signed output and displayed the verified settlement.

Receipt checksum (SHA-256): `e1d031be7d2bd120d528017be609730970f2d522534ce06b28ba4985832ee9b7`.

The contract is a pinned build of [Stellar's one-way-channel implementation](https://github.com/stellar-experimental/one-way-channel/tree/25dea1b303495a7a4184af7605bbb7671ff08da6). Its exact Mainnet bytecode and participants were verified. See [contract provenance and settlement procedure](contracts/README.md).

## Repository

| Directory      | Purpose                                                     |
| -------------- | ----------------------------------------------------------- |
| `app/`         | Next.js interface and same-origin API routes                |
| `src/speech/`  | Browser and streaming speech input                          |
| `src/signs/`   | Signing provider, free references and video measurement     |
| `src/stellar/` | Channel validation, metering, vouchers and persistent state |
| `src/api/`     | Authenticated local and hosted signing services             |
| `contracts/`   | Soroban contract source provenance and WASM                 |
| `tests/`       | Application regression tests                                |

## Tests

```bash
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:ui
```

The application tests cover pricing, budget limits, audio segmentation, signing-provider response validation, payment challenge construction and replay protection. Browser checks exercise input, video, captions, consent and responsive layouts. The upstream Soroban test suite contains 26 contract tests.

## Security and accessibility

Live signing uses an explicitly authorized, limited operator session. The current channel is for controlled use and the upstream contract is experimental and unaudited. Do not accept third-party funds without security review, production-grade authorization and durable storage. AI-generated BSL may be inaccurate; use qualified human interpreting for high-stakes conversations. See [media attribution and licensing](docs/media-rights.md) for reference footage.

**Powered by Stellar.**
