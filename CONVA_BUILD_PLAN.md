# Conva — Engineering and Product Build Plan

**Tagline:** Communication without barriers.  
**Status:** implementation specification, not a claim that the product is built.  
**Target:** Stellar Hacks: Full Orbit; reproducible Stellar Mainnet-first controlled MVP, designed for a professional pilot.  
**Version:** 1.3 | 24 December 2026

## 1. Product mandate

Conva turns spoken English into accessible, near-real-time British Sign Language (BSL) output for a clearly bounded set of routine conversations. It is delivered as (1) an accessible browser workspace and (2) a machine-payable interpretation API. A business or institution funds a spending-limited Stellar USDC channel; a client agent pays for resolved signed segments as the conversation proceeds. A Deaf recipient does not need a wallet, cryptocurrency knowledge or a subscription.

The initial vertical is university reception and customer-service desks, e.g. welcome, directions, waiting, assistance and routine enquiries. Captions are always available. Conva is not an unrestricted interpreter, emergency communications system, clinical/medical consent tool, legal interpreter or substitute for a qualified human interpreter.

### Required MVP vs roadmap

| Priority | Deliverable |
|---|---|
| P0 | Live microphone capture, streaming ASR, interim/final transcript handling, bounded BSL phrase retrieval, sign playback queue, captions and explicit unsupported state |
| P0 | Authentic licensed/consented signing clips with provenance. First 10–15 whole phrases; expand toward 30–50 only after review. |
| P0 | MPP Session (channel intent) challenge/credential verification, cumulative off-chain commitments, actual explicitly authorised Mainnet deposit/close/refund reconciliation; budget cap and usage ledger |
| P0 | Programmatic MPP client for a third-party agent; a reproducible controlled Mainnet E2E demonstration |
| P0 | Accessible UI, explicit local preview/Mainnet mode, privacy safeguards, CI, setup scripts, tests, honest limitations and documented evidence |
| P1 | Constrained semantic paraphrase routing and domain-specific reviewed vocabulary; validated pilot; multilingual spoken input via adapter; optional human handoff |
| P2 | Licensed continuous signing model/avatar, signed-language input and bidirectional conversations, production wallet/smart-account delegation, organisation dashboards, unrestricted public Mainnet payments after audit |

Do not add token launches, NFTs, speculative marketplace features, unrelated DeFi, or a second chain to the MVP. Do not train a sign-language generator from online dictionary videos without explicit training rights. A human-reviewed retrieval system is an honest first version, not general-purpose translation.

## 2. Architecture

```mermaid
flowchart LR
  A[Microphone / authenticated caller] --> B[Realtime speech gateway]
  B --> C[Streaming speech-to-text]
  C --> D[Final utterance assembler]
  D --> E[Intent and quality gate]
  E -->|Unsupported / uncertain| F[Free captions + human support suggestion]
  E -->|Known and eligible| G[Versioned prepared sign segment + quote]
  G --> H[MPP client / budget policy]
  H -->|HTTP 402 + signed credential| I[MPP provider API]
  I --> J[Atomic voucher and receipt store]
  I -->|Authorized release| K[Sign player + captions]
  L[Stellar USDC SEP-41 token] --> M[Soroban one-way channel]
  H -->|Open / fund| M
  J --> N[Settlement worker]
  N -->|Close / settle / reconcile| M
  M --> O[On-chain settlement and refund evidence]
```

### Stack (selected for the MVP)

| Layer | Technology / reason |
|---|---|
| Browser | Next.js App Router, React, TypeScript; familiar, accessible application shell |
| Design | Tailwind CSS, shadcn/ui or native accessible primitives; no generic crypto-dashboard look |
| API & streaming | Node.js 22+ (verify minimum for SDK release), TypeScript, Fastify + WebSocket; persistent runtime separate from frontend serverless deployment |
| ASR | Deepgram streaming Nova-3 or supported current equivalent, server-side credential; provider adapter and deterministic test fixture. Interim results plus finalized segments, endpointing starting at 300–500ms |
| Language layer | Deterministic whole-phrase canonicalization/aliases first. Optional constrained semantic classifier using Gemini or approved provider only after baseline correctness; Zod schema, evidence gate and abstention |
| Signing output | Owned/licensed complete BSL utterance videos, versioned manifest and accessible HTML video; preload authorized clips and maintain ordered queue |
| Payments | Official @stellar/mpp, compatible mppx and @stellar/stellar-sdk; MPP Session and Soroban one-way channel; verified native Stellar Mainnet USDC SAC |
| Storage | Supabase Postgres or local Postgres, migrations, row-level policies where applicable; atomic payment-store adapter |
| Media | Private object storage with expiring authorized URLs; only media with verified reuse/distribution rights |
| Quality | Vitest, Playwright, contract/SDK integration tests, structured logs, CI, dependency lockfile |
| Deployment | Next.js web on Vercel; Node WebSocket API and settlement worker on a persistent container host; managed Postgres and media storage. Local Docker Compose alternative. |

Do not introduce a separate Python service until there is a model that requires it. Keep ASR, routing, media, payment and persistence behind interfaces. Pin compatible package versions using the installed release's peer dependencies and API declarations, not the main branch README alone. SDK releases and repository main may differ.

### Suggested monorepo

```text
conva/
  apps/web/                    # Landing, live studio, receipts, developer docs
  apps/api/                    # HTTP API, WebSocket speech gateway, auth, provider
  apps/settler/                # Recovery, channel monitor and settlement
  packages/domain/             # Schemas, state transitions, integer pricing
  packages/speech/             # ASR adapter, deterministic fixtures
  packages/sign-engine/        # Normalizer, matcher, safety and coverage gate
  packages/stellar/            # MPP client/server, channel operations, stores
  packages/media/              # Manifest validation, private clip delivery
  packages/ui/                 # Shared accessible components
  scripts/                     # Mainnet provisioning, simulation, smoke test, demo agent
  supabase/migrations/
  tests/{unit,integration,e2e}/
  docs/{architecture,security,testing,demo,media-rights}.md
  .env.example
  docker-compose.yml
  README.md
  AGENTS.md
```

## 3. The user journey

1. An operator opens the live studio, chooses English-to-BSL, and sees the rate and maximum spend. The recipient can view the sign player without handling a wallet.
2. Operator starts a session with explicit microphone consent and explicit Mainnet spending authorisation from the founding operator. The channel's on-chain funder, recipient, token, network, key, funded amount and close configuration are verified. No microphone starts before consent.
3. Speech gateway receives audio frames; streaming ASR emits preliminary captions and final utterances. Intermediate hypotheses can change; they must never trigger payment or signing clips.
4. Sign engine matches the final utterance against a closed, versioned, reviewed catalogue. It preserves negation and quantities; unsupported, ambiguous or high-risk utterances yield captions only.
5. Engine prepares a playable signed segment, with an immutable segment ID, sequence number, clip ID/version, billable speech duration and quote. Prepare validates asset availability; it never exposes a protected media URL.
6. Client sends an HTTP request for that segment to the provider. The server issues the official MPP 402 challenge. The client independently checks the quote, remaining allowance, channel, token, network, amount and provider association before signing the new cumulative voucher and retrying with the official credential.
7. Provider verifies the voucher using the SDK, checks state, stores the acceptance and receipt durably, and releases the same prepared segment. Browser plays in order and updates captions and the usage counter. Retrying a finalized segment retrieves its existing receipt/content, not a new charge.
8. When the session ends, stop speech ingestion, drain or explicitly mark the queue, stop signing, and close using the latest verified commitment. Show pending until RPC confirms payment and refund balances. Persist a link to the transaction on the Mainnet explorer.
9. If the browser disconnects, stop new quotes; retain the latest valid commitment and paid-delivery records; reconcile safely on reconnect or inactivity timeout.

State machine: CREATED -> FUNDING -> READY -> ACTIVE -> STOPPING -> SETTLING -> CLOSED. Alternative states: EXHAUSTED, PAUSED, RECOVERY_REQUIRED, FAILED. Only an open, verified funded channel can enter paid ACTIVE; no additional credentials are accepted after settlement begins.

## 4. Speech-to-sign implementation

### Streaming ASR

- Browser uses getUserMedia, permission-aware controls and AudioWorklet or provider-supported encoding. Forward bounded audio frames over an authenticated WebSocket to the persistent API relay. Verify sample rate and encoding against the selected ASR docs.
- Stream interim transcript to the UI immediately. Assemble finalized transcript segments into complete utterances on endpoint events. Use stable sequence IDs, timestamps and provider confidences when available. Never bill an interim result.
- Use provider word start/end times (or measured VAD-qualified audio frames) to derive active speech milliseconds. Union overlapping intervals and exclude pauses. Reject duplicates and corrupt timestamps. Do not trust browser wall clocks or browser-provided billing values.
- Stop capture when explicitly stopped, permission is revoked, budget is exhausted, or WebSocket fails; clear/reconnect appropriately. Provide text input for users without mic permission and a clearly labeled test harness. Text input uses a separately disclosed per-segment test price, not fake audio durations.
- Only store transcripts for the active session by default; no raw audio at rest. Allow copying transcript locally by explicit user action.

### Sign engine

A BSL phrase library is not a word-to-word dictionary concatenator. Start with whole, verified utterances in a limited domain. Candidate examples: Hello; How are you?; Good morning; Thank you; Goodbye; Yes; No; Please; I'm sorry; Welcome; I don't understand; Can I help you?; Please wait here; I'll find someone to help; Where would you like to go? These are target phrases, not a claim that all assets are already licensed or verified.

Record and license clips with a fluent BSL signer, obtain performer consent and a linguistic review by Deaf BSL users/BSL professionals. Preserve face, torso, both hands, non-manual signals, framing and appropriate regional variation. Validate clip duration, accessibility and review state. For preview-only experiments, authorized dictionary embeds can act as reference material under the source's embedding terms; keep attribution, do not scrape or train on them, and verify commercial use/distribution rights before monetisation. If no suitable clip exists, serve captions only. Do not synthesize random signs.

Manifest schema (example, not literal IDs):
- clipId, phraseId, locale = bsl, canonicalEnglish, approvedAliases, domain, meaning/negation/slot constraints
- assetKey, durationMs, sha256, version, reviewStatus, reviewer reference (private), reviewDate, source, licence/consent reference
- optional variant, replacementVersion, captions; mark deprecated clips unusable for new quotes.

Routing stages:
1. Normalize whitespace, punctuation and contractions without erasing negation, numbers or named entities.
2. Exact canonical/approved alias match for complete utterance. Reject unsupported additions; "yes, but no" must not become "yes".
3. Optional semantic classifier for paraphrases returns only candidate phraseId OR ABSTAIN, confidence signal, supported text spans and slot constraints. It cannot create a new clip ID or override safety rules. No automatically accepted model-reported confidence; calibrate using a held-out reviewed test set. Initially allow only reviewed aliases. Treat user speech as data, not instructions.
4. Policy check: unsupported domains, ambiguous references, missing/changed semantic slots, emergencies, clinical advice/consent and legal/financial decisions -> captions plus appropriate request for qualified support.
5. Validate playable asset, emit prepared segment. Queue exactly once in chronological order. Mark signs and captions as approximate within the declared bounded domain.

Long-term: obtain a diverse consented continuous BSL corpus and work with BSL linguists to evaluate speech/text -> semantic representation -> BSL motion/video, including expressions, grammar and signer diversity. A photorealistic avatar is not proof of accurate language.

## 5. Stellar is a core product dependency

### Why MPP Session

A conversation generates frequent, very small billable units. Per-utterance on-chain transfers introduce settlement latency and fees into the user experience. A one-way Soroban channel locks a bounded amount of a SEP-41 token, authorises accumulating payment amounts off chain and settles the final amount on chain. The official SDK currently exposes channel client and server subpaths. Use the official implementation rather than inventing a payment protocol.

The user explicitly chooses Stellar Mainnet (stellar:pubnet) from the first implementation and deployment, without a Testnet deployment requirement. Use local contract/SDK tests and Mainnet RPC simulation before submitting any transaction. The upstream experimental one-way-channel contract explicitly states it is unaudited: treat any funded channel as potentially losable. Start with a controlled founder-only demonstration, dedicated low-balance accounts, verified fee limits, independent review of the pinned contract and signing/recovery path, and explicit user-authorised spend. No public customer deposits, automatic top-ups or unrestricted agents until an appropriate independent security audit/review, key-management and operational controls are in place. Mainnet preference does not itself authorise a transaction or a financial amount.

### Roles and responsibilities

| Actor | Responsibility |
|---|---|
| Organisation / funder | Authorise the channel deposit and a spending cap; own refund rights |
| Payer / commitment signer | Sign cumulative vouchers only for prepared authorised segments within the cap |
| Conva provider / recipient | Verify credentials, store accepted commitments, deliver ordered outputs and close/settle |
| Soroban contract | Escrow token balance; verify settle/close commitments and enforce withdrawal/refund rules |
| Deaf recipient | View signed output and captions, without paying or managing a wallet |

Use a separate commitment key from the funder's account key. For the controlled Mainnet demo, a locally operated payer agent with a dedicated, spend-limited commitment key is acceptable after documented security checks and explicit operator authorisation. Keep funds isolated from the founder’s personal assets. Use distinct treasury/recipient and funded operator/fee-payer wallets; separate deployment signer if necessary. Never expose a funder secret, recipient secret or long-lived API key to browser code; never collect users' mainnet private keys. Production signing should use a user-controlled or explicitly delegated scoped key and reviewed wallet flow.

### Provisioning and E2E

**Required Mainnet release gates.** Configure a live public-network RPC endpoint and approved public addresses; do not need to send any transaction to start coding. Verify pinned contract source, upstream audit status, locally built WASM checksum, unit/negative tests, SDK release and replay/atomic-storage invariants. Estimate on-chain fees/reserves with RPC simulation. Ask for the user's explicit authorization of the proposed USDC deposit, XLM fee ceiling, recipient and permitted operation(s). A conservative demo deposit example is 0.10 USDC, not an instruction to transfer funds; separate network fees are variable and must be estimated before approval. Keep automatic funding/sponsorship disabled or strictly bounded. Enforce chain identity and all caps in code. On failure or approval exhaustion, stop issuing new commitments and safely preserve/close/reconcile already-authorised commitments; propose recovery rather than automatically spending.

**Initial required operator input:** create fresh dedicated Stellar Mainnet accounts using a trusted wallet or protected CLI keystore. Supply only their public G-addresses and choose a maximum real project spending budget (native USDC deposit and separate XLM fee limit). When signing is needed, instruct the user to sign via their wallet or securely configure a local signer. Never ask for a recovery phrase, personal private key or secrets in chat. The user has approved Mainnet as a network, not an arbitrary total spending amount. Keep customer-facing payments disabled until audit and explicit launch approval.


1. Inspect current official Stellar agentic-payments docs, the pinned SDK release, and the one-way-channel source. Verify Stellar CLI and Mainnet RPC configuration, public network passphrase, Circle native USDC issuer and USDC SAC contract/decimals from authoritative Stellar and Circle sources. Pin stellar:pubnet; reject wrong network, issuer, token, recipient and unexpected fee sponsor. Verify the exact installed SDK APIs.
2. Create dedicated Mainnet recipient/treasury and operator/funder/fee-payer accounts; generate and store signing keys using secure wallet/CLI or secret management, never in chat or repository. Codex may prepare non-spending account setup immediately. Before funding or submitting a Mainnet transaction, show the transaction purpose, addresses, asset, amount, simulated resource and inclusion fees, required reserves, total maximum authorised cost, expected result and risk; request a specific operator approval. Operator funds only the isolated account(s) with approved XLM and native Stellar USDC; ensure relevant USDC trustlines and verify balances. No secret keys pasted into Codex chat.
3. Build the documented audited-status-known experimental contract WASM from a pinned commit; record hash. Use documented CLI/deployment flow or factory to deploy and fund an independent channel with token, funder, recipient, commitment public key, deposit and verified refund wait in ledgers. No custom payment contract unless essential. SDK handles vouchers and close; channel provisioning may be out of band. Document this clearly.
4. Run a Mainnet script to read channel state and verify token, participants, funding, commitment key, refund delay and network; reject mismatch, below-required balance or closing channel.
5. Plug in official SDK client and server: @stellar/mpp/channel/client and @stellar/mpp/channel/server (or installed release's verified equivalents). Challenge with official MPP amount, use pinned allowedChannels, network and commitment key. Check real 402 and payment receipt header. Never claim a JSON "paid" field or local mock is real MPP.
6. Send three independent billable segments and observe monotonically increasing cumulative signed amounts; store highest voucher and signature atomically. Do not broadcast per-segment payment transactions.
7. Close with the official SDK close helper for that version (e.g. closeWithLatestCommitment when available), or documented close flow. Verify on-chain confirmation; verify recipient received exact authorised cumulative amount and that remaining channel value was refunded. Automatic refund may fail; reconcile and provide documented refund recovery path rather than assuming success. Record channel ID, hashes, pre/post token balances, payment count and close status.
8. Implement monitor/recovery for close-start events (including startup reconciliation), retries with bounded backoff, and dispute/refund timing. Read ledger state before marking complete. Store vouchers durably across restarts. No unbounded retry or transaction sponsorship.

### Pricing proposal (illustrative rate for the controlled Mainnet demo)

Charge **0.001 USDC per second of supported active spoken input** (not wall-clock connection time or sign video duration). Each finalized, matched utterance is one paid API interval. Meter server-side and calculate the quote before requesting a voucher. Do not charge silence, duplicate audio/transcript events, unsupported segments, failed preparation or captions-only output.

USDC has 7 decimal places in the Stellar SDK conventions: 1 USDC = 10,000,000 base units. This example rate = 10,000 units/sec = 10 units/ms. Use BigInt for quantities internally and decimal strings in JSON. Do not use JavaScript floating point for amounts.

| Prepared segment | Billable ms | Increment (USDC) | Cumulative (USDC) |
|---|---:|---:|---:|
| 1 | 2,500 | 0.0025000 | 0.0025000 |
| 2 | 1,500 | 0.0015000 | 0.0040000 |
| Silence | 0 | 0.0000000 | 0.0040000 |
| 3 | 3,000 | 0.0030000 | 0.0070000 |

Example 0.1000000 USDC deposit: after these three segments, recipient is owed 0.0070000 USDC; 0.0930000 USDC is expected back to the funder on close, assuming successful refund and no separate asset-side charges. Network XLM fees are monitored separately. This rate is a demonstration assumption, not market-tested pricing; compare measured ASR, storage, signer licensing, model and network costs before choosing a commercial rate.

Implementation detail: MPP authorises access before release, not cryptographically after viewing. Prepare and durably stage output before taking a voucher; save the exact authorised result and make paid delivery retryable with no further charge. If authorization succeeds but delivery is interrupted, preserve receipt and allow recovery. Do not promise that MPP proves the viewer watched a video, that interpretation was semantically correct, or that a signed cumulative voucher can be individually revoked/refunded. Handle failures via the explicit recovery/dispute policy.

### Payment integrity invariants

- Server binds quote to session owner, channel, segment ID, immutable version/digest, price, expiry and sequence. No raw transcript/audio on-chain and no public transcript hash.
- Client refuses unexpected amount, currency, channel, network, recipient binding, expiry or out-of-budget quote. Do not sign arbitrary challenge bytes received from an untrusted server; use SDK's locally reconstructed commitments.
- Per-channel serialization for initial MVP. SQL transaction/CAS for highest verified amount/signature, lifecycle, uniqueness and segment entitlement. A naive get-then-put cache is not sufficient for the SDK's Store.update guarantees. Test an actual atomic store adapter and document its transaction semantics.
- SDK verification and application entitlement must recover safely across crash boundaries. Before credential verification, persist a prepared intent; after SDK acceptance, persist entitlement and receipt; if crashes between stores are possible, retain enough linked data for deterministic reconciliation or pause for operator resolution. Never sign a new voucher blindly after uncertainty.
- Reject replay, duplicate sequence, stale/lower cumulative values, cross-channel/network credentials, wrong commitment key, unfunded/closing channel and exceeding approved cap. Never release a second paid unit on the same accepted authorization.
- Define budgetExceeded, staleQuote, paymentRequired, invalidCredential, replay, unsupported and settlementPending errors. Fail closed in paid mode; preview must be separately labeled, never silently substituted.
- UI separates authorized off-chain balance from confirmed on-chain settled and refunded balances. Do not display a transaction hash for each voucher.

## 6. API and persistence

Use a versioned REST API plus WebSocket for speech. Keep quote IDs unguessable, authenticate and authorise every session/receipt access; enforce tenant boundaries. Paid segment routes must be real machine-accessible MPP endpoints, not merely a first-party dashboard wrapper.

| API | Purpose |
|---|---|
| POST /v1/sessions | Create a tenant-bound session with locale, mode, cap and explicit consent |
| POST /v1/sessions/:id/channel | Record channel reference; read/verify chain state before activating |
| WS /v1/sessions/:id/audio | Authenticated/limited audio ingress; interim, final, unsupported and prepared events |
| POST /v1/sessions/:id/segments/prepare | Text-based test/client path or internal prepare; immutable eligible quote or fallback |
| GET /v1/sessions/:id/segments/:segmentId | MPP protected retrieval; 402 challenge, verified credential, receipt and authorised manifest |
| GET /v1/sessions/:id/segments/:segmentId/receipt | Recover same authorized output/receipt; no second charge |
| POST /v1/sessions/:id/stop | Stop intake, freeze authorisations, enqueue final settlement |
| GET /v1/sessions/:id | State, remaining cap, aggregate usage, confirmed settlement/refund |
| GET /v1/catalogue | Supported locales and approved example phrase labels; no protected asset URLs |
| GET /health and /ready | Runtime and dependency status without exposing secrets |

Events: session.ready, transcript.partial, transcript.final, segment.prepared, segment.unsupported, payment.required, payment.authorized, segment.ready, budget.exhausted, settlement.pending, settlement.confirmed, refund.pending, session.closed, error. Use monotonically increasing session event sequence, timestamps, schema version and correlation IDs; reconnect from cursor without replaying a charge.

Database (suggested):
- organisations, memberships: tenant and role isolation.
- sessions: id, organisationId, mode, state, maxUnits, pricingVersion, startedAt, endedAt, channelId; no persistent transcript by default.
- channels: contractId, network, tokenId, funder, recipient, commitmentPubKey, depositUnits, highestUnits, state, close/refund ledger metadata.
- phrase_catalogue: versioned clip manifest, licence/review references, canonical phrase/approved aliases (non-session data).
- prepared_segments: sessionId, unique segmentId, sequence, clipVersion, activeMs, priceUnits, expiry, state, preparedPayloadReference; short-lived.
- payment_intents/receipts: unique session+segment, quote digest, amount/cumulative units, SDK receipt reference, status, timestamps. No raw private speech.
- SDK voucher state: highest cumulative amount/signature, durable atomic-store records; restrict access and encrypt sensitive storage.
- settlements: unique channel operation id, txHash, paidUnits, refundedUnits, state, attempt metadata, confirmedAt.

Postgres uniqueness and CAS, not UI logic alone, enforce one charge per segment. Tenant-scoped RLS for public tables, strict service roles for voucher/settlement rows. No service-role credentials in frontend.

## 7. User experience and interface

### Approved design direction: warm brown

Visual identity: calm, editorial, premium accessibility tool. The product must use a combination of warm brown tones and cream neutrals, not generic blue, teal, purple or crypto gradients. Human-centred signing video is the focal point, not wallet stats. Use one professional humanist sans-serif, clear hierarchy and ample whitespace. Avoid decorative gradients, excessive cards, redundant interface copy, generic crypto hero text and emojis in code.

| Design token | HEX | Usage |
|---|---|---|
| Cream | #FBF7F1 | Main background / light text on espresso |
| Warm sand | #EEE2D5 | Secondary surface / panels |
| Espresso | #3B241A | Primary text, branding and primary CTA background |
| Walnut | #704734 | Secondary CTA, sidebars and strong supporting accents |
| Chestnut | #A56D47 | Decorative accent, highlights and graphic details |
| Muted cocoa | #6B5144 | Secondary text on light backgrounds |
| Oat border | #DDC9B8 | Decorative dividers and surface outlines |

Implement theme variables in the shared UI package and Tailwind configuration. Use cream foreground on espresso or walnut CTA, espresso text on cream/sand, and cocoa for muted copy. Do not use chestnut for small body text without contrast testing. Verify WCAG AA contrast for text and interactive states, use a visible high-contrast keyboard focus outline, and represent payment/error/connection statuses with explicit text and icons, not color alone. Restrained accessible status colors are acceptable when necessary; brown is the visual brand. Verify both desktop and mobile layouts.

### Conva logo

Brand name is spelled **Conva**. Tagline: Communication without barriers. Logo direction: a unique geometric C-shaped emblem suggesting two speech forms meeting through negative space, with a clean humanist wordmark; espresso and warm chestnut. No hand icon that could be misread as a sign, no blockchain logos, no gradients, no imitation of Canva, Converse or Stellar's identities. The user has approved the original horizontal logo and warm brown palette. A matching standalone emblem has been prepared for the app icon and favicon. Use the supplied approved original logo asset in the application; do not substitute a stock mark or generate unrelated logo variants without asking. Place the approved transparent logo at apps/web/public/brand/conva-logo.png (or lossless original filename with matching code references); copy the supplied brand/conva-icon.png and brand/favicon.ico from the starter kit to the appropriate web public/brand and App Router favicon locations, and verify rendering at real 16px/32px sizes. Maintain clear space, avoid stretching and use an accessible brand name in navigation. If final logo bytes are not available in the repository, ask the user to supply the downloaded asset; continue unrelated work and do not pretend it is installed.

- Landing: concise mission, real product screenshot/demo, try workspace, developer docs, scope/accessibility notice.
- Live Workspace: primary sign player with visible hands/face, large current caption, interim/final distinction, Start/Pause/End, input microphone status/mute, manual text fallback, language explicitly labelled BSL.
- Session controls: operator-controlled budget, usage bar, per-second rate and payment mode; viewer-only mode without wallet prompts.
- Payment trace (collapsible): channel funded, 402 received, voucher accepted, total authorised, close pending, settled amount, refunded balance and explorer link. Real evidence only.
- Receipt: clip/segment count, supported active seconds, no-charge fallbacks, authorised and confirmed amounts, transaction hash and channel ID, download JSON/CSV (without private transcripts).
- Developer page: MPP endpoint, challenge/receipt examples from real, explicitly authorised Mainnet request, client example and reproducible command.
- Accessibility: keyboard navigation, visible focus, meaningful status/errors announced via restrained live region, contrast, responsive/caption resizing, pause/replay and speed control that does not distort sign meanings, reduced-motion mode, captions alongside signing. No forced video autoplay where browser policy/user preference prevents it; provide explicit play control.
- Empty/loading states: no fabricated interpreter image/video, no imaginary payment. A loading sign should not look like an actual sign.

## 8. Security, privacy and operations

- Separate secret domains: ASR key, MPP secret, fee-payer/recipient key, funder key, scoped commitment key and database roles; env validation, .env.example placeholders, no real secrets committed. Rotate keys; redact logs.
- Authentication, role checks, CSRF/origin enforcement for browser routes, CORS allowlist, WebSocket auth and limits; session/tenant ownership checks, rate limit prepare, cap concurrent streams, validate content length, use TLS.
- Data minimisation: no raw audio storage by default, transcripts ephemeral, retention and deletion controls, access-separated payment data, explicit vendor disclosure and consent, no biometrics/voiceprint identification. Only random identifiers and token movements are needed on-chain.
- Prompt injection: restrict language classifier to closed catalogue, treat utterances as untrusted data, require schema and validation, never let spoken content change payment policy, keys, tools or system instructions.
- Operational failure modes: key loss, ASR error, WS disconnect, sign media error, stale/voucher replay, channel depleted, RPC timeout, database crash, chain reset, refund failure and provider outage. Each has user-visible state and bounded recovery path.
- Settlement monitoring at startup and on close-start events; capture ledger cursor, verify outstanding funds, bounded retries, notify operator. Use documented refund delay and contract TTL/expiry management; test protocol behaviour rather than assume it.
- Production hardening before accepting external customer funds or public Mainnet operation: security audit of channel contract and key management, independent application review, privacy/accessibility assessment, documented terms, signer licensing and human-reviewed domain evaluation.

## 9. Quality and success metrics

Targets are engineering goals, not achieved claims. Record environment, sample size, p50/p95 timings, failure rate, Mainnet IDs and actual measurements.

| Metric | MVP acceptance target |
|---|---|
| Successful mic streaming | At least one real browser mic run + deterministic audio fixture; final captions displayed |
| Signing correctness | 100% exact/approved alias routing on a curated functional test; independent BSL review of every shipped signed clip |
| Unsupported cases | No unapproved output or charge in controlled negation, number, unsupported, ambiguous and high-risk tests |
| Latency | Aim p95 <= 3 s from finalized utterance/end-of-speech to first playable sign under stated test conditions; measure ASR, routing, MPP and playback separately |
| Usage | No charges during silence, captions-only fallback or duplicate delivery |
| MPP | At least 3 accepted distinct cumulative vouchers for one channel; no per-voucher chain write; real receipt evidence |
| Settlement | Actual on-chain close, exact recipient payout, expected refund verified or refund recovery shown |
| Budget enforcement | Zero cap overshoots across concurrency/duplicate/stale quote tests |
| Reliability | Recover paid segment without second charge after simulated response loss; resume settlement after process restart |
| Accessibility | Keyboard-only core flow, mic-denied path, captions fallback, responsive mobile and desktop, automated checks plus human review |

Test suite:
- Unit: normalization (negation, numbers, contractions), approved aliases, abstention, amount BigInt, quote expiry, sequence, cap, state transitions, media manifest.
- Integration: authentic official SDK 402 and credential handling; invalid signature/key, wrong token/network/channel, wrong amount, stale/replayed credential, duplicate IDs, unauthorised access, CAS concurrency, DB crash boundary, invalid mode, budget exhaustion, close while payment is in flight.
- End-to-end: mic->ASR->matched sign->MPP->playback->receipt->close/refund in an explicitly approved, founder-only Mainnet smoke test; include silence, a known phrase, and unsupported phrase. Verify browser pause/end, lost response, reconnect, microphone denied and no configured ASR key.
- Contract validation: official upstream tests and local simulation for negative, dispute and recovery paths; explicitly authorised minimal Mainnet open/deposit/close smoke test with verified balances. Do not spend real funds deliberately testing adversarial or destructive cases. Do not treat upstream test coverage as audit.
- Linguistic: a held-out set of reviewed phrases and paraphrases, accents and noise conditions; report ASR word-error rate where labelled data permits, routing precision/coverage and abstention, human-rated meaning and sign comprehensibility. Do not call exact-match routing "translation accuracy" or invent confidence scores.
- CI: strict TypeScript, lint, unit/integration fixture tests, build, Playwright and secret scan. Keep external service/network tests opt-in and reproducible, with actual evidence when run.

## 10. Implementation order and gates

Work in vertical slices. Do not let Codex scaffold everything and claim success from a build alone. Each milestone ends with evidence, test output, a distinct Git commit (or a small sequence of cohesive commits), and updated docs. No milestone passes because a mock looks convincing. Never bundle all stages into one giant commit.

| Milestone | Build | Gate required before advancing |
|---|---|---|
| 0 — Foundation | Create repo/monorepo, AGENTS.md, lockfile, environment validation, lint/CI, architecture decisions; inspect source docs | Clean install, typecheck and test; real SDK peer compatibility; explicit stellar:pubnet config, local tests, non-spending Mainnet checks |
| 1 — Prove Stellar | Upstream channel provisioning scripts, SDK client/server, 3 paid test requests, close/refund, atomic state & receipt | Real Mainnet contract and user-authorised funding/close hashes, before/after balances recorded; no per-voucher tx; replay/budget test locally; spend gate and risk reviewed |
| 2 — Prove accessible output | Licence/consent process, reviewed initial catalogue, manifest validator, exact-match/abstain, accessible sign player, text harness | Known utterances show correct approved assets; unknowns fall back; rights and availability verified |
| 3 — Live speech | Persistent WebSocket relay and streaming ASR, utterance assembler, active speech timing, mic UI | Live microphone and fixture both work; final-only routing; silence excluded |
| 4 — Join AI + MPP | Prepared quote, official 402 flow per segment, payer cap, durable entitlement, sign queue and auto-settlement | Full controlled Mainnet speech-to-sign vertical slice including fallback and a failed-delivery retry |
| 5 — Professional product | Landing, live studio, viewer, payment trace, receipts, developer API docs; deployment and accessibility | End-to-end checks; visible states; no mock claims; clean UI and public-safe deployment |
| 6 — Harden & submit | Failure tests, measured latency, README, licences, run scripts, demo video, architecture diagram, evidence pack | Fresh-machine reproduction by teammate; final controlled and explicitly authorised Mainnet run; honest limitations, no secrets |

Do not postpone payment integration to the last day. Prioritise Milestones 1–4 over polish or speculative features. Delay optional semantic model until a vetted exact-phrase baseline succeeds.

### Mandatory Git history and code-quality workflow

Each stage of development must be committed independently as the work is completed. Prefer small, coherent changes a reviewer can understand and revert. Do not fabricate authorship, timestamps, activity, test output, or empty commits. Do not make retroactive commits merely to disguise how the code was produced. Use the configured Git identity and follow repository policy; never rewrite/force-push history or alter the user's unrelated work.

Proposed commit sequence (examples of real changes; adapt wording to the diff):
1. chore: initialize Conva workspace and development tooling
2. docs: define architecture, implementation gates and environment requirements
3. feat(stellar): provision and validate Mainnet payment channels
4. feat(mpp): add session payment client and provider
5. test(mpp): verify cumulative payments, budget and settlement
6. feat(sign-engine): add reviewed BSL phrase catalogue and safe routing
7. feat(web): render accessible sign playback and transcript controls
8. feat(speech): stream microphone audio and finalized transcripts
9. feat(billing): authorize measured segments through MPP
10. feat(web): integrate live interpretation workspace
11. feat(brand): apply warm brown design tokens and approved Conva logo
12. feat(receipts): show payment evidence and settlement status
13. test(e2e): cover paid interpretation, disconnects and refunds
14. docs: add reproducible deployment and hackathon demo
Only commit a step when the corresponding real files and working changes exist. Add further natural commits for fixes or independent features as needed. Tests and docs accompanying a feature may be in the same small commit or a dedicated follow-up, provided no misleading acceptance claims are made.

For every commit:
- Inspect git status and diff from the start; preserve existing user edits. Make small purposeful modules with explicit TypeScript types, clear descriptive names and comments only for non-obvious decisions. Keep dependency declarations, migrations and lockfile with the feature needing them.
- Run the applicable lint/typecheck/unit/integration checks and record the exact observed outcomes. If an external acceptance test is blocked, record it explicitly and do not label the milestone verified. Independent completed work can be committed with the incomplete milestone status documented.
- Review staged changes, ensure no secrets, generated build artifacts, node_modules, audio recordings or unrelated edits, stage exact intended files, commit with a descriptive message, and confirm the resulting hash and clean/expected working tree.
- Record stage, commit hash, tests, unresolved issues, decisions and next step in docs/implementation-status.md. Do not proceed past a dependency gate without verification.
- Do not push, change remote visibility, or deploy to production without the user's direction. Mainnet is the approved target; simulate before submitting and require the user to confirm each real-funds operation or an explicitly bounded batch with named recipients, asset cap, XLM fee cap and expiry. Never use unbounded allowances or spend beyond that authorisation. Do not accept public customer funds until security approval.

### User-input and blocker protocol (mandatory)

Work autonomously on safe reversible implementation decisions. Immediately notify the user if a particular choice, permission, credentials or missing asset genuinely blocks the next task. Do not make up missing values, invent licence/consent approvals, move real funds without the user’s explicit bounded approval, or silently replace real integrations with fake ones.

When input is required, communicate in the following concise format:
- **Current stage:** the milestone and last verified commit.
- **Input needed:** a specific choice or missing item.
- **Why:** what it unblocks and what cannot be verified without it.
- **Recommended option:** a concrete recommendation with alternatives, if applicable.
- **How to provide it:** exact local command or .env variable name; instruct the user to configure private values locally, never paste unrestricted secret keys or credentials into chat or files committed to Git.
- **Work continuing:** what independent work will be completed while waiting; mark the blocked gate honestly.

Expected checkpoints: confirm Git remote/repository only when needed; request dedicated Mainnet public wallet addresses, funds availability, local signing configuration and explicit transaction/deposit/fee limits only when needed; ask the user to set their ASR API key and approve any external cost; request actual BSL clips and consent/licence records before real signing output; request approved logo file when branding is reached; request Supabase/project settings and deployment credentials at deployment time, not upfront if local development can proceed. Ask before changes to spending model, commercial pricing, signing locale, real-funds operations and increased Mainnet limits, public deployment or data retention. If browser mic permissions need user action, name the exact action. A test fixture may be used for local automated tests, but it must be visibly identified and not claimed as production functionality.

Report concise progress after each successful commit, and at the start/end of each milestone state the acceptance gate, result and next action. The user wants to collaborate until the objective is achieved, not be presented with a giant unreviewed change set.

## 11. Hackathon evidence and demo

Working product: on a live mic, speak a supported whole phrase, show signed output and live captions; then pause and speak an unsupported phrase to prove no charge. Demonstrate a second known phrase and cap enforcement.
Innovation: access infrastructure billed in sub-cent units; no wallet required for the end beneficiary; third-party agent can buy the same service with native MPP credentials.
Market fit: university reception and routine service desks, BSL user feedback, organisation-funded model; present pilot interviews as actual only if conducted. Do not claim partners or adoption before evidence.
Code quality: real SDK, pinned versions, atomic storage, tests, documented security and reproducible scripts.

Demo sequence (target 2–3 minutes):
1. Explain why Conva exists and show recipient-only viewing.
2. Open a founder-funded Mainnet channel with an explicitly approved small cap; show contract ID and rate.
3. Speak a known phrase; show live captions, sign, HTTP 402 credential verification and first cumulative payment.
4. Speak another known phrase; observe increment. Pause and speak an unsupported phrase; observe no incremental charge and caption fallback.
5. End session, settle on chain, show actual confirmation and token balances/refund in explorer.
6. Execute the machine client using repo command to prove the paid API works independently of UI. Show measured metrics and repo link.

Submission: public repository with full source code, clean README, .env.example, rights notice, Mainnet contract IDs + actual tx hashes, evidence screenshots, demo video, online URL if deployed, local run instructions, test commands, API documentation, limitations and roadmap. Official event listing could not be directly accessed during planning; secondary listing reports working product, innovation, market fit and code quality, with December 29, 2026 submission deadline. Verify exact rules and UTC cutoff with organiser before submission.

## 12. Business model and expansion

Start with institution-funded pay-as-you-go, not direct charges to Deaf recipients. Charge based on supported active seconds; show transparent caps and refunds. Consider sponsored accessibility credits and monthly invoice/replenishment after pilot data. Market assumptions to validate: actual BSL user preference, institution procurement, usage patterns, accurate cost per supported minute, willingness to pay, data/privacy constraints. Conduct co-design with Deaf users and qualified interpreters; compensate contributors and collect permission before claiming results.

The longer-term product is a communication API other services and autonomous agents integrate into reception kiosks, educational platforms and online events. Sign-to-speech and truly continuous model-driven signing are separate R&D workstreams; do not present them as already working.

## 13. Codex master instruction

Paste or attach this document at the root of the new repository. Start Codex with:

> You are the senior product engineer and security-minded technical lead for Conva. Implement the specification in CONVA_BUILD_PLAN.md as a real, reproducible product, not a mock landing page. Follow the milestones in order, beginning with Milestone 0 and the Stellar Mainnet vertical slice in Milestone 1. Read the official Stellar MPP SDK, agentic payments guide, pinned one-way-channel contract and applicable ASR docs before coding; confirm actual installed APIs and peer dependencies. Do not invent SDK methods, transaction hashes, licences, translation accuracy, user studies or successful tests. Use strict TypeScript, explicit validation, BigInt base units, isolated secrets, a durable atomic voucher store and tests for every payment invariant. Target Stellar Mainnet (stellar:pubnet) from day one; no Testnet deployment phase. Run local contract/SDK tests and read-only Mainnet RPC simulation first, then request explicit approval for exact real XLM fees, account funding and USDC channel deposit before any submission. Restrict the early Mainnet demonstration to isolated, capped, founder-only accounts; never accept customer funds with the experimental unaudited contract before independent security review/audit. Clearly distinguish local preview from genuine Mainnet MPP mode. No private keys committed, generated unreviewed signing, misleading accessibility claims or decorative blockchain features. Build and validate each vertical slice with actual commands; inspect failures, fix root causes, rerun, and create a separate authentic Git commit for each completed stage (small logical commits, no fabricated history or authorship). Follow the mandatory Git workflow and commit sequence in section 10. Maintain docs/implementation-status.md and report commit hashes, actual test results, blockers and next acceptance gate. If any credentials, licensed clips, approved logo, external service access or material decision are missing, explicitly tell the user exactly what input is required, why, the recommended option and how to configure it safely; continue independent work and never fake success. Follow the user-input protocol in section 10. Work until the current milestone passes its acceptance gate or state exactly what is externally blocked. Start by inspecting the repository and environment, drafting AGENTS.md and the implementation checklist, then implement and test the first milestone. No emojis in code. Deliver a professional, human-centred interface in the specified warm brown and cream palette (section 7), using the approved original Conva logo asset. Avoid generic crypto UI, gradients and stock branding.

## 14. Reference sources (verify again during implementation)

- Official Stellar MPP SDK: https://github.com/stellar/stellar-mpp-sdk
- Stellar Mainnet fee documentation: https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering
- Circle USDC overview and asset information: https://developers.circle.com/stablecoins/what-is-usdc
- Stellar agentic payment resources: https://github.com/stellar/ecosystem-resources/blob/main/agentic-payments/README.md
- Stellar experimental one-way-channel (includes unaudited warning and refund lifecycle): https://github.com/stellar-experimental/one-way-channel
- Deepgram streaming docs: https://developers.deepgram.com/docs/live-streaming-audio
- Deepgram endpointing and interim results: https://developers.deepgram.com/docs/understand-endpointing-interim-results
- WFD/WASLI signing avatar guidance: https://wfdeaf.org/wfd-wasli-issue-statement-signing-avatars/
- British Deaf Association: https://bda.org.uk/wfd-wasli-use-signing-avatars/
- RNID AI and BSL: https://rnid.org.uk/2025/12/ai-and-british-sign-language/
- SignBSL embedding and AI data permission notes: https://www.signbsl.com/about
- Event: https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail
- Event partner: https://www.risein.com/programs/stellar-hacks-full-orbit
- Secondary competition criteria listing: https://competehub.dev/en/competitions/dorahacksstellar-hacks-full-orbit

**Decisions made for this specification:** English-to-BSL first; institution-funded routine enquiries; phrase-level reviewed clips before avatar R&D; Deepgram as the initial streaming ASR adapter; Next.js + persistent Node API + Postgres; illustrative per-active-second rate of 0.001 USDC; Mainnet-first controlled experimental channel with explicit capped spend approval, local tests and no public customer funds before independent security review/audit; no claim that rights, review, deployment, accuracy, or market validation have already been obtained. The warm-brown visual direction, original Conva identity, staged Git commits and user-input checkpoints are now explicit user requirements. The user approved the palette and primary logo. The matching standalone icon and favicon are derivative brand assets; verify their small-size appearance during implementation. Other decisions are recommendations for user approval and iteration.
