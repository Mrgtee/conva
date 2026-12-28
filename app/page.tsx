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
    "Ready for a supported greeting or standalone number.",
  );
  const recognition = useRef<Recognition | null>(null);
  const relayStop = useRef<(() => void) | null>(null);
  const [relayToken, setRelayToken] = useState("");
  const [relayMode, setRelayMode] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const relayUrl = process.env.NEXT_PUBLIC_CONVA_AUDIO_WS;
  const [liveMode, setLiveMode] = useState(false);
  const [liveConsent, setLiveConsent] = useState(false);
  const [livePending, setLivePending] = useState(0);
  const [cumulative, setCumulative] = useState("0");
  const [channel, setChannel] = useState("");
  const [settled, setSettled] = useState(false);
  const liveChain = useRef(Promise.resolve());
  const livePaused = useRef(false);
  const seq = useRef(0);
  const video = useRef<HTMLVideoElement | null>(null);
  const [micAvailable, setMicAvailable] = useState(false);
  useEffect(() => {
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
        if (!response.ok) return;
        const data = (await response.json()) as {
          channel?: string;
          cumulativeUnits?: string;
          settledUnits?: string;
          recoveryRequired?: boolean;
        };
        if (
          data.channel &&
          /^\d+$/.test(data.cumulativeUnits ?? "") &&
          /^\d+$/.test(data.settledUnits ?? "")
        ) {
          setChannel(data.channel);
          setCumulative(data.cumulativeUnits!);
          setSettled(
            BigInt(data.settledUnits!) >= BigInt(data.cumulativeUnits!),
          );
          if (data.recoveryRequired) {
            livePaused.current = true;
            setMessage("Session recovery required. Do not issue new payments.");
          }
        }
      } catch {}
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
    if (current?.kind === "local" || current?.kind === "generated")
      video.current
        ?.play()
        .catch(() => setMessage("Select play to view the sign."));
  }, [current]);
  function accept(utterance: string) {
    const final = utterance.trim();
    if (!final) return;
    if (liveMode) {
      if (!liveConsent || relayToken.length < 32 || livePaused.current) {
        setMessage(
          "Live translation paused. Operator authorization and consent are required.",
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
      while (rest.length > 300) {
        const at = rest.lastIndexOf(" ", 300);
        const split = at > 0 ? at : 300;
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
      setMessage("BSL reference queued. No charge in preview.");
    } else setMessage("Unsupported utterance. Caption only. No charge.");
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
                  : "Deepgram connected. Listening in free preview mode.",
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
  return (
    <main>
      <header className="nav">
        <a href="#home" aria-label="Conva home" className="brand">
          <img src="/brand/conva-logo.png" alt="Conva" />
        </a>
        <nav>
          <a href="#workspace">Workspace</a>
          <a href="#how-it-works">How it works</a>
          <a href="#about">About</a>
        </nav>
        <span className="status">
          <i /> {liveMode ? "Live signing" : "Reference preview"}
        </span>
      </header>
      <section className="hero" id="home">
        <div className="eyebrow">
          <span /> ACCESSIBILITY, BY DESIGN
        </div>
        <h1>
          Communication
          <br />
          without <em>barriers.</em>
        </h1>
        <p>
          Conva turns spoken English into captions and AI-generated British Sign
          Language, with usage-based Stellar payments sponsored by
          organisations.
        </p>
        <a href="#workspace" className="primary">
          Try the workspace
        </a>
        <p className="small">
          AI-generated BSL · Free reference mode available · Not a qualified
          interpreter
        </p>
      </section>
      <section className="workspace" id="workspace">
        <div className="section-heading">
          <div>
            <div className="eyebrow">THE CONVA STUDIO</div>
            <h2>Start a conversation.</h2>
            <p>
              Try “hello”, “thank you”, “good morning”, “one”, or type a
              complete utterance.
            </p>
          </div>
          <span className="tag">English → BSL</span>
        </div>
        <div className="grid">
          <article className="player card">
            <div className="cardhead">
              <h3>Sign output</h3>
              <span className="pill">
                {liveMode ? "AI-generated BSL" : "Reference preview"}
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
                  aria-label="AI-generated British Sign Language"
                />
              ) : current?.kind === "reference" ? (
                <iframe
                  key={current.embed.id}
                  title={`Free BSL dictionary reference for ${current.embed.label}`}
                  srcDoc={embedDocument(current.embed)}
                  sandbox="allow-scripts allow-popups"
                  referrerPolicy="no-referrer"
                  style={{ width: "100%", height: "100%", border: 0 }}
                />
              ) : (
                <div className="screen-empty">
                  <img src="/brand/conva-icon.png" alt="" />
                  <strong>
                    {liveMode
                      ? "Waiting for speech or text"
                      : "Waiting for a supported utterance"}
                  </strong>
                  <span>
                    {liveMode
                      ? "Speak or type a sentence to generate BSL."
                      : "Try a supported greeting or standalone number."}
                  </span>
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
                </a>{" "}
                · Unmodified, not independently reviewed
              </p>
            )}
            {current?.kind === "reference" && (
              <div className="credit reference-credit">
                Free dictionary reference · {current.embed.author} ·{" "}
                <a href={current.embed.source} target="_blank" rel="noreferrer">
                  Open source video
                </a>{" "}
                · <button onClick={() => setCurrent(null)}>Next sign</button>
              </div>
            )}
            {current?.kind === "generated" && (
              <p className="credit">
                AI-generated British Sign Language by Signapse SignStream. Not a
                qualified interpreter.
              </p>
            )}
            <div className="caption" aria-live="polite">
              <span>LIVE CAPTIONS</span>
              <p>{interim || last?.text || "Your words appear here."}</p>
              {interim && <small>Interim · not routed or billed</small>}
            </div>
          </article>
          <aside className="control card">
            <div className="cardhead">
              <h3>Session controls</h3>
              <span className={running ? "live" : "pill"}>
                {running ? "Listening" : "Ready"}
              </span>
            </div>
            <p>
              Start speech recognition only when you consent to the selected
              speech provider processing audio. Captions and the preview are
              free.
            </p>
            <div className="relay-options">
              <label>
                <input
                  type="checkbox"
                  checked={liveMode}
                  disabled={running || connecting || livePending > 0}
                  onChange={(e) => {
                    setLiveMode(e.target.checked);
                    setLiveConsent(false);
                    livePaused.current = false;
                  }}
                />{" "}
                Live AI signing with Stellar
              </label>
              {liveMode && (
                <label>
                  <input
                    type="checkbox"
                    checked={liveConsent}
                    disabled={running || livePending > 0}
                    onChange={(e) => setLiveConsent(e.target.checked)}
                  />{" "}
                  I authorize sending finalized utterances to Signapse and
                  signing vouchers at 0.001 USDC per signed second, up to the
                  configured sponsor cap (0.09 USDC cumulative in this pilot).
                  Provider credits are consumed separately. AI translations may
                  be imperfect.
                </label>
              )}
              {liveMode && (
                <input
                  type="password"
                  autoComplete="off"
                  aria-label="Live operator token"
                  value={relayToken}
                  onChange={(e) => setRelayToken(e.target.value)}
                  placeholder="Dedicated operator token"
                  disabled={running || livePending > 0}
                />
              )}
            </div>
            {relayUrl && (
              <div className="relay-options">
                <label>
                  <input
                    type="checkbox"
                    checked={relayMode}
                    disabled={running || connecting}
                    onChange={(e) => setRelayMode(e.target.checked)}
                  />{" "}
                  Use operator Deepgram relay
                </label>
                {relayMode && !liveMode && (
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label="Operator token"
                    value={relayToken}
                    onChange={(e) => setRelayToken(e.target.value)}
                    placeholder="Operator token (never the ASR API key)"
                    disabled={running || connecting}
                  />
                )}
              </div>
            )}
            <button
              type="button"
              disabled={
                connecting ||
                (liveMode &&
                  !running &&
                  (!liveConsent || relayToken.length < 32))
              }
              className="primary full"
              onClick={running ? stop : start}
            >
              {connecting
                ? "Connecting…"
                : running
                  ? "Stop microphone"
                  : "Start microphone"}
            </button>
            {!micAvailable && (
              <p className="small">
                Microphone recognition is not available here. Type instead.
              </p>
            )}
            <form onSubmit={submit}>
              <label htmlFor="phrase">Or type a message</label>
              <div className="inputrow">
                <input
                  id="phrase"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="e.g. one"
                  maxLength={300}
                />
                <button type="submit" disabled={!text.trim()}>
                  Send
                </button>
              </div>
            </form>
            <div className="samples" aria-label="Try example phrases">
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
            <p className="notice" role="status">
              {message}
            </p>
            <div className="divider" />
            <h3>Session payment</h3>
            <div className="amount">
              {formatUsdc(BigInt(cumulative))} <small>USDC</small>
            </div>
            <div className="meter">
              <span />
            </div>
            <p className="small">
              {liveMode
                ? channel
                  ? settled
                    ? "Latest verified voucher settled on Stellar Mainnet."
                    : "Verified off-chain vouchers on Stellar Mainnet; settlement pending."
                  : "Awaiting a verified live payment. No settlement yet."
                : "Free reference preview. No wallet, no payments."}
            </p>
          </aside>
        </div>
        <div className="history card">
          <div className="cardhead">
            <h3>Final utterances</h3>
            <button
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
                <span>
                  {e.clip?.kind === "generated"
                    ? "Voucher verified"
                    : "Not billed"}
                </span>
              </div>
            ))
          ) : (
            <p className="small">No finalized utterances yet.</p>
          )}
        </div>
      </section>
      <section className="how" id="how-it-works">
        <div className="eyebrow">BUILT FOR EVERYDAY ACCESS</div>
        <h2>One conversation. Less friction.</h2>
        <div className="steps">
          <div>
            <span>01</span>
            <h3>Listen</h3>
            <p>
              Capture spoken English with explicit microphone consent and live
              caption feedback.
            </p>
          </div>
          <div>
            <span>02</span>
            <h3>Show</h3>
            <p>
              Generate BSL for new utterances through the live signing service.
              Free references and captions remain available.
            </p>
          </div>
          <div>
            <span>03</span>
            <h3>Pay as used</h3>
            <p>
              The Stellar MPP design uses one funded session and cumulative
              micropayments, not a wallet prompt for every phrase.
            </p>
          </div>
        </div>
      </section>
      <footer id="about">
        <img src="/brand/conva-logo.png" alt="Conva" />
        <p>
          AI signing may contain errors. Conva does not replace qualified human
          interpreters. For emergencies, clinical or legal communication, use
          qualified human support. No customer partnerships or independent
          linguistic validation are claimed.
        </p>
      </footer>
    </main>
  );
}
