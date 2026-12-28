export type RelayEvent =
  | { type: "ready"; provider: string }
  | { type: "final"; text: string; activeMs: number }
  | { type: "interim"; text: string }
  | { type: "error"; message: string };
export async function startBrowserRelay(options: {
  url: string;
  operatorToken: string;
  onEvent: (e: RelayEvent) => void;
  onStop: () => void;
}): Promise<() => void> {
  if (
    !navigator.mediaDevices ||
    !window.MediaRecorder ||
    !MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
  )
    throw new Error("WebM/Opus microphone capture is not supported");
  const target = new URL(options.url);
  if (
    target.protocol !== "wss:" &&
    !(
      target.protocol === "ws:" &&
      ["localhost", "127.0.0.1"].includes(target.hostname)
    )
  )
    throw new Error("Secure WebSocket connection required outside localhost");
  if (!/^[a-f0-9]{64}$/i.test(options.operatorToken))
    throw new Error("Enter the dedicated operator token");
  const media = await navigator.mediaDevices.getUserMedia({ audio: true });
  let socket: WebSocket;
  try {
    socket = new WebSocket(target.toString(), options.operatorToken);
  } catch (e) {
    media.getTracks().forEach((t) => t.stop());
    throw e;
  }
  const recorder = new MediaRecorder(media, {
    mimeType: "audio/webm;codecs=opus",
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timeout);
    if (recorder.state !== "inactive") recorder.stop();
    media.getTracks().forEach((t) => t.stop());
    if (
      socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING
    )
      socket.close();
    options.onStop();
  };
  const timeout = window.setTimeout(() => {
    options.onEvent({
      type: "error",
      message: "Speech relay connection timed out",
    });
    stop();
  }, 15000);
  recorder.ondataavailable = (event) => {
    if (event.data.size && socket.readyState === WebSocket.OPEN) {
      if (socket.bufferedAmount > 512 * 1024) {
        options.onEvent({ type: "error", message: "Audio relay congested" });
        stop();
        return;
      }
      socket.send(event.data);
    }
  };
  recorder.onerror = () => {
    options.onEvent({
      type: "error",
      message: "Microphone recording unavailable",
    });
    stop();
  };
  socket.onmessage = (event) => {
    try {
      const result = JSON.parse(String(event.data)) as RelayEvent;
      if (result.type === "ready") {
        clearTimeout(timeout);
        if (recorder.state === "inactive") recorder.start(250);
      }
      options.onEvent(result);
    } catch {
      options.onEvent({
        type: "error",
        message: "Speech relay returned invalid data",
      });
      stop();
    }
  };
  socket.onerror = () => {
    options.onEvent({
      type: "error",
      message: "Could not reach the speech relay",
    });
    stop();
  };
  socket.onclose = stop;
  return stop;
}
