import { expect, test } from "vitest";
import { formatMoney, parseMoney } from "../../src/lib/money.ts";

test("money reads the way people write it", () => {
  expect(formatMoney(0n)).toBe("$0.00");
  expect(formatMoney(6_000_000n)).toBe("$0.60");
  expect(formatMoney(12_345_000_0000n)).toBe("$12,345.00");
  expect(formatMoney(1n)).toBe("$0.0000001");
  expect(formatMoney(-2_000_000n)).toBe("-$0.20");
});

test("only clear, positive amounts are accepted", () => {
  expect(parseMoney("5")).toBe(50_000_000n);
  expect(parseMoney(" $2.50 ")).toBe(25_000_000n);
  expect(parseMoney("0.0000001")).toBe(1n);
  for (const bad of ["", "0", "0.00", "-1", "1,000", "1.23456789", "abc", "1e3"]) expect(parseMoney(bad), bad).toBeNull();
});
