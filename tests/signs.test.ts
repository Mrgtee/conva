import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { clips, matchStandaloneNumber } from "../src/signs/catalogue.ts";

test("matches complete standalone words and numeric ASR variants", () => {
  assert.equal(matchStandaloneNumber(" ONE! ")?.id, "one");
  assert.equal(matchStandaloneNumber("2")?.id, "two");
  assert.equal(matchStandaloneNumber("Three.")?.id, "three");
});
test("never strips negation, amounts or compound meaning to produce a sign", () => {
  for (const text of [
    "not one",
    "two hundred",
    "one two",
    "3.5",
    "can you help?",
    "one please",
    "",
  ])
    assert.equal(matchStandaloneNumber(text), null);
});
test("downloaded assets match recorded source bytes and retain licensing", () => {
  for (const clip of clips) {
    assert.equal(
      createHash("sha256")
        .update(readFileSync("public" + clip.src))
        .digest("hex"),
      clip.sha256,
    );
    assert.ok(clip.author && clip.license);
    assert.equal(clip.review, "source-labelled-unreviewed");
  }
});

import {
  resolveSignOutput,
  references,
  embedDocument,
} from "../src/signs/references.ts";
test("whole greeting routes to publisher embed and never falls through to an isolated word", () => {
  assert.equal(resolveSignOutput("Hello, how are you?")?.kind, "reference");
  const sign = resolveSignOutput("thank you");
  assert.equal(sign?.kind, "reference");
  assert.equal(resolveSignOutput("no thanks"), null);
  assert.equal(resolveSignOutput("hello my name is unknown"), null);
  assert.equal(references.length, 10);
  assert.match(embedDocument(references[0]), /data-vidref="hhwsjrciuw"/);
});
