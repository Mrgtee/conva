export type WordInterval = { start: number; end: number };
export type DeepgramResult = {
  type?: string;
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: {
    alternatives?: Array<{ transcript?: string; words?: WordInterval[] }>;
  };
};
export type TranscriptEvent =
  | { type: "interim"; text: string }
  | { type: "final"; text: string; activeMs: number };
export function unionSpeechMilliseconds(
  intervals: readonly WordInterval[],
): number {
  const valid = intervals
    .filter(
      (w) =>
        Number.isFinite(w.start) &&
        Number.isFinite(w.end) &&
        w.start >= 0 &&
        w.end > w.start,
    )
    .sort((a, b) => a.start - b.start);
  let total = 0,
    from = 0,
    to = 0;
  for (const w of valid) {
    if (w.start > to) {
      total += to - from;
      from = w.start;
      to = w.end;
    } else to = Math.max(to, w.end);
  }
  total += to - from;
  return Math.round(total * 1000);
}
/** Accumulate distinct finalized provider segments until endpointing confirms the utterance. */
export function createUtteranceAssembler() {
  let parts: string[] = [],
    intervals: WordInterval[] = [],
    seen = new Set<string>();
  function ingest(result: DeepgramResult): TranscriptEvent | null {
    if (result.type !== "Results") return null;
    const alternative = result.channel?.alternatives?.[0];
    const text = alternative?.transcript?.trim() ?? "";
    if (!result.is_final)
      return text
        ? { type: "interim", text: [...parts, text].join(" ") }
        : null;
    const validTiming =
      Number.isFinite(result.start) &&
      Number.isFinite(result.duration) &&
      result.start! >= 0 &&
      result.duration! >= 0;
    // Invalid timing or duplicated provider range must not cause paid speech metering.
    if (!validTiming) return null;
    const key = `${result.start}:${result.duration}`;
    if (seen.has(key)) return null;
    seen.add(key);
    if (seen.size > 10000) throw new Error("Provider stream too long");
    if (text) {
      parts.push(text);
      intervals.push(...(alternative?.words ?? []));
    }
    if (!result.speech_final) return null;
    const complete = parts.join(" ").trim();
    const activeMs = unionSpeechMilliseconds(intervals);
    parts = [];
    intervals = [];
    return complete ? { type: "final", text: complete, activeMs } : null;
  }
  return { ingest };
}
