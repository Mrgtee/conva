# Soroban payment channel

Conva uses the Apache-2.0 upstream `stellar-experimental/one-way-channel` implementation at commit `25dea1b303495a7a4184af7605bbb7671ff08da6`, vendored under `upstream-channel/` with its original license and test sources. It is not an independently audited contract. Do not accept third-party funds or large deposits.

## Reproduce the build

Install Rust 1.101.0 with `wasm32v1-none` support. From the repository root:

```sh
rustup target add wasm32v1-none
cd contracts/upstream-channel
cargo build --release --target wasm32v1-none --locked -p channel
cargo test --locked -p channel
```

The compiled release artifact used by the preparation tooling is `contracts/wasm/channel.wasm` with SHA-256 `cd17a410e043e2346cbe541c9299c6eb4ccc396b4f7219c3b3e6b9ba431bc2f7`. Exact compiler and dependency versions matter; do not substitute arbitrary on-chain hashes. Local upstream contract tests passed 26/26, including close, settlement, invalid signature, refunds and waiting-period scenarios, on 28 December 2026. These tests are not an independent security audit. The actual Mainnet deployment and settlement are documented in the root [README](../README.md#stellar-mainnet-evidence).

The MPP integration is Mainnet-first and pins the native USDC issuer/token. On-chain provisioning and close must use a dedicated founder-only account and review exact spending limits before broadcasting. The founder channel was deployed and partially settled on Mainnet; see the [verified transaction evidence](../README.md#stellar-mainnet-evidence). The runbook below describes how to reproduce the procedure with your own dedicated accounts.

## Founder-only Mainnet preparation

`node scripts/wallets.mjs <private-path-outside-repo>` prepares isolated public addresses and a private configuration file without contacting the chain. Protect and back up that file; never post it or upload it to a repository. On Windows prefer a password-protected wallet/keystore with user-controlled backup.

Use a verified public-network RPC URL and configure public addresses plus an explicitly selected `STELLAR_MAX_FEE_STROOPS`. Source accounts need XLM reserves and USDC trustlines. The unsigned planning command (`node --env-file=<private-env> --experimental-strip-types scripts/mainnet.ts <trustline|upload|open|close> <private-plan.json>`) will verify the network, read current fees, simulate Soroban operations, and output the exact hash, fee, source, parameters and expiry. It does not broadcast. Opening is capped at 0.10 USDC and uses a separate commitment key.

Only after specific human approval of the exact transaction, amount, addresses, risk and fee may the operator call `node --env-file=<private-env> --experimental-strip-types scripts/mainnet.ts broadcast <private-plan.json> <approved-hash>`. It verifies the exact XDR hash, source, expiry, fee ceiling and signer before broadcasting once; it waits for confirmation and never blindly retries. The approval must be real and separate, not implied by invoking a build. No funds or keys are committed.
