# Live English-to-BSL signing (operator pilot)

Conva's live path uses [Signapse SignStream](https://docs.signapse.com/signstream/quick-start-rest), a generative English-to-BSL video API. Unlike the free reference catalogue, the provider receives new utterances and generates BSL media. The provider is external; this is not Conva's own trained BSL model. Finalized English speech or typed text is segmented into short utterances. Accuracy, latency, coverage and playback must be validated using live provider credentials and qualified Deaf BSL reviewers. It is not an interpreter replacement, especially for medical, emergency or legal decisions.

## Configuration (local, server only)

1. Create a SignStream developer key in https://stream.signapse.com/developer/keys and verify access, credit cost and licensing. Paste the publishable key and secret into the project's ignored .env, never in Git. Successful provider calls consume provider credits independently of Stellar payments.
2. Establish the dedicated Stellar Mainnet channel and native USDC trustlines using the unsigned simulation and individual transaction approval flow in contracts/README.md. Do not use third-party funds or a personal wallet. The experimental channel is not audited.
3. Set the verified channel ID in .env, along with the RPC, explicit fee cap and PRIVATE absolute SQLite paths for CONVA_DATA_DB and CONVA_CLIENT_DB outside the repository. The wallet preparation file, ~/.conva-demo.env, holds the commitment key and operator token. Do not copy the key into a browser or public deployment.
4. Agree a provider-credit request limit (CONVA_LIVE_MAX_REQUESTS, default ten), a founder-only USDC cap (at most 0.10 USDC, configured with CONVA_SESSION_CAP_UNITS; use a conservative 0.09 USDC cumulative cap after the first partial settlement) and enable CONVA_ENABLE_LIVE_SIGNSTREAM=1 only when both are authorized.
5. In WSL, start both the web application and authenticated local API with `npm run local`, or start the backend separately:

   ```bash
   node --env-file=.env --env-file="$HOME/.conva-demo.env" --experimental-strip-types scripts/api.ts
   ```

   In a second terminal, start Next.js with npm run dev. Enter the dedicated CONVA_OPERATOR_TOKEN into the Live AI signing control. It is not a wallet private key. Enable the consent checkbox, then speak or type. The optional Deepgram relay additionally requires DEEPGRAM_API_KEY and NEXT_PUBLIC_CONVA_AUDIO_WS=ws://127.0.0.1:3001/v1/audio; the browser speech recognition path does not need Deepgram.

## Billing

- The private backend requests actual generated MP4 from SignStream, downloads a bounded copy from an allowed provider origin, measures the movie duration, hashes the bytes and creates a metered MPP quote for 0.001 USDC per signed-video second.
- The session payer validates the exact amount, channel, cumulative total and network before signing the real Stellar voucher. A provider response or receipt failure pauses the live path; no fabricated clip, automatic duplicate charge, or unsupported sign is returned.
- A verified voucher is an off-chain authorization, not final on-chain settlement. The UI shows cumulative authorized USDC and distinguishes pending settlement. Use the separately approved `settle` operation to pay the latest voucher without closing the channel. A separate `close` operation refunds the unused balance and closes it. Reconcile balances after either operation.
- The prepared generation record and voucher state are stored locally, with a request identity tied to its transcript hash. A signed media URL lives in the operator database and is released to the user only after verified payment. URLs may expire; do not assume a replay renews them. No raw speech is placed on-chain.

## Status and hosting

The real provider adapter, metered preparation, MPP connection and player are implemented; mock adapter/duration tests, typecheck and production compilation are verified. **A real SignStream provider call succeeded on 28 December 2026.** The novel sentence “The bus is running late.” returned an MP4 of 1.567 seconds, SHA-256 `6cff46dd0a66625b74f18136332306289f75bc2e5ce1cfec5779533f3f0b40b7`. The subsequent live request “Please meet me at the station.” generated a 2.167-second BSL video, and the exact 0.002167 USDC voucher was accepted and recovered on retry without duplicate spend. [Mainnet settlement transaction](https://stellar.expert/explorer/public/tx/d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741) confirmed the recipient payout while leaving 0.097833 USDC in the open channel. The result has not been independently linguistically validated. The free reference workspace remains available without these dependencies. The live route fails closed until configured.

Vercel hosts the Next.js UI and same-origin proxy. The live backend needs a durable, controlled host with HTTPS, private credential storage and persistent SQLite or a transactional database. Never expose the current founder-only service to arbitrary users or third-party funds.
