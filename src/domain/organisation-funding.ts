/** Pilot deposits are exact USDC base units; no floating-point arithmetic. */
export const MIN_ORGANISATION_DEPOSIT = 5000000n;
export const MAX_ORGANISATION_DEPOSIT = 10000000n;

export function parseOrganisationDeposit(value: unknown = "1"): bigint {
  if (typeof value !== "string" || !/^\d{1,2}(?:\.\d{1,7})?$/.test(value))
    throw new Error("Enter a USDC deposit from 0.50 to 1.00.");
  const [whole, fraction = ""] = value.split(".");
  const units = BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
  if (units < MIN_ORGANISATION_DEPOSIT || units > MAX_ORGANISATION_DEPOSIT)
    throw new Error("Enter a USDC deposit from 0.50 to 1.00.");
  return units;
}
