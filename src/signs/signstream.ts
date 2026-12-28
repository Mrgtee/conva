/** Server-only client for real English-to-BSL generation. */
const TOKEN = "https://token.api.production.signapsesolutions.com/token";
const GENERATE = "https://ai.api.production.signapsesolutions.com/v2/generate";
export type GeneratedSign = {
  kind: "generated";
  language: "BSL";
  provider: "Signapse SignStream";
  label: string;
  mediaUrl: string;
};
export function createSignStream(
  config: { publishableKey: string; secretKey: string },
  fetcher: typeof fetch = fetch,
) {
  if (!config.publishableKey.trim() || !config.secretKey.trim())
    throw new Error("Missing SignStream credentials");
  let cached: { token: string; expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;
  async function token(): Promise<string> {
    if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    if (pending) return pending;
    pending = (async () => {
      const form = new FormData();
      form.set("client_id", config.publishableKey);
      form.set("client_secret", config.secretKey);
      form.set("grant_type", "client_credentials");
      const result = await fetcher(TOKEN, {
        method: "POST",
        body: form,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });
      if (!result.ok)
        throw new Error(
          "SignStream authentication failed (" + result.status + ")",
        );
      const body = (await result.json()) as {
        access_token?: unknown;
        expires_in?: unknown;
      };
      if (
        typeof body.access_token !== "string" ||
        !body.access_token ||
        typeof body.expires_in !== "number" ||
        body.expires_in <= 0
      )
        throw new Error("Invalid SignStream authentication response");
      cached = {
        token: body.access_token,
        expiresAt: Date.now() + Math.min(body.expires_in, 900) * 1000,
      };
      return cached.token;
    })();
    try {
      return await pending;
    } finally {
      pending = undefined;
    }
  }
  async function generate(text: string): Promise<GeneratedSign> {
    const input = text.trim();
    if (!input || input.length > 300)
      throw new RangeError(
        "Translation requires 1-300 characters per utterance",
      );
    for (let attempt = 0; attempt < 2; attempt++) {
      const accessToken = await token();
      const response = await fetcher(GENERATE, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + accessToken,
        },
        body: JSON.stringify({
          content: { type: "text", data: input },
          output: {
            format: "mp4",
            delivery: {
              method: "download",
              config: {
                language: "BSL",
                digitalSigner: "RAE",
                quality: "low",
                codec: "h264",
              },
            },
          },
          context: { application: "conva" },
        }),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(45000),
      });
      if (response.status === 401 && attempt === 0) {
        cached = undefined;
        continue;
      }
      if (response.status !== 303)
        throw new Error(
          "SignStream translation unavailable (" + response.status + ")",
        );
      let url: URL;
      try {
        url = new URL(response.headers.get("location") ?? "");
      } catch {
        throw new Error("SignStream returned invalid media location");
      }
      if (url.protocol !== "https:" || url.username || url.password)
        throw new Error("SignStream returned unsafe media location");
      return {
        kind: "generated",
        language: "BSL",
        provider: "Signapse SignStream",
        label: input,
        mediaUrl: url.toString(),
      };
    }
    throw new Error("SignStream authentication expired");
  }
  return { generate };
}
export type SignStream = ReturnType<typeof createSignStream>;
