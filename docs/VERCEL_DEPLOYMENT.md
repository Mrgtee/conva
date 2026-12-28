# Deployment

Conva runs as a Next.js application on Vercel with server-only credentials and a dedicated Supabase PostgreSQL database for Stellar MPP payment state. A persistent Fastify server with SQLite remains supported for local development or self-hosting.

## Vercel and Supabase

1. Import this repository in Vercel (Next.js, Node.js 24.x, root directory, npm ci and npm run build).
2. Create a dedicated Supabase project and apply [the store schema](../supabase/schema.sql) through the SQL editor or migrations. The table has row-level security and no anonymous/authenticated access. Only the server-side service role can read and modify its state.
3. Set the following environment variables for **Production only**. Do not expose any secret with a NEXT_PUBLIC_ prefix.

| Variable                                                         | Purpose                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| SUPABASE_URL                                                     | Dedicated project URL                                  |
| SUPABASE_SECRET_KEY                                              | Server-only Supabase secret or legacy service-role key |
| STELLAR_RPC_URL                                                  | HTTPS Stellar Mainnet RPC endpoint                     |
| STELLAR_CHANNEL_CONTRACT                                         | Verified funded payment channel                        |
| STELLAR_FUNDER, STELLAR_RECIPIENT, STELLAR_COMMITMENT_PUBLIC_KEY | Public channel participants                            |
| STELLAR_COMMITMENT_SECRET                                        | Dedicated voucher signer only                          |
| MPP_SECRET_KEY                                                   | MPP challenge authentication secret                    |
| SIGNSTREAM_PUBLISHABLE_KEY, SIGNSTREAM_SECRET_KEY                | SignStream credentials                                 |
| CONVA_OPERATOR_TOKEN                                             | Long, independent sponsor session credential           |
| CONVA_SESSION_CAP_UNITS                                          | Cumulative USDC base-unit cap                          |
| CONVA_LIVE_MAX_REQUESTS                                          | Approved maximum provider requests                     |
| CONVA_ENABLE_LIVE_SIGNSTREAM                                     | Set to 1 only after migration and verification         |

Keep the funder and recipient private keys offline. Browser speech recognition requires no separate speech relay; the optional WebSocket relay needs a persistent host.

## Cut over an existing funded channel

Never run two independent voucher issuers for one channel. Stop the local paid API and disable its live signing before migration. Back up both SQLite databases to private storage and reconcile their cumulative amounts, pending transactions and provider counts. Keep the hosted live feature disabled until the ledger is imported.

Load the existing private runtime configuration and the new database credentials into Node, then run the migration explicitly:

```bash
CONVA_MIGRATION_APPROVED=1 node --env-file=.env --env-file=/path/to/private/wallet.env --env-file=/path/to/private/hosting.env --experimental-strip-types scripts/migrate-hosted.ts
```

The migration copies the existing client and server state into a fresh project in one database transaction, then verifies each record. It refuses a previously initialized destination and unresolved local state. Do not re-enable the old local issuer after cutover. A serverless interruption may leave a durable generation lock or pending payment; reconcile against the provider and Stellar before manually clearing anything.

Deploy the reviewed commit. Confirm that the authenticated session reports the same cumulative total, provider count and on-chain settlement. Test free references, unauthorized requests, and one explicitly authorized generated message on the deployed site. Do not claim that live payment works until this is verified.

## Separate HTTPS backend

For self-hosting, run the Fastify API on a persistent server with transactional SQLite storage, then configure the Vercel frontend with its HTTPS CONVA_API_URL when using the self-hosted proxy locally. Never use Vercel's ephemeral filesystem as a payment ledger.

- [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)
- [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)
