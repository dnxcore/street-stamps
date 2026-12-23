/** Runs against the contracts on the local network. Start it with `npm run demo -- --no-app`. */
import { existsSync, readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeAll, expect, test } from "vitest";
import { DEMO_TERMS, type DemoStreet, cardId, openDemoStreet } from "../../src/lib/demo.ts";
import type { Deployment } from "../../src/lib/network.ts";
import { Stamps } from "../../src/lib/stamps.ts";
import { signTicket, ticketBytes, toHex } from "../../src/lib/ticket.ts";

const file = "../deployments/local.json";
if (!existsSync(file)) throw new Error("Run `npm run demo -- --no-app` first.");
const deployment = JSON.parse(readFileSync(file, "utf8")) as Deployment;
const stamps = new Stamps(deployment);
let demo: DemoStreet;
let keys: [Keypair, Keypair, Keypair];
let customer: Keypair;

beforeAll(async () => {
  demo = await openDemoStreet(stamps, () => {});
  keys = demo.shops.map((s) => Keypair.fromSecret(s)) as typeof keys;
  customer = Keypair.fromSecret(demo.card);
});

test("the phone signs exactly the bytes the contract checks", async () => {
  const card = cardId(customer);
  const shop = keys[1].publicKey();
  const deadline = 1_900_000_000;
  const mine = toHex(ticketBytes({ street: demo.street, card, shop, claim: 0, deadline }, deployment.streetStamps, deployment.passphrase));
  expect(mine).toBe(await stamps.claimMessage(demo.street, card, shop, deadline));
});

test("the street reads back as it was opened", async () => {
  const street = await stamps.street(demo.street);
  expect(street.terms).toEqual(DEMO_TERMS);
  expect(street.shops.map((s) => [s.name, s.active, s.liveStamps, s.free])).toEqual([
    ["Alder Coffee", true, 3, 94_000_000n],
    ["Birch & Bean", true, 0, 100_000_000n],
    ["Cedar Cafe", true, 2, 96_000_000n],
  ]);
});

test("the contract's refusals arrive as plain words", async () => {
  await expect(stamps.withdraw(demo.street, keys[0], 100_000_000n)).rejects.toThrow(/free part of the deposit/);
  await expect(stamps.street(999_999)).rejects.toThrow(/no street with that number/);
  await expect(stamps.deposit(demo.street, keys[0], 9_000_000_000n)).rejects.toThrow(/wallet doesn't hold enough/);
  const card = cardId(customer);
  const deadline = Math.floor(Date.now() / 1000) + 300;
  const stranger = Keypair.random();
  const forged = signTicket(
    { street: demo.street, card, shop: keys[1].publicKey(), claim: 0, deadline },
    stranger,
    deployment.streetStamps,
    deployment.passphrase,
  );
  await expect(stamps.claim(keys[1], forged)).rejects.toThrow(/claim code isn't valid/);
});

test("three shops can stamp the same card at the same moment", async () => {
  const card = cardId(Keypair.random());
  await Promise.all(keys.map((shop) => stamps.give(demo.street, shop, card, 1)));
  expect((await stamps.card(demo.street, card)).stamps).toHaveLength(3);
});
