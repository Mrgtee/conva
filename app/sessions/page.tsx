"use client";
import { useEffect, useState } from "react";
import { formatUsdc } from "../../src/domain/pricing";
import { parseOrganisationDeposit } from "../../src/domain/organisation-funding";
import {
  connectMainnetWallet,
  signatureText,
  within,
} from "../../src/domain/browser-wallet";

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
  const [publicSignup, setPublicSignup] = useState<
    boolean | "unavailable" | null
  >(null);
  const [orgLabel, setOrgLabel] = useState("");
  const [signupMessage, setSignupMessage] = useState(
    "Registration verifies wallet ownership. It does not charge you.",
  );
  const [signupError, setSignupError] = useState(false);
  useEffect(() => {
    fetch("/api/register", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("Registration service unavailable");
        const result = await r.json();
        if (typeof result.enabled !== "boolean")
          throw new Error("Unexpected registration status");
        setPublicSignup(result.enabled);
      })
      .catch(() => setPublicSignup("unavailable"));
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
  const [clock, setClock] = useState(0);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  useEffect(() => {
    if (plan?.status !== "prepared") return;
    const updateClock = () => setClock(Math.floor(Date.now() / 1000));
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [plan?.status, plan?.expires]);
  const secondsRemaining = plan?.expires
    ? Math.max(0, plan.expires - clock)
    : 0;
  const planExpired =
    plan?.status === "prepared" &&
    (!plan.expires || (clock > 0 && secondsRemaining === 0));
  async function api(action?: Record<string, unknown>, accessCode = token) {
    const response = await fetch("/api/session", {
      method: action ? "POST" : "GET",
      headers: {
        "x-conva-operator-token": accessCode,
        "content-type": "application/json",
      },
      body: action ? JSON.stringify(action) : undefined,
      cache: "no-store",
      signal: action ? undefined : AbortSignal.timeout(30000),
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
      setSubmissionUncertain(false);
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
    if (busy || !orgLabel.trim()) return;
    setBusy(true);
    setSignupError(false);
    try {
      const { sdk, address, networkPassphrase } =
        await connectMainnetWallet(setSignupMessage);
      const register = async (body: Record<string, unknown>) => {
        const r = await fetch("/api/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(25000),
          cache: "no-store",
        });
        const v = await r.json().catch(() => null);
        if (!r.ok || !v)
          throw new Error(
            v?.error ?? "Registration service unavailable. Try again.",
          );
        return v;
      };
      setSignupMessage("Preparing your wallet ownership check…");
      const challenge = await register({
        action: "challenge",
        wallet: address,
        label: orgLabel.trim(),
      });
      if (
        typeof challenge.message !== "string" ||
        typeof challenge.challenge !== "string"
      )
        throw new Error("Could not prepare wallet verification. Try again.");
      setSignupMessage(
        "Approve the ownership message in your wallet. No payment is requested.",
      );
      const signed = await within(
        sdk.signMessage(challenge.message, { address, networkPassphrase }),
        90000,
        "Wallet signature timed out. Open your wallet and try again.",
      );
      if (signed.error || !signed.signedMessage)
        throw new Error(
          signed.error?.message ||
            "Wallet ownership verification was cancelled. Try again.",
        );
      if (signed.signerAddress !== address)
        throw new Error(
          "The wallet account changed. Select the intended funding account and try again.",
        );
      setSignupMessage(
        "Verifying your signature and Mainnet USDC eligibility…",
      );
      const result = await register({
        action: "register",
        challenge: challenge.challenge,
        signature: signatureText(signed.signedMessage),
      });
      if (typeof result.token !== "string" || result.token.length < 32)
        throw new Error(
          "Registration response was incomplete. Verify your wallet again to recover your code.",
        );
      setToken(result.token);
      setWallet(address);
      setSignupMessage("Admin code created. Connecting your organisation…");
      const connected = (await api(undefined, result.token)) as Session;
      setSession(connected);
      setPlan(connected.plan ?? null);
      setDeposit(
        connected.plan?.capUnits
          ? formatUsdc(BigInt(connected.plan.capUnits))
          : "1.00",
      );
      setConsent(false);
      setSubmissionUncertain(false);
      setMessage(
        "Your organisation is connected. Copy your private admin code, then continue to funding.",
      );
    } catch (error) {
      setSignupError(true);
      setSignupMessage(
        error instanceof Error && error.name === "TimeoutError"
          ? "Registration service timed out. Try again to recover your code; no payment was sent."
          : error instanceof Error
            ? error.message
            : "Registration could not be confirmed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function walletConnect() {
    await perform(async () => {
      const { address } = await connectMainnetWallet(setMessage);
      setWallet(address);
      setConsent(false);
      setMessage(
        "Wallet connected. Review the proposed deposit before signing.",
      );
    });
  }
  async function prepare() {
    await perform(async () => {
      if (submissionUncertain)
        throw new Error(
          "Check the previous funding submission before preparing another.",
        );
      parseOrganisationDeposit(deposit);
      setMessage("Preparing the exact Mainnet funding transaction…");
      const p = await api({ action: "prepare", funder: wallet, deposit });
      if (p.capUnits) setDeposit(formatUsdc(BigInt(p.capUnits)));
      setPlan(p);
      setClock(Math.floor(Date.now() / 1000));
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
      if (submissionUncertain)
        throw new Error(
          "Check your previous funding submission before retrying.",
        );
      if (!plan.expires || plan.expires <= Date.now() / 1000)
        throw new Error(
          "This funding proposal expired. Prepare a fresh transaction.",
        );
      setMessage(
        "Review and approve the exact funding transaction in your wallet.",
      );
      const { signTransaction } = await import("@stellar/varial-sdk");
      const r = await within(
        signTransaction(plan.xdr, {
          networkPassphrase: plan.network,
          address: plan.funder,
        }),
        90000,
        "Wallet signing timed out. No transaction was submitted by Conva.",
      );
      if (r.error || !r.signedTxXdr)
        throw new Error("Transaction not signed. No payment submitted.");
      if (plan.expires <= Date.now() / 1000)
        throw new Error(
          "The funding proposal expired while signing. Nothing was submitted. Prepare a fresh transaction.",
        );
      setMessage("Submitting your approved transaction. Do not sign again.");
      setSubmissionUncertain(true);
      const next = await api({ action: "submit", signedXdr: r.signedTxXdr });
      setPlan(next);
      setSubmissionUncertain(false);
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
      setConsent(false);
      setSubmissionUncertain(false);
      if (next.status === "active") {
        setSession(await api());
        setMessage("Your funded organisation session is active.");
      } else if (next.status === "prepared") {
        setMessage(
          "Funding has not been submitted. Review the proposal before signing.",
        );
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
      const r = await within(
        signTransaction(exitPlan.transactionXdr, {
          networkPassphrase: exitPlan.network,
          address: exitPlan.funder,
        }),
        90000,
        "Wallet signing timed out. No transaction was submitted by Conva.",
      );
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
            {publicSignup === "unavailable" && (
              <p className="notice">
                Could not check registration availability. Refresh the page to
                retry, or use your existing code below.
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
          {publicSignup === true && !session && (
            <form
              className="issued-code signup-form"
              onSubmit={(event) => {
                event.preventDefault();
                void registerSelf();
              }}
              aria-busy={busy}
            >
              <h2>Create or recover an organisation</h2>
              <p>
                Use a desktop browser with the{" "}
                <a
                  href="https://varialwallet.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Varial (formerly Freighter) wallet extension
                </a>{" "}
                installed and unlocked. New organisations need at least 0.50
                USDC on Stellar Mainnet and XLM for subsequent funding fees.
                Staff and visitors do not need a wallet.
              </p>
              <label htmlFor="new-org-label">Organisation name</label>
              <input
                id="new-org-label"
                value={orgLabel}
                maxLength={80}
                onChange={(e) => setOrgLabel(e.target.value)}
                placeholder="e.g. University reception"
                disabled={busy}
                required
                aria-describedby="signup-status"
              />
              <p
                id="signup-status"
                role="status"
                aria-live="polite"
                className={`signup-feedback ${signupError ? "signup-error" : ""}`}
              >
                {signupMessage}
              </p>
              <button
                className="primary"
                disabled={busy || !orgLabel.trim()}
                type="submit"
              >
                {busy
                  ? "Verifying wallet…"
                  : "Create or recover organisation code"}
              </button>
              <p className="small">
                Save your private admin code after registration. You can recover
                the same code by verifying the same wallet again. Funding is a
                separate step.
              </p>
            </form>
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
            disabled={busy}
            onChange={(e) => {
              setToken(e.target.value);
              setSession(null);
              setPlan(null);
              setIssued("");
              setWallet("");
              setConsent(false);
              setSubmissionUncertain(false);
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
              <span className="pill">
                {plan?.status ?? session.orgStatus ?? session.role}
              </span>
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
            <p className="signup-feedback">{message}</p>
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
            <p className="signup-feedback">{message}</p>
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
                  {busy
                    ? "Waiting for wallet or network…"
                    : wallet
                      ? "Change Stellar wallet"
                      : "Connect Stellar wallet"}
                </button>
                {wallet && <p className="session-address">{wallet}</p>}
                {wallet &&
                  plan?.status !== "submitted" &&
                  !submissionUncertain && (
                    <>
                      <label htmlFor="organisation-deposit">
                        Deposit (USDC)
                      </label>
                      <input
                        id="organisation-deposit"
                        inputMode="decimal"
                        value={deposit}
                        disabled={
                          busy || (plan?.status === "prepared" && !planExpired)
                        }
                        onChange={(event) => {
                          setDeposit(event.target.value);
                          setConsent(false);
                        }}
                      />
                      <button
                        className="primary"
                        disabled={
                          busy || (plan?.status === "prepared" && !planExpired)
                        }
                        onClick={prepare}
                      >
                        {planExpired
                          ? "Prepare fresh funding transaction"
                          : "Prepare funding transaction"}
                      </button>
                    </>
                  )}
                {plan?.status === "prepared" && (
                  <div className="funding-review">
                    <h3>Review funding</h3>
                    {planExpired ? (
                      <p className="signup-feedback signup-error" role="status">
                        This proposal expired. Prepare a fresh transaction. Do
                        not sign the expired proposal.
                      </p>
                    ) : (
                      <p className="small">
                        Proposal expires in{" "}
                        {clock > 0
                          ? Math.floor(secondsRemaining / 60) +
                            ":" +
                            String(secondsRemaining % 60).padStart(2, "0")
                          : "about 5 minutes"}
                        . Verify the amount and fee before signing.
                      </p>
                    )}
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
                        checked={
                          consent && !planExpired && !submissionUncertain
                        }
                        disabled={busy || planExpired || submissionUncertain}
                        onChange={(e) => setConsent(e.target.checked)}
                      />
                      <span>
                        I understand the experimental channel risk, exact
                        deposit and fee, and authorize this wallet transaction.
                      </span>
                    </label>
                    <button
                      className="primary"
                      disabled={
                        busy || !consent || planExpired || submissionUncertain
                      }
                      onClick={sign}
                    >
                      Sign and submit funding
                    </button>
                  </div>
                )}
                {(plan?.status === "submitted" || submissionUncertain) && (
                  <>
                    <p>
                      Transaction:{" "}
                      <a
                        className="session-address"
                        href={
                          "https://stellar.expert/explorer/public/tx/" +
                          plan?.hash
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        {plan?.hash}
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
            <p className="signup-feedback">{message}</p>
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
