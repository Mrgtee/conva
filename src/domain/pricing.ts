/** One USDC has seven decimal places; 0.001 USDC per second is 10 base units per millisecond. */
export const USDC_UNITS_PER_MILLISECOND = 10n;
export const STELLAR_NETWORK = "stellar:pubnet" as const;
export type Quote = { units: bigint; nextCumulativeUnits: bigint };

export function quoteSupportedSegment(
  durationMs: number,
  currentUnits: bigint,
  capUnits: bigint,
  supported: boolean,
  rateUnitsPerMillisecond = USDC_UNITS_PER_MILLISECOND,
): Quote {
  if (
    !Number.isSafeInteger(durationMs) ||
    durationMs < 0 ||
    currentUnits < 0n ||
    capUnits < currentUnits ||
    rateUnitsPerMillisecond <= 0n
  ) {
    throw new RangeError("Invalid segment duration or budget");
  }
  const units = supported ? BigInt(durationMs) * rateUnitsPerMillisecond : 0n;
  const nextCumulativeUnits = currentUnits + units;
  if (nextCumulativeUnits > capUnits) throw new RangeError("Budget exceeded");
  return { units, nextCumulativeUnits };
}

export function formatUsdc(units: bigint): string {
  if (units < 0n) throw new RangeError("Invalid negative base units");
  return `${units / 10000000n}.${(units % 10000000n).toString().padStart(7, "0")}`;
}
