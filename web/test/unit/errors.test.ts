import { expect, test } from "vitest";
import { StampsError, explain, messageOf } from "../../src/lib/errors.ts";

const failure = (code: number) => `HostError: Error(Contract, #${code})\n\nEvent log (newest first): ...`;

test("a contract error becomes a sentence and keeps its number", () => {
  const error = explain(failure(910));
  expect(error.code).toBe(910);
  expect(error.message).toMatch(/free part of the deposit/);
});

test("the token's error numbers aren't mistaken for ours", () => {
  expect(explain(failure(2)).message).toMatch(/wallet doesn't hold enough/);
});

test("a bad signature and an unknown failure get plain words", () => {
  expect(explain("HostError: Error(Crypto, InvalidInput)").message).toMatch(/claim code isn't valid/);
  expect(explain("something odd").message).toMatch(/Nothing was changed/);
});

test("a lost connection is named as one", () => {
  expect(messageOf(new TypeError("Failed to fetch"))).toMatch(/Can't reach the network/);
  expect(messageOf(new StampsError("Hello"))).toBe("Hello");
  expect(messageOf("odd")).toBe("Something went wrong.");
});

test("every error in the contract has its own sentence", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("../contracts/street-stamps/src/types.rs", "utf8");
  const codes = [...source.matchAll(/^ {4}\w+ = (\d+),$/gm)].map((m) => Number(m[1]));
  expect(codes.length).toBe(14);
  const sentences = new Set(codes.map((code) => explain(failure(code)).message));
  expect(sentences.size).toBe(codes.length);
  expect([...sentences].some((s) => s.includes("wallet"))).toBe(false);
});
