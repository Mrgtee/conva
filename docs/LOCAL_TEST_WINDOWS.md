# Local development and testing on Windows

The source ZIP is a source-only export; it contains no `.git` folder, private keys, dependencies or build caches. The separate Git bundle preserves the real development history (original author metadata included). Choose whichever handoff matches your workflow. Importing reviewed source locally is different from rewriting old commit authors.

## 1. Set up and run

Install Node.js **24.x LTS** and Git for Windows if not present. Extract the ZIP and open the `conva` folder in VS Code or PowerShell. From the folder containing `package.json`:

```powershell
node -v
git --version
npm ci
npm run typecheck
npm test
npm run build
npm run demo
```

Leave the terminal running. Open <http://127.0.0.1:3000> for the studio and <http://127.0.0.1:3001/health> for the local API. Press Ctrl+C to stop. Use `npm run dev` if you only need the web studio; the hosted-style free endpoint is also available on port 3000. No credentials or blockchain funds are required for this preview.

### Manual acceptance checks

- Type `one`, `two`, `three`: a real attributed local BSL video plays.
- Type `hello` and `thank you`: a free publisher-provided reference appears; if the external player is unavailable, the original source link remains accessible.
- Type `not one` or another unsupported utterance: caption-only, no sign substitution, zero charge.
- Click Start microphone, allow the browser permission, then speak a standalone supported utterance. Browser support and online speech services can vary; use text if unavailable. Stop the mic when finished.
- Test the mobile viewport and keyboard controls; video attribution and limitations should remain visible.

In a second PowerShell terminal, test both API entry points:

```powershell
$body = @{ text = 'one' } | ConvertTo-Json
Invoke-RestMethod -Uri 'http://127.0.0.1:3001/v1/interpret' -Method POST -ContentType 'application/json' -Body $body
Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/interpret' -Method POST -ContentType 'application/json' -Body $body
```

For automatic browser tests after building:

```powershell
npx playwright install chromium
npm run test:ui
```

## 2. Inputs for the real settlement demonstration

The following are not required for the preview; they are required to prove the complete Stellar portion.

1. **Reachable Stellar Mainnet RPC** from a provider you control. Configure `STELLAR_RPC_URL` in a private local file, not in the repository or chat if the URL contains a key. Test the endpoint without spending:

   ```powershell
   $body = @{jsonrpc='2.0'; id=1; method='getNetwork'} | ConvertTo-Json -Compress
   $response = Invoke-RestMethod -Uri $env:STELLAR_RPC_URL -Method POST -ContentType 'application/json' -Body $body
   $response.result.passphrase
   ```

   Expected: `Public Global Stellar Network ; September 2015`.

2. **Dedicated Mainnet wallet funding**: fresh funder and recipient addresses, separate commitment key, enough XLM for ledger reserves and simulated network fees, and **up to 0.10 native Stellar USDC** for a founder-only demonstration. Confirm exact XLM amounts and transaction limits after simulation; 0.10 USDC is the deposit cap, not a fee estimate. Do not fund a wallet or sign anything until its purpose and recipients are verified. Use the [contract runbook](../contracts/README.md). Do not share seed phrases, private keys or the private env file.
3. **Deepgram API key**, optional for the browser preview but needed for the server streaming speech path. Keep it in a private local environment as `DEEPGRAM_API_KEY`. Use a generated separate operator token. The README explains how to start the relay. Do not place any secret in a `NEXT_PUBLIC_` variable.
4. **BSL linguistic review** is needed before charging real customers for interpretation. The current source-labelled videos and dictionary references remain a free preview; the fixed developer payment demonstration is separate and explicitly labelled.

## 3. Push from your local machine after reviewing

If using the clean source ZIP, it does **not** carry the historical Git identity. Set your normal Git identity on your local repo, review all files, then create a real review/import commit. Do not force-push. Do not pretend an imported project was authored manually or fabricate an earlier commit history.

```powershell
git init -b main
git config user.name "YOUR GITHUB NAME"
git config user.email "YOUR VERIFIED GITHUB EMAIL"
git remote add origin https://github.com/Mrgtee/conva.git
git ls-remote origin
```

Only if the remote is still empty, stage and inspect the snapshot, then commit and push:

```powershell
git add .
git status --short
git diff --cached --stat
git commit -m "chore: import reviewed Conva application baseline"
git push -u origin main
```

This is a single honest import; subsequent real changes can be made and tested in separate commits. To preserve the original staged history instead, clone the provided Git bundle, configure your own identity for new commits, remove the bundle's temporary local `origin`, add the actual GitHub remote, inspect the remote, and push only after confirming the repository is empty. Existing author metadata stays authentic.

## 4. Deploy after testing

See [Vercel deployment runbook](VERCEL_DEPLOYMENT.md). The live web preview and free lookup API can deploy without blockchain or Deepgram secrets. The separately controlled Mainnet API is not deployed as a public payment service; its durable voucher store cannot run safely on temporary serverless storage.
