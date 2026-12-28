# Implementation status

## 2026-12-28: foundation preparation

- Recovered the original version 1.3 build plan and branded starter assets. The public GitHub repository was checked and has no commits. This is a separate cloud working copy; no remote changes or deployment have occurred.
- Pinned the Stellar payment SDK to 0.7.1 and constrained its declared peer dependencies, avoiding incompatible latest mppx versions.
- Stellar deployment remains Mainnet-first; no spending, live deployment, or claims of validated BSL output have taken place.
- Demo acceptance gates: obtain legitimate signing media and validate coverage, implement working speech capture and bounded routing, verify actual MPP session channel lifecycle with explicitly authorized capped funding, package public repo and reproducible demo.
- Oxford BSLDict is a candidate source of isolated signs, not continuous BSL translation or linguistic validation: https://www.robots.ox.ac.uk/~vgg/research/bsldict/. Its individual asset provenance and limitations must be assessed before use.
- Initial dependency resolution uncovered an mppx/viem peer conflict. Resolved by pinning mppx 0.6.29, viem 2.51.0 and Stellar SDK 15.1.0; all installed successfully. The actual channel server/client exports were inspected and found present.
- Local pricing and budget tests: 3 passed. TypeScript strict typecheck: passed. No on-chain proof yet.

## Stellar preflight

- The installed SDK 0.7.1 export `USDC_SAC_MAINNET` is invalid (54-character contract address). Derived the native USDC SAC with `Asset.contractId(Networks.PUBLIC)` using the official issuer and checked it against the current Stellar agentic-payments guide. The resulting address is valid and matches the guide.
- Added strict Mainnet-only channel policy and read-only channel inspection. No live channel provided; not chain-tested.
- Added a durable SQLite atomic store using write transactions. Tested two connections, 100 updates, rollback, and restart persistence. This is a local single-instance MVP, not a horizontally scaled deployment.
- SDK cumulative state stores amount but not accepted voucher signature. The application must persist the exact voucher candidate and accepted receipt before release and fail closed on ambiguous settlement recovery. Do not claim settlement support before implementing and verifying this.
- Six tests passed; strict TypeScript check passed.
- Added a voucher provider using the installed official MPP server, with per-channel serialized processing, exact quote and cumulative cap checks, SDK challenge generation, durable pending candidate/accepted receipt and retry retrieval. No on-chain credential is accepted until a funded channel and real RPC are configured. No close/broadcast path is enabled.
- Seven local tests passed, including parsing an actual official MPP 402 challenge in a non-funded fixture. This demonstrates challenge interoperability only, not signed payment or settlement.

## Accessible preview

- Source-labelled, CC BY 4.0 reference videos for three standalone BSL number signs were retrieved unchanged; SHA-256 checked and silent video streams verified. No independent BSL review yet. The preview must stay free.
- Implemented strict full-utterance routing, with unsupported utterances caption-only and no charge. Browser speech recognition is an explicitly labelled preview; actual live speech recognition awaits a microphone run. Typed input works without credentials.
- Next.js production build completed; strict TypeScript and ten automated tests passed. A headless Chromium end-to-end run decoded the video, submitted an unsupported phrase, advanced a second clip, cleared history, and verified the 390px mobile layout and no page errors. No live Mainnet payment yet.

## Official contract build

- Official source pinned to upstream commit `25dea1b303495a7a4184af7605bbb7671ff08da6`, locally compiled with Rust 1.101.0 targeting wasm32v1-none. Checked WASM SHA-256 `cd17a410e043e2346cbe541c9299c6eb4ccc396b4f7219c3b3e6b9ba431bc2f7`. All 26 upstream channel tests passed. Contract remains unaudited.
- Cloud network access to several officially listed public Stellar Mainnet RPC providers and Horizon returned HTTP 502. An authenticated RPC or an authorized accessible environment is necessary for live simulation and transaction confirmation. No broadcast attempted.
- Added ten free publisher-authorized SignBSL dictionary references for exact greeting/response phrases, with safe links and no copied media or charges. Eleven TypeScript tests passed.
- Added private wallet setup and Mainnet transaction planning tools, with pinned WASM, separate funder/recipient/commitment keys, a 0.10 USDC founder-only cap, fee estimate/cap, unsigned XDR plan and exact-hash approval before broadcast. Twelve TypeScript tests passed. Live RPC access is still blocked, so no unsigned live simulation or payment has been completed.

## API, speech and developer client

- Added authenticated local Fastify API, zero-cost typed reference endpoint, media-safe preview, and optional authenticated Deepgram WebSocket relay. Tests cover finalized utterance assembly, word interval union, duplicate provider segments, free fallback, disabled payment route and operator auth. Live speech provider still needs a credential and microphone run.
- Added explicitly approved-channel machine client for three fixed-price founder-only developer requests, exact quote validation before signing, durable client state and receipt checks; added private closure export/read-only balance check. No real voucher or close was executed.
- Added one-command local demo and repeatable Chromium test with source fallback, actual decoded clip, queue, caption-only path and mobile check. Local typecheck, 15 tests, production build and UI test passed. Added CI for app and contract; remote CI not yet run.
- The user's connected Windows computer also could not resolve the selected public RPC hosts. Preparing the public repo and submission evidence while waiting for a working RPC plus funding/approval. No deployment or external customer charges.

## Local handoff and Vercel preparation — 28 December

- Restored the exact project from its saved full Git bundle and installed dependencies fresh on Node 24. Added a stateless public Next.js free interpretation endpoint sharing the local API lookup, with content-type/size validation and no-cache transcript responses. Fixed the default loopback origin for the optional audio relay. The 17 application tests, strict typecheck and Next.js production build passed after the new route was added.
- Added Windows test/push instructions and Vercel deployment runbook. No Git push, hosted deployment, live Mainnet proof or Deepgram credentials were created. The existing staged Git history is preserved separately from the clean source archive.

## Live provider and actual Mainnet preflight — 28 December (latest)

- SignStream credentials authenticated; real BSL generated for a novel English sentence, duration 1.567s, SHA-256 6cff46dd0a66625b74f18136332306289f75bc2e5ce1cfec5779533f3f0b40b7. No independent linguistic assessment.
- Stellar Mainnet activation and native USDC trustlines confirmed in transaction 414f063ff815fdcf26b04c99637e0d10f447a66a39be550b0f52c439e2416692, ledger 66240451.
- Three independent Mainnet RPC providers returned identical WASM upload resource fee; total simulated fee 27.4925702 XLM. No WASM upload or channel open broadcast yet. Live voucher and settlement pending.
- 22 application tests, typecheck, and production build passed with generated signing integration; no deployed public live service claimed.

## Verified live Mainnet product flow — 28 December (supersedes pending status)

- Soroban WASM upload succeeded, ledger 66240617, tx ca622eea664197b7637f4428792636159e93fe9c8e1f62008561a4a60057ace6. Byte-for-byte on-chain verification matched the pinned artifact.
- Channel CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ opened with 0.10 USDC, ledger 66240635, tx 5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59. Protocol 30 ledger XDR required moving from deprecated Stellar SDK 15.1.0 to maintained 16.4.1 with an explicit tested MPP peer override.
- Real SignStream input Please meet me at the station. returned a 2167 ms MP4; accepted cumulative MPP voucher of 21670 base units. Receipt SHA-256 e1d031be7d2bd120d528017be609730970f2d522534ce06b28ba4985832ee9b7. Exact replay recovered original receipt and unchanged cumulative balance.
- Partial settlement succeeded: tx d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741 ledger 66240700. Read-only reconciliation ledger 66240703: recipient 21670 USDC units, contract withdrawn 21670, remaining channel balance 978330, channel open.
- No independent sign accuracy or public hosted paid endpoint is claimed. The operator-controlled local pilot is ready for review.
