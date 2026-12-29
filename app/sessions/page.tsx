"use client";
import { useEffect, useState } from "react";
import { formatUsdc } from "../../src/domain/pricing";
import { parseOrganisationDeposit } from "../../src/domain/organisation-funding";

type Plan = {
  status: string;
  label?: string;
  funder?: string;
  channel?: string;
  capUnits?: string;
  feeStroops?: string;
  hash?: string;
  xdr?: string;
  expires?: number;
  recipient?: string;
  currency?: string;
  network?: string;
  rateUnitsPerMillisecond?: string;
  refundWaitingLedgers?: number;
  chainStatus?: string;
};
type ExitPlan = {
  method: string;
  status: string;
  funder?: string;
  transactionHash?: string;
  transactionXdr?: string;
  feeStroops?: string;
  network?: string;
  hash?: string;
  chainStatus?: string;
};
type Session = {
  role: "founder" | "organisation" | "viewer";
  organisationChannels?: string[];
  channel?: string;
  label?: string;
  orgStatus?: string;
  organisationFundingEnabled: boolean;
  inviteRemaining?: number;
  plan?: Plan;
};
export default function Sessions() {
  const [publicSignup, setPublicSignup] = useState<boolean | null>(null);
  const [orgLabel, setOrgLabel] = useState("");
  useEffect(() => {
    fetch("/api/register", { cache: "no-store" })
      .then((r) => r.json())
      .then((r) => setPublicSignup(r.enabled === true))
      .catch(() => setPublicSignup(null));
  }, []);
  const [deposit, setDeposit] = useState("1.00");
  const [exitPlan, setExitPlan] = useState<ExitPlan | null>(null);
  const [exitConsent, setExitConsent] = useState(false);
  const [token, setToken] = useState(""),
    [session, setSession] = useState<Session | null>(null),
    [plan, setPlan] = useState<Plan | null>(null);
  const [label, setLabel] = useState(""),
    [requests, setRequests] = useState(2),
    [hours, setHours] = useState(24),
    [issued, setIssued] = useState(""),
    [revoke, setRevoke] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(
      "Enter your sponsor or organisation onboarding code.",
    ),
    [wallet, setWallet] = useState(""),
    [consent, setConsent] = useState(false);
  async function api(action?: Record<string, unknown>, accessCode = token) {
    const response = await fetch("/api/session", {
      method: action ? "POST" : "GET",
      headers: {
        "x-conva-operator-token": accessCode,
        "content-type": "application/json",
      },
      body: action ? JSON.stringify(action) : undefined,
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error ?? "Session service unavailable");
    return data;
  }
  async function perform(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Request could not be confirmed",
      );
    } finally {
      setBusy(false);
    }
  }
  async function connect() {
    await perform(async () => {
      const s = (await api()) as Session;
      setConsent(false);
      setSession(s);
      setPlan(s.plan ?? null);
      setDeposit(
        s.plan?.capUnits ? formatUsdc(BigInt(s.plan.capUnits)) : "1.00",
      );
      setIssued("");
      setMessage(
        s.role === "viewer"
          ? "Your access code is ready to use."
          : "Session management connected.",
      );
    });
  }
  async function create(action: string) {
    await perform(async () => {
      const r = await api({ action, label, maxRequests: requests, hours });
      setIssued(r.token);
      setMessage("Access code created. Copy it now and share it privately.");
    });
  }
  async function registerSelf() {
    await perform(async () => {
      const { requestAccess, getNetworkDetails, signMessage } =
        await import("@stellar/varial-sdk");
      const wallet = await requestAccess();
      if (wallet.error || !wallet.address)
        throw new Error("Connect a Stellar wallet using Varial/Freighter.");
      const network = await getNetworkDetails();
      if (
        network.error ||
        network.networkPassphrase !==
          "Public Global Stellar Network ; September 2015"
      )
        throw new Error("Switch your wallet to Stellar Mainnet.");
      const register = async (body: Record<string, unknown>) => {
        const r = await fetch("/api/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const v = await r.json();
        if (!r.ok) throw new Error(v.error);
        return v;
      };
      const challenge = await register({
        action: "challenge",
        wallet: wallet.address,
        label: orgLabel,
      });
      const signed = await signMessage(challenge.message, {
        address: wallet.address,
        networkPassphrase: network.networkPassphrase,
      });
      if (signed.error || !signed.signedMessage)
        throw new Error("Wallet ownership verification was cancelled.");
      const result = await register({
        action: "register",
        challenge: challenge.challenge,
        signature: signed.signedMessage,
      });
      setToken(result.token);
      setWallet(wallet.address);
      const connected = (await api(undefined, result.token)) as Session;
      setSession(connected);
      setPlan(connected.plan ?? null);
      setDeposit(
        connected.plan?.capUnits
          ? formatUsdc(BigInt(connected.plan.capUnits))
          : "1.00",
      );
      setConsent(false);
      setMessage(
        "Your organisation is connected. Copy your private admin code, then use the funding section below to choose a budget.",
      );
    });
  }
  async function walletConnect() {
    await perform(async () => {
      const { requestAccess, getNetworkDetails } =
        await import("@stellar/varial-sdk");
      const result = await requestAccess();
      if (result.error || !result.address)
        throw new Error(
          "Connect a Stellar wallet using the Freighter/Varial browser extension.",
        );
      const network = await getNetworkDetails();
      if (
        network.error ||
        network.networkPassphrase !==
          "Public Global Stellar Network ; September 2015"
      )
        throw new Error("Switch your wallet to Stellar Mainnet.");
      setWallet(result.address);
      setConsent(false);
      setMessage(
        "Wallet connected. Review the proposed deposit before signing.",
      );
    });
  }
  async function prepare() {
    await perform(async () => {
      parseOrganisationDeposit(deposit);
      const p = await api({ action: "prepare", funder: wallet, deposit });
      if (p.capUnits) setDeposit(formatUsdc(BigInt(p.capUnits)));
      setPlan(p);
      setConsent(false);
      setMessage(
        "Review the exact deposit, recipient and network fee. Nothing has been sent.",
      );
    });
  }
  async function sign() {
    await perform(async () => {
      if (!plan?.xdr || !plan.network || !consent)
        throw new Error("Review and accept the funding proposal first.");
      const { signTransaction } = await import("@stellar/varial-sdk");
      const r = await signTransaction(plan.xdr, {
        networkPassphrase: plan.network,
        address: plan.funder,
      });
      if (r.error || !r.signedTxXdr)
        throw new Error("Transaction not signed. No payment submitted.");
      const next = await api({ action: "submit", signedXdr: r.signedTxXdr });
      setPlan(next);
      setMessage(
        next.status === "active"
          ? "Your funded organisation session is active."
          : "Funding submitted. Check confirmation; do not send again.",
      );
      if (next.status === "active") {
        setSession(await api());
        setLabel("");
      }
    });
  }
  async function confirm() {
    await perform(async () => {
      const next = await api({ action: "confirm" });
      setPlan(next);
      if (next.status === "active") {
        setSession(await api());
        setMessage("Your funded organisation session is active.");
      } else
        setMessage(
          "Funding status: " +
            (next.chainStatus ?? next.status) +
            ". Check again without resubmitting.",
        );
    });
  }
  async function prepareLifecycle(method: string) {
    await perform(async () => {
      const r = (await api({ action: "prepare_exit", method })) as ExitPlan;
      setExitPlan(r);
      setExitConsent(false);
      setMessage("Review the wallet transaction before authorizing it.");
    });
  }
  async function signLifecycle() {
    await perform(async () => {
      if (!exitPlan?.transactionXdr || !exitConsent)
        throw new Error("Review the transaction first.");
      const { signTransaction } = await import("@stellar/varial-sdk");
      const r = await signTransaction(exitPlan.transactionXdr, {
        networkPassphrase: exitPlan.network,
        address: exitPlan.funder,
      });
      if (r.error || !r.signedTxXdr) throw new Error("Transaction not signed.");
      setExitPlan(
        await api({ action: "submit_exit", signedXdr: r.signedTxXdr }),
      );
      setMessage(
        "Transaction submitted. Check confirmation without resending.",
      );
    });
  }
  async function checkLifecycle() {
    await perform(async () => {
      const r = await api({ action: "confirm_exit" });
      setExitPlan(r);
      setMessage(
        r.status === "confirmed"
          ? "Transaction confirmed on Stellar."
          : "Transaction status: " + (r.chainStatus ?? r.status),
      );
    });
  }
  function openWorkspace() {
    sessionStorage.setItem("conva:transfer-session", token);
    location.href = "/#workspace";
  }
  const owner =
    session &&
    (session.role === "founder" ||
      (session.role === "organisation" && session.orgStatus === "active"));
  return (
    <main className="site-shell">
      <header className="nav">
        <a href="/" className="brand">
          <img src="/brand/conva-logo.png" alt="Conva" />
        </a>
        <a href="/#workspace" className="nav-action">
          Signing workspace ↗
        </a>
      </header>
      <section className="session-page">
        <div className="eyebrow">
          <span className="live-dot" /> SPONSORED ACCESS · STELLAR
        </div>
        <h1>Signing for your organisation.</h1>
        <p className="session-intro">
          Fund a shared signing budget for your reception, classroom or service
          desk. Your organisation pays for generated signing time; staff and
          visitors do not need their own wallet.
        </p>
        {!session && (
          <div className="organisation-onboarding">
            <ol
              className="organisation-steps"
              aria-label="Organisation setup steps"
            >
              <li className="card">
                <span>01</span>
                <strong>Create</strong>
                <p>
                  Register with your wallet, or use an existing onboarding code.
                </p>
              </li>
              <li className="card">
                <span>02</span>
                <strong>Fund</strong>
                <p>
                  Choose a 0.50–1.00 USDC budget and approve the exact wallet
                  transaction.
                </p>
              </li>
              <li className="card">
                <span>03</span>
                <strong>Invite</strong>
                <p>
                  Create limited access codes for your staff and start signing.
                </p>
              </li>
            </ol>
            {publicSignup === false && (
              <p className="notice">
                The organisation pilot is currently invite-only. If you have an
                onboarding code from Conva, enter it below. Staff and visitors
                can use a code supplied by their organisation.
              </p>
            )}
            {publicSignup === null && (
              <p className="small">
                Checking registration availability. Existing access codes can
                still be used below.
              </p>
            )}
          </div>
        )}
        <div className="card session-manager" id="connect-session">
          {publicSignup && !session && (
            <div className="issued-code">
              <h2>Create or recover an organisation</h2>
              <p>
                First, you'll need a Varial (formerly Freighter) browser wallet
                on Stellar Mainnet with at least 0.50 USDC and XLM for the
                network fee. Create your private admin code by verifying wallet
                ownership. No payment is made during registration.
              </p>
              <label htmlFor="new-org-label">Organisation name</label>
              <input
                id="new-org-label"
                value={orgLabel}
                maxLength={80}
                onChange={(e) => setOrgLabel(e.target.value)}
                placeholder="Organisation name"
              />
              <button
                className="primary"
                disabled={busy || !orgLabel.trim()}
                onClick={registerSelf}
              >
                Create or recover organisation code
              </button>
              <p className="small">
                After registration, save your admin code and review funding. You
                can recover the same code by verifying your wallet again.
              </p>
            </div>
          )}
          <h2>Already have a code?</h2>
          <p>
            Organisation admins: enter your private admin or onboarding code.
            Staff and visitors: enter the access code your organisation shared.
          </p>
          <label htmlFor="manage-token">Session or onboarding code</label>
          <input
            id="manage-token"
            type="password"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setSession(null);
              setPlan(null);
              setIssued("");
              setWallet("");
              setConsent(false);
              setExitPlan(null);
              setExitConsent(false);
            }}
            autoComplete="off"
            placeholder="Enter your private code"
          />
          <button
            className="primary"
            disabled={busy || token.length < 32}
            onClick={connect}
          >
            Connect
          </button>
          {token.length >= 32 && (
            <button
              className="secondary"
              onClick={() =>
                navigator.clipboard
                  .writeText(token)
                  .then(() =>
                    setMessage("Session code copied. Keep it private."),
                  )
                  .catch(() =>
                    setMessage("Select and copy the session code manually."),
                  )
              }
            >
              Copy my session code
            </button>
          )}
          <p role="status" className="notice">
            {message}
          </p>
          {session && (
            <div className="session-summary">
              <strong>
                {session.label ??
                  (session.role === "founder"
                    ? "Founder sponsor"
                    : session.role === "viewer"
                      ? "Viewer access"
                      : "Organisation")}
              </strong>
              <span className="pill">{session.orgStatus ?? session.role}</span>
              {session.channel && (
                <a
                  className="explorer-link"
                  href={
                    "https://stellar.expert/explorer/public/contract/" +
                    session.channel
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  View Stellar channel ↗
                </a>
              )}
            </div>
          )}
          {session?.role === "organisation" &&
            session.orgStatus !== "active" &&
            session.organisationFundingEnabled && (
              <a className="primary" href="#fund-organisation">
                Continue to funding ↗
              </a>
            )}
          {session?.channel && (
            <button className="secondary" onClick={openWorkspace}>
              Use signing workspace
            </button>
          )}
          {!session && (
            <p className="small">
              Just exploring? <a href="/#workspace">Try free BSL references</a>{" "}
              without a wallet or access code.
            </p>
          )}
        </div>
        {owner && (
          <div className="card session-manager" id="invite-team">
            <h2>Invite your team</h2>
            <p>
              Create a code for a staff member or visitor, choose how many
              translations they can generate and when access expires. They can
              enter the code in Conva's signing workspace without a wallet;
              usage comes from your organisation's funded budget.
            </p>
            <label htmlFor="invite-label">Invite label</label>
            <input
              id="invite-label"
              value={label}
              maxLength={80}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Reception team"
            />
            <div className="session-fields">
              <label>
                Maximum translations
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={requests}
                  onChange={(e) => setRequests(Number(e.target.value))}
                />
              </label>
              <label>
                Valid for hours
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={hours}
                  onChange={(e) => setHours(Number(e.target.value))}
                />
              </label>
            </div>
            <button
              className="primary"
              disabled={busy || !label.trim()}
              onClick={() => create("issue_viewer")}
            >
              Create access code
            </button>
            {session.role === "founder" &&
              session.organisationFundingEnabled && (
                <>
                  <p>
                    Invite a new organisation to create its own wallet-funded
                    pilot channel.
                  </p>
                  <button
                    className="secondary"
                    disabled={busy || !label.trim()}
                    onClick={() => create("invite_organisation")}
                  >
                    Create organisation onboarding code
                  </button>
                </>
              )}
            {session.role === "founder" &&
              !session.organisationFundingEnabled && (
                <p className="small">
                  Organisation wallet funding is available only when the
                  controlled pilot is enabled; viewer invites are ready now.
                </p>
              )}
            {session.role === "founder" &&
              !!session.organisationChannels?.length && (
                <div className="issued-code">
                  <h3>Organisation channels</h3>
                  {session.organisationChannels.map((channel) => (
                    <a
                      className="session-address"
                      key={channel}
                      href={
                        "https://stellar.expert/explorer/public/contract/" +
                        channel
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      {channel}
                    </a>
                  ))}
                  <p className="small">
                    The recipient operator must settle outstanding vouchers
                    before a funder refunds a channel.
                  </p>
                </div>
              )}
            {issued && (
              <div className="issued-code">
                <label htmlFor="issued-code">New private access code</label>
                <input id="issued-code" readOnly value={issued} />
                <button
                  className="secondary"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(issued)
                      .then(() => setMessage("Code copied. Share privately."))
                      .catch(() =>
                        setMessage("Select the code and copy it manually."),
                      )
                  }
                >
                  Copy code
                </button>
              </div>
            )}
            <label htmlFor="revoke-code">Revoke a viewer code</label>
            <input
              id="revoke-code"
              type="password"
              value={revoke}
              onChange={(e) => setRevoke(e.target.value)}
              placeholder="Viewer code"
            />
            <button
              className="secondary"
              disabled={busy || revoke.length < 32}
              onClick={() =>
                perform(async () => {
                  const r = await api({
                    action: "revoke_viewer",
                    token: revoke,
                  });
                  setMessage(
                    r.revoked
                      ? "Viewer access revoked."
                      : "Code was not found or is not yours.",
                  );
                  setRevoke("");
                })
              }
            >
              Revoke access
            </button>
          </div>
        )}
        {session?.role === "organisation" && session.orgStatus !== "active" && (
          <div className="card session-manager" id="fund-organisation">
            <h2>Fund your organisation</h2>
            {!session.organisationFundingEnabled ? (
              <p>
                New wallet-funded pilot sessions are not enabled. Contact Conva
                for sponsored access.
              </p>
            ) : (
              <>
                <p>
                  Connect a funded Stellar Mainnet wallet, select a USDC amount,
                  then review the exact deposit and XLM network fee. Signing
                  locks the USDC into your channel, not a recurring
                  subscription. Conva never requests your wallet private key.
                </p>
                <p className="small">
                  Controlled pilot: choose 0.50–1.00 USDC, 0.04 USDC per
                  generated second. The upstream channel contract is
                  experimental and unaudited. Do not deposit funds you cannot
                  afford to lock or lose. Unused balance can be refunded through
                  the contract after closing and its waiting period. Settlement
                  is separate.
                </p>
                <button
                  className="secondary"
                  disabled={busy || plan?.status === "submitted"}
                  onClick={walletConnect}
                >
                  Connect Stellar wallet
                </button>
                {wallet && <p className="session-address">{wallet}</p>}
                {wallet && plan?.status !== "submitted" && (
                  <>
                    <label htmlFor="organisation-deposit">Deposit (USDC)</label>
                    <input
                      id="organisation-deposit"
                      inputMode="decimal"
                      value={deposit}
                      disabled={
                        busy ||
                        (plan?.status === "prepared" &&
                          (plan.expires ?? 0) * 1000 > Date.now())
                      }
                      onChange={(event) => {
                        setDeposit(event.target.value);
                        setConsent(false);
                      }}
                    />
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={prepare}
                    >
                      Prepare funding transaction
                    </button>
                  </>
                )}
                {plan?.status === "prepared" && (
                  <div className="funding-review">
                    <h3>Review funding</h3>
                    <dl>
                      <dt>Deposit</dt>
                      <dd>{formatUsdc(BigInt(plan.capUnits ?? "0"))} USDC</dd>
                      <dt>Network fee (maximum)</dt>
                      <dd>{formatUsdc(BigInt(plan.feeStroops ?? "0"))} XLM</dd>
                      <dt>Recipient</dt>
                      <dd className="session-address">{plan.recipient}</dd>
                      <dt>Refund waiting period</dt>
                      <dd>{plan.refundWaitingLedgers} ledgers</dd>
                    </dl>
                    <label className="checkline">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>
                        I understand the experimental channel risk, exact
                        deposit and fee, and authorize this wallet transaction.
                      </span>
                    </label>
                    <button
                      className="primary"
                      disabled={busy || !consent}
                      onClick={sign}
                    >
                      Sign and submit funding
                    </button>
                  </div>
                )}
                {plan?.status === "submitted" && (
                  <>
                    <p>
                      Transaction:{" "}
                      <a
                        className="session-address"
                        href={
                          "https://stellar.expert/explorer/public/tx/" +
                          plan.hash
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        {plan.hash}
                      </a>
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={confirm}
                    >
                      Check confirmation
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
        {session?.role === "organisation" && session.orgStatus === "active" && (
          <div className="card session-manager">
            <h2>Close or recover a channel</h2>
            <p>
              Start closure with your funding wallet, wait 17,280 ledgers, then
              reclaim unused USDC after the recipient settles the latest signed
              voucher. No private key is sent to Conva.
            </p>
            <div className="session-fields">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => prepareLifecycle("close_start")}
              >
                Prepare closure
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => prepareLifecycle("refund")}
              >
                Prepare refund
              </button>
            </div>
            {exitPlan?.status === "prepared" && (
              <div className="funding-review">
                <h3>
                  {exitPlan.method === "refund"
                    ? "Refund unused balance"
                    : "Start channel closure"}
                </h3>
                <p>
                  Network fee: {formatUsdc(BigInt(exitPlan.feeStroops ?? "0"))}{" "}
                  XLM. This action is signed with your funding wallet.
                </p>
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={exitConsent}
                    onChange={(e) => setExitConsent(e.target.checked)}
                  />
                  <span>I authorize this exact wallet transaction.</span>
                </label>
                <button
                  className="primary"
                  disabled={busy || !exitConsent}
                  onClick={signLifecycle}
                >
                  Sign and submit
                </button>
              </div>
            )}
            {exitPlan?.status === "submitted" && (
              <button
                className="secondary"
                disabled={busy}
                onClick={checkLifecycle}
              >
                Check transaction confirmation
              </button>
            )}
            {exitPlan?.status === "confirmed" && (
              <p>
                Transaction confirmed.{" "}
                <a
                  className="text-link"
                  href={
                    "https://stellar.expert/explorer/public/tx/" + exitPlan.hash
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  View on Stellar ↗
                </a>
              </p>
            )}
            <a
              className="text-link"
              href="https://lab.stellar.org/"
              target="_blank"
              rel="noreferrer"
            >
              Open Stellar Lab ↗
            </a>
          </div>
        )}
      </section>
    </main>
  );
}
