# Organisation and team sessions

Conva offers two access models:

- **Sponsored viewer:** a founder or active organisation issues a private, expiring viewer code with 1–10 new translations. The viewer does not need a wallet. The sponsor's existing channel pays at that session's metered rate. A code can be revoked by its issuing owner.
- **Organisation pilot:** an approved organisation receives its own onboarding code. It connects a Stellar Mainnet wallet using the Varial (formerly Freighter) extension, selects a 0.50–1.00 USDC deposit, checks the exact amount and simulated XLM fee (up to 0.20 XLM for opening), and signs the Soroban funding transaction. Conva verifies the exact signed transaction and confirms the contract, participants, asset and pinned WASM on Mainnet before enabling signing. It never receives the funder's private key.

Open [/sessions](https://conva-ten.vercel.app/sessions) to manage codes, prepare funding and open the signing workspace. Codes are bearer credentials: share privately, not in public links or repositories. The founder's existing pilot rate is 0.001 USDC per generated second; organisation-funded pilot rate is 0.04 USDC per generated second. Signed vouchers authorize cumulative amounts on the organisation's own channel. They are not automatically settled on-chain.

## Register or recover an organisation

1. Open the Sessions page on a desktop browser with the [Varial/Freighter browser extension](https://varialwallet.com/) installed and unlocked. Select Stellar Mainnet. Ordinary mobile browsers do not provide the wallet extension interface; viewers can still use access codes on mobile and tablet.
2. For a new public registration, hold at least 0.50 native Stellar USDC in your wallet. Enter your organisation name and choose **Create or recover organisation code**.
3. Approve the wallet connection, then sign the ownership message. This is not a transaction and does not transfer funds.
4. Save the private admin code and continue to funding. If registration is interrupted, repeat the ownership check using the same wallet to recover its code. If your wallet is missing, locked, on the wrong network or has insufficient authorised USDC, Conva displays recovery instructions beside the registration button.

## Controlled pilot and provider credits

Enable `CONVA_ORGANISATIONS_ENABLED=1` only in the intended Vercel production environment after approving the 1 USDC deposit limit, organisation rate, provider budget and contract risk. Keep this disabled in preview. Founder invitation is supported. If CONVA_SELF_SERVICE_ENABLED=1 is additionally enabled, a limited three-wallet public pilot uses SEP-53 wallet ownership proof and a verified balance of at least 0.50 USDC before registration. This is not unrestricted consumer deposits; no transaction is sent during registration. The upstream channel is experimental and unaudited.

The pilot is capped at five wallet funding slots in total (three self-service); the recipient must have at least 5 USDC of available authorized trustline capacity before preparing a new funding transaction. The hosted provider budget is global across the founder and all organisations, initialized from the founder's already consumed requests. Per-code and per-channel limits are enforced atomically. Organisation signing requires at least 0.40 USDC remaining before generating and uses up to 100 characters per segment; actual video duration is measured before the exact voucher is signed. If a video exceeds the remaining budget it is not delivered or charged to the sponsor; upstream provider credits may still be consumed. Review credits and pricing before raising the global limit.

## Settlement and refund

The recipient operator must monitor closing channels and settle the latest accepted signed voucher before the 17,280-ledger refund window expires. The recipient's private key remains offline. To prepare an actual settlement from the hosted database, use:

```bash
node --env-file=.env --env-file=/path/to/private/wallet.env --env-file=/path/to/private/hosting.env --experimental-strip-types scripts/prepare-org-settlement.ts CHANNEL /private/settlement-plan.json
```

Review the exact transaction hash, amount, recipient and fee; only then run the existing approved `scripts/mainnet.ts broadcast` procedure with that plan and hash. No automatic payment or recipient key upload. The funder can start closure and request their remaining balance from the organisation dashboard using their own wallet, after the recipient has settled and the waiting period has elapsed. The contract also permits direct close/refund calls from Stellar Lab. Keep the onboarding code privately and do not operate the pilot unattended without settlement monitoring.

The organisation commitment key is derived from the server-side MPP secret and an independent random nonce. Preserve and securely back up the MPP secret for the life of funded channels; rotating it before closure prevents new vouchers on existing organisation channels. Do not store private keys in Git.
