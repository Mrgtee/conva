# Deployment

Conva's Next.js frontend can be deployed on Vercel, while the live signing backend requires persistent payment storage and protected signing credentials.

## Frontend

1. Import the reviewed GitHub repository at [Vercel](https://vercel.com/new/import). Select Next.js, Node.js 24.x, the repository root, install command `npm ci` and build command `npm run build`.
2. For free reference access, no provider or blockchain credentials are needed. This endpoint does not charge payments.
3. To connect the actual live backend, configure the server-side `CONVA_API_URL` to its verified HTTPS endpoint. Configure `NEXT_PUBLIC_CONVA_AUDIO_WS` only if the authorized speech relay is hosted securely.
4. Verify the deployment on phone, tablet and laptop, including captions, sign playback, session authorization and the configured live signing path.

Never put SignStream secrets, wallet keys, MPP secrets or private databases in the frontend bundle or repository.

## Live backend

Run the authenticated Fastify API on a durable, controlled server with persistent transactional storage. Existing active-channel databases must be migrated consistently; restarting with empty payment ledgers creates an incorrect cumulative history. Protect the commitment signer, operator token and signing-provider credentials. Keep other wallet keys offline for explicitly authorized administrative transactions.

Vercel's serverless filesystem is ephemeral, so the existing SQLite stores should not be written to a Vercel Function's local disk. Use a persistent backend or migrate to a database with equivalent atomic transaction and recovery semantics before opening a hosted paid service.

Actual Mainnet functionality has been verified locally. Do not claim that a deployed frontend performs live paid signing until its backend connection and authenticated product flow are verified.

- [Next.js deployments on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)
- [Vercel runtimes](https://vercel.com/docs/functions/runtimes)
- [Vercel WebSockets](https://vercel.com/docs/functions/websockets)
