import { resolveSignOutput } from "./references.ts";

/** A credential-free lookup. It never initiates a payment or stores transcripts. */
export function interpretPreview(input: unknown) {
  const text =
    input !== null && typeof input === "object" && "text" in input
      ? input.text
      : undefined;
  if (typeof text !== "string" || text.trim().length === 0 || text.length > 300)
    return {
      ok: false as const,
      error: "Text required, 300 characters maximum",
    };
  return {
    ok: true as const,
    result: {
      text,
      output: resolveSignOutput(text),
      mode: "free-reference-preview",
      chargedUnits: "0",
    },
  };
}
