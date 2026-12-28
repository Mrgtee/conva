# Vercel deployment runbook

## Web preview and free API

The Next.js application and its credential-free `POST /api/interpret` endpoint are deployable as a normal Vercel Next.js project. No blockchain wallet, cryptocurrency, Deepgram key or other secret should be needed for the public preview. The browser speech feature may use the browser provider if available; typing always works. A Vercel deployment is not proof of on-chain activity.

1. Complete the [local Windows workflow](LOCAL_TEST_WINDOWS.md) and push your reviewed code to `Mrgtee/conva`.
2. At <https://vercel.com/new/import>, import the GitHub repository in the intended Vercel account/team. Select Next.js, repository root, production branch `main`, Node.js **24.x**, install `npm ci`, build `npm run build` and the default output directory. Do not configure funded Mainnet keys in this public project.
3. Keep `CONVA_ENABLE_MAINNET_DEMO` unset/disabled. Leave `NEXT_PUBLIC_CONVA_AUDIO_WS` unset unless a separately authenticated, verified WSS endpoint is ready. Deploy. Confirm the actual production URL and test a real sign reference, unknown-utterance fallback, mobile layout, and `/api/interpret` from the URL. Use the actual URL in the submission only after verification.
4. Configure normal deployment checks from the supplied GitHub Actions workflow. Do not add a Vercel personal token to Git or any client-side variable.

## Payment and speech backend

The founder payment path is deliberately a controlled local Fastify service, using a transactional SQLite store for replay protection and durable voucher state. Vercel Functions use ephemeral local storage; never move this payment DB to `/tmp` or an in-memory substitute. A production backend requires external durable storage with atomic update semantics, independent review, a qualified BSL review, and founder-only explicit setup/funding authorization, plus authenticated secure WebSocket handling. Vercel's WebSocket support is available, but the current relay must be adapted and separately tested before it becomes a hosted service. Do not claim a live payment integration from a web-only deployment.

For the hackathon, the public web UI can show the confirmed chain evidence. The founder-only live backend has actually generated novel BSL, accepted a metered voucher and settled on Mainnet. To connect the Vercel UI to live signing, deploy that authenticated backend to a durable HTTPS host with private persistent storage and set CONVA_API_URL only on the Vercel server. The current local API binds loopback and is not exposed publicly. Do not claim the Vercel site itself performs paid live signing until that connection is verified.

Official references:

- [Deploying Git repositories](https://vercel.com/docs/git)
- [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)
- [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- [Function runtimes and ephemeral filesystem](https://vercel.com/docs/functions/runtimes)
- [WebSocket support](https://vercel.com/docs/functions/websockets)
