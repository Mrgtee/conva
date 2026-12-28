import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteSupportedSegment, formatUsdc } from "../src/domain/pricing.ts";

test("supported active speech is priced precisely in USDC base units", () => {
  assert.deepEqual(quoteSupportedSegment(2500, 0n, 1000000n, true), {
    units: 25000n,
    nextCumulativeUnits: 25000n,
  });
  assert.equal(formatUsdc(25000n), "0.0025000");
});
test("unsupported captions and silence do not incur fees", () => {
  assert.deepEqual(quoteSupportedSegment(3000, 20000n, 1000000n, false), {
    units: 0n,
    nextCumulativeUnits: 20000n,
  });
  assert.equal(quoteSupportedSegment(0, 20000n, 1000000n, true).units, 0n);
});
test("reject cap overshoot and invalid data", () => {
  assert.throws(
    () => quoteSupportedSegment(2, 95n, 100n, true),
    /Budget exceeded/,
  );
  assert.throws(() => quoteSupportedSegment(-1, 0n, 100n, true), RangeError);
  assert.throws(() => quoteSupportedSegment(0.1, 0n, 100n, true), RangeError);
  assert.throws(() => quoteSupportedSegment(0, 110n, 100n, false), RangeError);
});
