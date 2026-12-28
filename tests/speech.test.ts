import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createUtteranceAssembler,
  unionSpeechMilliseconds,
} from "../src/speech/utterance.ts";
test("union word timestamps excludes pauses and double-counted overlaps", () => {
  assert.equal(
    unionSpeechMilliseconds([
      { start: 0, end: 0.4 },
      { start: 0.2, end: 0.7 },
      { start: 1, end: 1.3 },
      { start: 2, end: 1 },
    ]),
    1000,
  );
});
test("interim text is not final, fragmented utterance is reconstructed, replay ignored", () => {
  const a = createUtteranceAssembler();
  const first = {
    type: "Results",
    is_final: true,
    speech_final: false,
    start: 0,
    duration: 0.4,
    channel: {
      alternatives: [{ transcript: "not", words: [{ start: 0, end: 0.2 }] }],
    },
  };
  assert.deepEqual(a.ingest({ ...first, is_final: false }), {
    type: "interim",
    text: "not",
  });
  assert.equal(a.ingest(first), null);
  assert.equal(a.ingest(first), null);
  const second = {
    type: "Results",
    is_final: true,
    speech_final: true,
    start: 0.4,
    duration: 0.3,
    channel: {
      alternatives: [{ transcript: "one", words: [{ start: 0.4, end: 0.7 }] }],
    },
  };
  assert.deepEqual(a.ingest(second), {
    type: "final",
    text: "not one",
    activeMs: 500,
  });
  assert.equal(a.ingest(second), null);
});
