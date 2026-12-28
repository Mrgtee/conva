import Fastify, { type FastifyRequest } from "fastify";
import websocket from "@fastify/websocket";
import WebSocket from "ws";
import { timingSafeEqual } from "node:crypto";
import { createSignStream } from "../signs/signstream.ts";
import { createLiveService } from "../stellar/live.ts";
import { interpretPreview } from "../signs/interpret.ts";
import { clips } from "../signs/catalogue.ts";
import { createUtteranceAssembler } from "../speech/utterance.ts";
import {
  createProvider,
  type PreparedSegment,
  FIXED_DEMO_UNITS,
} from "../stellar/provider.ts";
import { openAtomicStore } from "../stellar/store.ts";
import {
  inspectFundedChannel,
  type ChannelPolicy,
} from "../stellar/network.ts";

export type ApiConfig = {
  operatorToken?: string;
  deepgramKey?: string;
  allowedOrigin: string;
  payment?: { policy: ChannelPolicy; secret: string; database: string };
  live?: {
    publishableKey: string;
    secretKey: string;
    commitmentSecret: string;
    clientDatabase: string;
    maxRequests: number;
  };
};
export const DEMO_IDS = ["one", "two", "three"] as const;
function authenticated(input: unknown, expected: string | undefined) {
  if (typeof input !== "string" || !expected || expected.length < 32)
    return false;
  const a = Buffer.from(input),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export async function buildApi(config: ApiConfig) {
  const app = Fastify({ bodyLimit: 4096, logger: false });
  await app.register(websocket, { options: { maxPayload: 65536 } });
  let payment: ReturnType<typeof createProvider> | null = null;
  let live: ReturnType<typeof createLiveService> | null = null;
  if (config.live && !config.payment)
    throw new Error(
      "Live translation requires a verified funded Mainnet channel",
    );
  if (config.payment) {
    if (config.payment.policy.capUnits > 1000000n)
      throw new Error("Founder demo cap cannot exceed 0.10 USDC");
    if (!config.operatorToken || config.operatorToken.length < 32)
      throw new Error("Mainnet demo requires strong operator authentication");
    await inspectFundedChannel(config.payment.policy);
    const db = openAtomicStore(config.payment.database);
    app.addHook("onClose", async () => db.close());
    payment = createProvider(
      config.payment.policy,
      db.store,
      config.payment.secret,
    );
    if (config.live) {
      const client = openAtomicStore(config.live.clientDatabase);
      app.addHook("onClose", async () => client.close());
      live = createLiveService({
        policy: config.payment.policy,
        commitmentSecret: config.live.commitmentSecret,
        clientStore: client.store,
        serverStore: db.store,
        provider: payment,
        signing: createSignStream(config.live),
        maxRequests: config.live.maxRequests,
      });
    }
  }
  app.get("/health", async () => ({
    status: "ok",
    preview: true,
    deepgramConfigured: !!config.deepgramKey,
    mainnetDemoConfigured: !!payment,
    liveTranslationConfigured: !!live,
  }));
  app.post("/v1/interpret", async (request, reply) => {
    const result = interpretPreview(request.body);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return reply.header("Cache-Control", "no-store").send(result.result);
  });
  app.get("/v1/session", async (request, reply) => {
    if (
      !authenticated(
        request.headers["x-conva-operator-token"],
        config.operatorToken,
      )
    )
      return reply.code(401).send({ error: "Operator authorization required" });
    if (!live)
      return reply.code(503).send({ error: "Live signing is not configured" });
    try {
      return reply
        .header("Cache-Control", "no-store")
        .send(await live.status());
    } catch {
      return reply
        .code(503)
        .send({ error: "Live session status could not be verified" });
    }
  });
  app.post("/v1/live", async (request, reply) => {
    if (
      !authenticated(
        request.headers["x-conva-operator-token"],
        config.operatorToken,
      )
    )
      return reply.code(401).send({ error: "Operator authorization required" });
    if (!live)
      return reply.code(503).send({
        error:
          "Live signing requires a configured AI provider and funded Mainnet channel; nothing charged",
      });
    const body = request.body as {
      id?: unknown;
      text?: unknown;
      consent?: unknown;
    } | null;
    if (
      !body ||
      typeof body.id !== "string" ||
      typeof body.text !== "string" ||
      body.consent !== true ||
      !body.text.trim() ||
      body.text.length > 300
    )
      return reply
        .code(400)
        .send({ error: "Invalid request or consent missing" });
    try {
      return reply
        .header("Cache-Control", "no-store")
        .send(await live.run(body.id, body.text));
    } catch {
      return reply.code(409).send({
        error:
          "Live translation or payment could not be confirmed. Pause and inspect operator state before retrying.",
      });
    }
  });
  app.get<{ Params: { id: string } }>(
    "/v1/demo/:id",
    async (request, reply) => {
      if (
        !authenticated(
          request.headers["x-conva-operator-token"],
          config.operatorToken,
        )
      )
        return reply
          .code(401)
          .send({ error: "Operator authorization required" });
      if (!payment)
        return reply.code(503).send({
          error: "Mainnet demonstration not configured; nothing charged",
        });
      const clip = clips.find((c) => c.id === request.params.id);
      if (!clip)
        return reply.code(404).send({ error: "Unknown founder demo fixture" });
      const segment: PreparedSegment = {
        id: `demo-${clip.id}`,
        clipId: clip.id,
        version: clip.sha256,
        pricingMode: "fixed-demo",
      };
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      const response = await payment.serve(
        new Request(`http://localhost${request.url}`, {
          method: "GET",
          headers,
        }),
        segment,
      );
      for (const [name, value] of response.headers)
        if (name !== "content-length") reply.header(name, value);
      reply.code(response.status);
      if (response.status !== 200) return reply.send(await response.text());
      const receipt = await response.json();
      return {
        ...receipt,
        mode: "founder-only-fixed-developer-demo",
        fixedPriceUnits: FIXED_DEMO_UNITS.toString(),
        output: {
          label: clip.label,
          source: clip.source,
          author: clip.author,
          license: clip.license,
        },
        notice:
          "This is a developer billing demonstration. The source reference is freely available; no public interpretation fee is enabled.",
      };
    },
  );
  let activeAudio = false;
  app.get(
    "/v1/audio",
    { websocket: true },
    (socket, request: FastifyRequest) => {
      if (
        !config.deepgramKey ||
        !authenticated(
          request.headers["x-conva-operator-token"] ?? socket.protocol,
          config.operatorToken,
        ) ||
        request.headers.origin !== config.allowedOrigin ||
        activeAudio
      ) {
        socket.close(1008, "Audio stream not authorized");
        return;
      }
      activeAudio = true;
      const params = new URLSearchParams({
        model: "nova-3",
        language: "en-GB",
        interim_results: "true",
        endpointing: "400",
        punctuate: "true",
        smart_format: "true",
      });
      // Browser MediaRecorder sends containerized WebM audio; no raw format override.
      const upstream = new WebSocket(
        `wss://api.deepgram.com/v1/listen?${params}`,
        { headers: { Authorization: `Token ${config.deepgramKey}` } },
      );
      const assembler = createUtteranceAssembler();
      const send = (event: unknown) => {
        if (socket.readyState === WebSocket.OPEN)
          socket.send(JSON.stringify(event));
      };
      let closed = false,
        bytes = 0;
      const stop = () => {
        if (closed) return;
        closed = true;
        activeAudio = false;
        clearTimeout(timer);
        if (
          upstream.readyState === WebSocket.OPEN ||
          upstream.readyState === WebSocket.CONNECTING
        )
          upstream.close();
        if (socket.readyState === WebSocket.OPEN) socket.close(1000);
      };
      const timer = setTimeout(() => {
        send({ type: "error", message: "Demo audio session limit reached" });
        stop();
      }, 180000);
      upstream.on("open", () => send({ type: "ready", provider: "Deepgram" }));
      upstream.on("message", (data) => {
        try {
          const result = assembler.ingest(JSON.parse(data.toString()));
          if (result) send(result);
        } catch {
          send({ type: "error", message: "Invalid provider event" });
          stop();
        }
      });
      upstream.on("error", () => {
        send({ type: "error", message: "Speech provider unavailable" });
        stop();
      });
      upstream.on("close", stop);
      socket.on("message", (data, binary) => {
        if (!binary || upstream.readyState !== WebSocket.OPEN) {
          stop();
          return;
        }
        const buffer = Buffer.isBuffer(data)
          ? data
          : Buffer.concat(
              Array.isArray(data) ? data : [Buffer.from(data as ArrayBuffer)],
            );
        bytes += buffer.length;
        if (bytes > 8 * 1024 * 1024 || upstream.bufferedAmount > 512 * 1024) {
          send({ type: "error", message: "Audio limit exceeded" });
          stop();
          return;
        }
        upstream.send(buffer);
      });
      socket.on("close", stop);
      socket.on("error", stop);
    },
  );
  return app;
}
