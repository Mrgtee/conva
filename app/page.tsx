"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { clips } from "../src/signs/catalogue";
import {
  resolveSignOutput,
  embedDocument,
  type SignOutput,
} from "../src/signs/references";

import { startBrowserRelay } from "../src/speech/browser-relay";
import type { GeneratedSign } from "../src/signs/signstream";
import { formatUsdc } from "../src/domain/pricing";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
};
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionConstructor = new () => Recognition;
type BrowserWithSpeech = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};
type Entry = { id: number; text: string; clip: SignOutput | null };

export default function Home() {
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [queue, setQueue] = useState<SignOutput[]>([]);
  const [current, setCurrent] = useState<SignOutput | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState(
    "Connect a sponsor session to start signing.",
  );
  const recognition = useRef<Recognition | null>(null);
  const relayStop = useRef<(() => void) | null>(null);
  const [relayToken, setRelayToken] = useState("");
  const [relayMode, setRelayMode] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const relayUrl = process.env.NEXT_PUBLIC_CONVA_AUDIO_WS;
  const [liveMode, setLiveMode] = useState(true);
  const [liveConsent, setLiveConsent] = useState(false);
  const [livePending, setLivePending] = useState(0);
  const [cumulative, setCumulative] = useState("0");
  const [capUnits, setCapUnits] = useState("");
  const [rate, setRate] = useState("10");
  const [maxTextLength, setMaxTextLength] = useState(300);
  const [inviteRemaining, setInviteRemaining] = useState<number | undefined>();
  const [sessionConnected, setSessionConnected] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [channel, setChannel] = useState("");
  const [settled, setSettled] = useState(false);
  const liveChain = useRef(Promise.resolve());
  const livePaused = useRef(false);
  const seq = useRef(0);
  const video = useRef<HTMLVideoElement | null>(null);
  const [micAvailable, setMicAvailable] = useState(false);
  useEffect(() => {
    const transfer = sessionStorage.getItem("conva:transfer-session");
    if (transfer) {
      setRelayToken(transfer);
      sessionStorage.removeItem("conva:transfer-session");
    }
    const w = window as BrowserWithSpeech;
    setMicAvailable(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      recognition.current?.abort();
      relayStop.current?.();
    };
  }, []);
  useEffect(() => {
    if (!liveMode || relayToken.length < 32 || livePending > 0 || running)
      return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/live", {
          method: "GET",
          headers: { "x-conva-operator-token": relayToken },
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) {
          setSessionConnected(false);
          return;
        }
        const data = (await response.json()) as {
          channel?: string;
          cumulativeUnits?: string;
          settledUnits?: string;
          capUnits?: string;
          recoveryRequired?: boolean;
          rateUnitsPerMillisecond?: string;
          inviteRemaining?: number;
          maxTextLength?: number;
        };
        if (
          data.channel &&
          /^\d+$/.test(data.cumulativeUnits ?? "") &&
          /^\d+$/.test(data.settledUnits ?? "")
        ) {
          setChannel(data.channel);
          setRate(
            /^\d+$/.test(data.rateUnitsPerMillisecond ?? "")
              ? data.rateUnitsPerMillisecond!
              : "10",
          );
          setInviteRemaining(data.inviteRemaining);
          setMaxTextLength(data.maxTextLength === 100 ? 100 : 300);
          setSessionConnected(true);
          setCumulative(data.cumulativeUnits!);
          if (/^\d+$/.test(data.capUnits ?? "")) setCapUnits(data.capUnits!);
          setSettled(
            BigInt(data.settledUnits!) >= BigInt(data.cumulativeUnits!),
          );
          if (data.recoveryRequired) {
            livePaused.current = true;
            setMessage("Session recovery required. Do not issue new payments.");
          }
        }
      } catch {
        if (!controller.signal.aborted) setSessionConnected(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [liveMode, relayToken, livePending, running]);
  useEffect(() => {
    if (!current && queue.length) {
      setCurrent(queue[0]);
      setQueue((q) => q.slice(1));
    }
  }, [current, queue]);
  useEffect(() => {
    setVideoFailed(false);
    if (current?.kind === "local" || current?.kind === "generated")
      video.current
        ?.play()
        .catch(() => setMessage("Select play to view the sign."));
  }, [current]);
  function accept(utterance: string) {
    const final = utterance.trim();
    if (!final) return;
    if (liveMode) {
      if (
        !liveConsent ||
        !sessionConnected ||
        relayToken.length < 32 ||
        livePaused.current
      ) {
        setMessage(
          "Connect a sponsor session and consent to live signing before generating video.",
        );
        setEntries((prev) =>
          [{ id: ++seq.current, text: final, clip: null }, ...prev].slice(
            0,
            20,
          ),
        );
        return;
      }
      const parts: string[] = [];
      let rest = final;
      while (rest.length > maxTextLength) {
        const at = rest.lastIndexOf(" ", maxTextLength);
        const split = at > 0 ? at : maxTextLength;
        parts.push(rest.slice(0, split).trim());
        rest = rest.slice(split).trimStart();
      }
      if (rest) parts.push(rest);
      for (const part of parts) {
        const text = part.trim();
        if (!text) continue;
        const id = ++seq.current;
        setEntries((prev) => [{ id, text, clip: null }, ...prev].slice(0, 20));
        setLivePending((n) => n + 1);
        liveChain.current = liveChain.current
          .then(async () => {
            if (livePaused.current) return;
            setMessage("Generating BSL and verifying Stellar payment...");
            try {
              const response = await fetch("/api/live", {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-conva-operator-token": relayToken,
                },
                body: JSON.stringify({
                  id: crypto.randomUUID(),
                  text,
                  consent: true,
                }),
              });
              const data = (await response.json()) as {
                output?: GeneratedSign;
                payment?: {
                  channel: string;
                  cumulativeUnits: string;
                  receipt: string;
                  settled?: boolean;
                };
                error?: string;
              };
              if (!response.ok || !data.output || !data.payment?.receipt)
                throw Error(data.error ?? "Live sign or payment unavailable");
              const generated = data.output;
              setEntries((prev) =>
                prev.map((e) => (e.id === id ? { ...e, clip: generated } : e)),
              );
              setQueue((prev) => [...prev, generated]);
              setCumulative(data.payment.cumulativeUnits);
              setChannel(data.payment.channel);
              setSettled(!!data.payment.settled);
              setMessage(
                data.payment.settled
                  ? "Generated BSL queued. Stellar on-chain settlement verified."
                  : "Generated BSL queued. Stellar voucher verified; on-chain settlement pending.",
              );
            } catch (e) {
              livePaused.current = true;
              setMessage(
                e instanceof Error ? e.message : "Live signing paused",
              );
            }
          })
          .finally(() => setLivePending((n) => n - 1));
      }
      return;
    }
    const clip = resolveSignOutput(final);
    setEntries((prev) =>
      [{ id: ++seq.current, text: final, clip }, ...prev].slice(0, 20),
    );
    if (clip) {
      setQueue((prev) => [...prev, clip]);
      setMessage("BSL reference added. No payment required.");
    } else setMessage("No matching reference. Your caption is available.");
  }
  async function start() {
    if (relayMode && relayUrl) {
      setConnecting(true);
      setMessage("Connecting to the authorized Deepgram relay…");
      try {
        relayStop.current = await startBrowserRelay({
          url: relayUrl,
          operatorToken: relayToken,
          onEvent: (event) => {
            if (event.type === "ready") {
              setRunning(true);
              setConnecting(false);
              setMessage(
                liveMode
                  ? "Deepgram connected. Live signing enabled."
                  : "Speech recognition connected. Free captions and references are available.",
              );
            } else if (event.type === "final") {
              accept(event.text);
              setInterim("");
            } else if (event.type === "interim") {
              setInterim(event.text);
            } else {
              setMessage(event.message);
            }
          },
          onStop: () => {
            setRunning(false);
            setConnecting(false);
            setInterim("");
            relayStop.current = null;
          },
        });
      } catch (e) {
        setMessage(
          e instanceof Error ? e.message : "Speech relay could not start",
        );
        setConnecting(false);
      }
      return;
    }
    const w = window as BrowserWithSpeech;
    const Constructor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Constructor) {
      setMessage("No speech recognition in this browser. Use the text input.");
      return;
    }
    if (recognition.current) return;
    const r = new Constructor();
    recognition.current = r;
    r.lang = "en-GB";
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      let next = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) accept(result[0].transcript);
        else next += result[0].transcript;
      }
      setInterim(next);
    };
    r.onerror = (e) => {
      setMessage(
        "Microphone or speech recognition error: " +
          e.error +
          ". Text input remains available.",
      );
      setRunning(false);
    };
    r.onend = () => {
      setRunning(false);
      setInterim("");
      recognition.current = null;
    };
    try {
      r.start();
      setRunning(true);
      setMessage(
        "Listening. Speech may be processed by your browser provider.",
      );
    } catch {
      setMessage("Microphone could not start.");
      recognition.current = null;
    }
  }
  function stop() {
    relayStop.current?.();
    recognition.current?.stop();
    setRunning(false);
    setInterim("");
    setMessage("Microphone stopped.");
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    accept(text);
    setText("");
  }
  const last = entries[0];
  const sponsorReady =
    liveMode && relayToken.length >= 32 && !!channel && sessionConnected;
  const progress =
    capUnits && BigInt(capUnits) > 0n
      ? Math.min(
          100,
          Number((BigInt(cumulative) * 10000n) / BigInt(capUnits)) / 100,
        )
      : 0;
  function chooseMode(next: boolean) {
    setLiveMode(next);
    setLiveConsent(false);
    livePaused.current = false;
    setMessage(
      next
        ? "Connect a sponsor session to start signing."
        : "Free captions and sign references are ready.",
    );
  }
  return (
    <main className="site-shell">
      <header className="nav">
        <a href="#home" aria-label="Conva home" className="brand">
          <img src="/brand/conva-logo.png" alt="Conva" />
        </a>
        <nav aria-label="Main navigation">
          <a href="#workspace">Workspace</a>
          <a href="#how-it-works">How it works</a>
          <a href="#about">About</a>
          <a href="/sessions">Organisations</a>
        </nav>
        <a href="#workspace" className="nav-action">
          Open workspace <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="hero" id="home">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="live-dot" /> ENGLISH TO BRITISH SIGN LANGUAGE
          </div>
          <h1>
            Make speech <em>seen.</em>
          </h1>
          <p>
            Give spoken conversations a visual form. Conva turns English speech
            or text into captions and British Sign Language video, with signing
            paid for by a sponsored Stellar session.
          </p>
          <div className="hero-actions">
            <a href="#workspace" className="primary">
              Start a conversation <span aria-hidden="true">↗</span>
            </a>
            <a href="/sessions" className="secondary">
              For organisations <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className="hero-notes">
            <span>British Sign Language</span>
            <span>Live captions</span>
            <span>No viewer wallet required</span>
          </div>
        </div>
        <div
          className="hero-visual"
          aria-label="Conva connects spoken or written English to British Sign Language"
        >
          <div className="visual-top">
            <span className="visual-kicker">THE CONVERSATION</span>
            <span className="visual-brand">CONVA</span>
          </div>
          <div className="visual-panel speech-panel">
            <div className="visual-symbol">
              <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path
                  d="M7 13v6M11 9v14M16 5v22M21 9v14M25 13v6"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div>
              <strong>English</strong>
              <small>Speak or type a message</small>
            </div>
            <span className="visual-label">INPUT</span>
          </div>
          <div className="visual-connector" aria-hidden="true">
            <span />
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M12 5v14m-5-5 5 5 5-5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span />
          </div>
          <div className="visual-panel sign-panel">
            <div className="visual-symbol sign-symbol">
              <img src="/brand/conva-icon.png" alt="" />
            </div>
            <div>
              <strong>British Sign Language</strong>
              <small>Signed video and captions</small>
            </div>
            <span className="visual-label">OUTPUT</span>
          </div>
          <div className="visual-bottom">
            <span className="live-dot" /> Sponsored access using Stellar
          </div>
        </div>
      </section>

      <section className="workspace" id="workspace">
        <div className="section-heading">
          <div>
            <div className="eyebrow">WORKSPACE</div>
            <h2>Start a conversation.</h2>
            <p>
              Choose live signing for new messages, or use the free BSL
              reference library.
            </p>
          </div>
          <span className="tag">
            <span className="live-dot" /> English{" "}
            <span aria-hidden="true">→</span> BSL
          </span>
        </div>
        <div className="grid">
          <article className="player card">
            <div className="cardhead">
              <div className="card-title">
                <span className="card-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <rect
                      x="3.5"
                      y="5.5"
                      width="17"
                      height="13"
                      rx="3"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    />
                    <path d="m10 9 5 3-5 3V9Z" fill="currentColor" />
                  </svg>
                </span>
                <div>
                  <h3>Sign video</h3>
                  <p>British Sign Language</p>
                </div>
              </div>
              <span className="pill">
                {liveMode ? "Live signing" : "Free references"}
              </span>
            </div>
            <div className="screen">
              {current?.kind === "local" ? (
                <video
                  key={current.clip.id}
                  ref={video}
                  src={current.clip.src}
                  controls
                  playsInline
                  onEnded={() => setCurrent(null)}
                  onError={() => {
                    setVideoFailed(true);
                    setMessage(
                      "This signed video is unavailable. Playback did not issue another payment.",
                    );
                  }}
                  aria-label={`BSL reference sign for ${current.clip.label}`}
                />
              ) : current?.kind === "generated" ? (
                <video
                  key={current.mediaUrl}
                  ref={video}
                  src={current.mediaUrl}
                  controls
                  playsInline
                  onEnded={() => setCurrent(null)}
                  onError={() => {
                    setVideoFailed(true);
                    setMessage(
                      "This signed video is unavailable. Playback did not issue another payment.",
                    );
                  }}
                  aria-label="AI-generated British Sign Language"
                />
              ) : current?.kind === "reference" ? (
                <iframe
                  key={current.embed.id}
                  title={`Free BSL dictionary reference for ${current.embed.label}`}
                  srcDoc={embedDocument(current.embed)}
                  sandbox="allow-scripts allow-popups"
                  referrerPolicy="no-referrer"
                  className="sign-frame"
                />
              ) : (
                <div className="screen-empty">
                  <div className="empty-icon">
                    <img src="/brand/conva-icon.png" alt="" />
                  </div>
                  <strong>
                    {livePending
                      ? "Preparing your sign video"
                      : "Ready for your words"}
                  </strong>
                  <span>
                    {livePending
                      ? "Keep an eye on the captions while your video is generated."
                      : liveMode
                        ? "Speak or type a message to see it in BSL."
                        : "Type a greeting or choose a reference sign."}
                  </span>
                  {livePending > 0 && (
                    <span className="loading-dots" aria-label="Processing">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </div>
              )}
              {videoFailed && (
                <div className="video-error">
                  <strong>Video unavailable</strong>
                  <p>
                    The video link may have expired. Playback did not make
                    another payment.
                  </p>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setVideoFailed(false);
                      setCurrent(null);
                    }}
                  >
                    Dismiss video
                  </button>
                </div>
              )}
            </div>
            {current?.kind === "local" && (
              <p className="credit">
                {current.clip.label} · {current.clip.author} ·{" "}
                <a href={current.clip.source} target="_blank" rel="noreferrer">
                  Source
                </a>{" "}
                ·{" "}
                <a href={current.clip.license} target="_blank" rel="noreferrer">
                  CC BY 4.0
                </a>
              </p>
            )}
            {current?.kind === "reference" && (
              <div className="credit reference-credit">
                Free BSL reference · {current.embed.author} ·{" "}
                <a href={current.embed.source} target="_blank" rel="noreferrer">
                  Open source video
                </a>
                <button onClick={() => setCurrent(null)}>Next sign</button>
              </div>
            )}
            {current?.kind === "generated" && (
              <p className="credit">
                AI-generated BSL by Signapse SignStream. For everyday
                communication.
              </p>
            )}
            {queue.length > 0 && (
              <div className="queue-label">
                {queue.length} {queue.length === 1 ? "video" : "videos"} queued
              </div>
            )}
            <div className="caption" aria-live="polite">
              <div className="caption-head">
                <span>LIVE CAPTIONS</span>
                {interim ? (
                  <span className="caption-state">Listening</span>
                ) : (
                  <span className="caption-state">English</span>
                )}
              </div>
              <p>{interim || last?.text || "Your words appear here."}</p>
              {interim && <small>Interim transcript, not billed.</small>}
            </div>
          </article>
          <aside className="control card">
            <div className="cardhead">
              <div className="card-title">
                <span className="card-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none">
                    <rect
                      x="9"
                      y="3"
                      width="6"
                      height="12"
                      rx="3"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    />
                    <path
                      d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3m-3 0h6"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <div>
                  <h3>Conversation</h3>
                  <p>Choose how to communicate</p>
                </div>
              </div>
              <span className={running ? "live pill" : "pill"}>
                {running ? "Listening" : "Ready"}
              </span>
            </div>
            <div className="mode-switch" aria-label="Signing mode">
              <button
                type="button"
                aria-pressed={liveMode}
                disabled={running || connecting || livePending > 0}
                onClick={() => chooseMode(true)}
              >
                Live signing
              </button>
              <button
                type="button"
                aria-pressed={!liveMode}
                disabled={running || connecting || livePending > 0}
                onClick={() => chooseMode(false)}
              >
                Free references
              </button>
            </div>
            {liveMode && (
              <div className="session-auth">
                <div className="session-auth-head">
                  <h4>Sponsor session</h4>
                  <span className={sponsorReady ? "connected" : "muted-status"}>
                    <i />
                    {sponsorReady ? "Connected" : "Not connected"}
                  </span>
                </div>
                <p>
                  Use your organisation’s access code to enable signed video.
                  Viewers do not need a wallet.{" "}
                  <a className="text-link" href="/sessions">
                    Manage or create access codes
                  </a>
                  .
                </p>
                <label htmlFor="operator-token">Session token</label>
                <input
                  id="operator-token"
                  type="password"
                  autoComplete="off"
                  aria-label="Live operator token"
                  value={relayToken}
                  onChange={(e) => {
                    setRelayToken(e.target.value);
                    setSessionConnected(false);
                    setChannel("");
                    setCumulative("0");
                    setCapUnits("");
                    setRate("10");
                    setMaxTextLength(300);
                    setInviteRemaining(undefined);
                    setSettled(false);
                    setLiveConsent(false);
                  }}
                  placeholder="Enter session token"
                  disabled={running || livePending > 0}
                />
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={liveConsent}
                    disabled={running || livePending > 0}
                    onChange={(e) => setLiveConsent(e.target.checked)}
                  />
                  <span>
                    I authorize sending finalized utterances to Signapse and
                    signing metered payments at{" "}
                    {formatUsdc(BigInt(rate) * 1000n)} USDC per signed second,
                    within the sponsor’s session cap. Provider credits may be
                    used separately.
                  </span>
                </label>
              </div>
            )}
            {relayUrl && (
              <div className="relay-options">
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={relayMode}
                    disabled={running || connecting}
                    onChange={(e) => setRelayMode(e.target.checked)}
                  />
                  <span>Use server speech recognition</span>
                </label>
                {relayMode && !liveMode && (
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label="Operator token"
                    value={relayToken}
                    onChange={(e) => setRelayToken(e.target.value)}
                    placeholder="Session token"
                    disabled={running || connecting}
                  />
                )}
              </div>
            )}
            <button
              type="button"
              className={
                running
                  ? "primary full mic-button is-listening"
                  : "primary full mic-button"
              }
              disabled={
                connecting ||
                (liveMode &&
                  !running &&
                  (!liveConsent || !sessionConnected || relayToken.length < 32))
              }
              onClick={running ? stop : start}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect
                  x="9"
                  y="3"
                  width="6"
                  height="12"
                  rx="3"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3m-3 0h6"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              {connecting
                ? "Connecting…"
                : running
                  ? "Stop microphone"
                  : "Start microphone"}
            </button>
            {!micAvailable && (
              <p className="small help-text">
                Microphone recognition isn't available in this browser. You can
                still type.
              </p>
            )}
            <p className="small privacy-note">
              Speech is processed by the selected recognition provider when you
              start the microphone.
            </p>
            <form onSubmit={submit}>
              <label htmlFor="phrase">Or type a message</label>
              <div className="inputrow">
                <input
                  id="phrase"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={
                    liveMode ? "Type what you want to say…" : "e.g. hello"
                  }
                  maxLength={300}
                />
                <button type="submit" disabled={!text.trim()}>
                  Send <span aria-hidden="true">↑</span>
                </button>
              </div>
            </form>
            {!liveMode && (
              <div className="samples" aria-label="Available reference signs">
                {[
                  ...clips,
                  { id: "hello", label: "Hello" },
                  { id: "thank-you", label: "Thank you" },
                ].map((c) => (
                  <button key={c.id} onClick={() => accept(c.label)}>
                    {c.label}
                  </button>
                ))}
              </div>
            )}
            <p className="notice" role="status">
              <span className="notice-dot" aria-hidden="true" />
              {message}
            </p>
            <div className="payment-panel">
              <div className="payment-title">
                <h3>Session payment</h3>
                <span className="payment-network">STELLAR · USDC</span>
              </div>
              <div className="amount">
                {liveMode ? formatUsdc(BigInt(cumulative)) : "0.0000000"}{" "}
                <small>USDC</small>
              </div>
              {liveMode && capUnits && (
                <div className="payment-detail">
                  <span>Authorized</span>
                  <span>{formatUsdc(BigInt(capUnits))} USDC cap</span>
                </div>
              )}
              {typeof inviteRemaining === "number" && (
                <p className="small">
                  {inviteRemaining} new translations remaining on this code.
                </p>
              )}
              <div className="meter" aria-label="Session usage">
                <span style={{ width: `${liveMode ? progress : 0}%` }} />
              </div>
              <p className="small">
                {liveMode
                  ? channel
                    ? settled
                      ? "Latest verified voucher settled on Stellar Mainnet."
                      : "Voucher verified. On-chain settlement pending."
                    : "Connect a sponsor session to enable payments."
                  : "Free captions and reference signs. No payment required."}
              </p>
              {liveMode && channel && (
                <a
                  className="explorer-link"
                  href={`https://stellar.expert/explorer/public/contract/${channel}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View Stellar channel <span aria-hidden="true">↗</span>
                </a>
              )}
            </div>
          </aside>
          <div className="history card">
            <div className="cardhead">
              <div>
                <h3>Conversation history</h3>
                <p>Completed messages in this workspace</p>
              </div>
              <button
                className="secondary"
                disabled={livePending > 0}
                onClick={() => {
                  setEntries([]);
                  setQueue([]);
                  setCurrent(null);
                  setInterim("");
                }}
              >
                Clear transcript
              </button>
            </div>
            {entries.length ? (
              entries.map((e) => (
                <div className="historyrow" key={e.id}>
                  <span>{e.text}</span>
                  <span>
                    {e.clip?.kind === "generated"
                      ? "AI-generated BSL"
                      : e.clip
                        ? "BSL reference"
                        : "Caption only"}
                  </span>
                  <span
                    className={
                      e.clip?.kind === "generated" ? "history-paid" : ""
                    }
                  >
                    {e.clip?.kind === "generated"
                      ? "Voucher verified"
                      : "Not billed"}
                  </span>
                </div>
              ))
            ) : (
              <div className="history-empty">
                <span className="history-empty-symbol" aria-hidden="true">
                  ↳
                </span>
                <p>
                  No messages yet. Start a conversation and your completed
                  messages will appear here.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="how" id="how-it-works">
        <div className="section-heading">
          <div>
            <div className="eyebrow">HOW IT WORKS</div>
            <h2>From speech to sign.</h2>
            <p>Three steps, one shared conversation.</p>
          </div>
        </div>
        <div className="steps">
          <article className="step card">
            <span className="step-index">01</span>
            <span className="step-line" />
            <h3>Speak or type</h3>
            <p>
              Start the microphone or write a message. Conva captures your
              English words and displays captions as the conversation happens.
            </p>
          </article>
          <article className="step card">
            <span className="step-index">02</span>
            <span className="step-line" />
            <h3>See the message in BSL</h3>
            <p>
              Complete messages are sent to our signing provider, Signapse.
              Conva plays the resulting British Sign Language video in order and
              keeps the captions visible.
            </p>
          </article>
          <article className="step card">
            <span className="step-index">03</span>
            <span className="step-line" />
            <h3>Pay only for signed time</h3>
            <p>
              An organisation funds a Stellar USDC channel. Each generated video
              is metered by its actual duration, and cumulative vouchers reduce
              the need for individual on-chain transactions.
            </p>
          </article>
        </div>
      </section>
      <section
        className="how"
        id="stellar-proof"
        aria-labelledby="stellar-proof-heading"
      >
        <div className="section-heading">
          <div>
            <div className="eyebrow">VERIFIED ON STELLAR MAINNET</div>
            <h2 id="stellar-proof-heading">Access, with proof.</h2>
            <p>
              A real organisation-funded signing session. The payments below are
              historical transactions you can verify on the public network.
            </p>
          </div>
        </div>
        <div className="steps">
          <article className="step card">
            <span className="step-index">CHANNEL FUNDED</span>
            <h3>0.95 USDC</h3>
            <p>Native Stellar USDC deposited into a Soroban payment channel.</p>
            <a
              className="text-link"
              href="https://stellar.expert/explorer/public/tx/3d7d04fadd9df683b119c0a6b6b719bcd2b9ea043dd3d3b036d8414bad13a486"
              target="_blank"
              rel="noreferrer"
            >
              View funding transaction ↗
            </a>
          </article>
          <article className="step card">
            <span className="step-index">ACTUAL SIGNING TIME</span>
            <h3>3 seconds</h3>
            <p>
              Generated BSL for “Where is the nearest train station?”, measured
              before the voucher was authorized.
            </p>
            <a
              className="text-link"
              href="https://github.com/Mrgtee/conva#stellar-mainnet-evidence"
              target="_blank"
              rel="noreferrer"
            >
              View verification details ↗
            </a>
          </article>
          <article className="step card">
            <span className="step-index">SETTLED ON-CHAIN</span>
            <h3>0.12 USDC</h3>
            <p>
              The measured signing cost was settled on Mainnet. The channel
              remained open for further use.
            </p>
            <a
              className="text-link"
              href="https://stellar.expert/explorer/public/tx/c12c32c20a74457d2b94951318b4ee65ca96bb1c6af726f2c2a96992067c3c89"
              target="_blank"
              rel="noreferrer"
            >
              View settlement transaction ↗
            </a>
          </article>
        </div>
      </section>
      <section className="about" id="about">
        <div className="about-panel card">
          <div className="about-mark">
            <img src="/brand/conva-icon.png" alt="" />
          </div>
          <div>
            <div className="eyebrow">ABOUT CONVA</div>
            <h2>Access belongs in the conversation.</h2>
            <p>
              Conva is built for everyday exchanges where spoken communication
              can leave Deaf and hard-of-hearing people out. A reception desk, a
              classroom or a customer service counter can offer a way to see
              words as captions and BSL video.
            </p>
            <p>
              Organisations can sponsor signing, so the person receiving the
              message does not have to manage a payment wallet. AI-generated
              signing can be imperfect; for medical, legal, emergency or other
              critical conversations, use a qualified human interpreter.
            </p>
          </div>
        </div>
      </section>
      <footer className="footer">
        <div className="footer-main">
          <a href="#home" className="brand" aria-label="Conva home">
            <img src="/brand/conva-logo.png" alt="Conva" />
          </a>
          <p>Speech, made visible.</p>
        </div>
        <div className="footer-links">
          <a href="#workspace">Workspace</a>
          <a href="#how-it-works">How it works</a>
          <a href="#about">About</a>
          <a href="#stellar-proof">Stellar proof</a>
        </div>
        <a
          className="stellar-footer"
          href="https://stellar.org/"
          target="_blank"
          rel="noreferrer"
        >
          <span className="stellar-mark" aria-hidden="true">
            ✦
          </span>
          <span>
            Powered by <strong>Stellar</strong>
          </span>
          <span aria-hidden="true">↗</span>
        </a>
      </footer>
    </main>
  );
}
