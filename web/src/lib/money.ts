/** Tokens on Stellar usually have 7 decimals, and so does the test dollar. */
const UNIT = 10_000_000n;

export function formatMoney(amount: bigint): string {
  const sign = amount < 0n ? "-" : "";
  const abs = amount < 0n ? -amount : amount;
  const whole = (abs / UNIT).toLocaleString("en-US");
  const digits = (abs % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}$${whole}.${digits.padEnd(2, "0")}`;
}

/** Reads "12", "12.5" or "$12.50". Returns null for anything else, or for zero. */
export function parseMoney(text: string): bigint | null {
  const match = /^\$?(\d{1,9})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match) return null;
  const whole = BigInt(match[1] ?? "0") * UNIT;
  const amount = whole + BigInt((match[2] ?? "").padEnd(7, "0"));
  return amount > 0n ? amount : null;
}
