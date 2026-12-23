/**
 * Runs the whole story on a test network with fresh accounts, checks every number, and saves
 * the transaction hashes in docs/evidence/ so that anyone can look them up.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { DEMO_SHOPS, cardId, openDemoStreet } from "../web/src/lib/demo.ts";
import { formatMoney } from "../web/src/lib/money.ts";
import { Stamps } from "../web/src/lib/stamps.ts";
import { TICKET_SECONDS, signTicket } from "../web/src/lib/ticket.ts";
import { ROOT, loadDeployment, networkFromArgs } from "./common.ts";

const network = networkFromArgs();
const deployment = loadDeployment(network);
if (!deployment) {
  console.error(`Nothing is deployed there yet. Run: npm run deploy:${network}`);
  process.exit(1);
}

const stamps = new Stamps(deployment);
const demo = await openDemoStreet(stamps, (step) => console.log(`- ${step}`));
const [a, b, c] = demo.shops.map((secret) => Keypair.fromSecret(secret)) as [Keypair, Keypair, Keypair];
const customer = Keypair.fromSecret(demo.card);
const card = cardId(customer);

// Must-have 1: Alder has $10 and 3 live stamps, so $0.60 has to stay.
await assert.rejects(stamps.withdraw(demo.street, a, 94_000_001n), { code: 910 });
console.log("- Alder can't withdraw the money behind its live stamps");

// Must-have 2: the claim at Birch.
const token = deployment.testDollar;
const before = await stamps.walletBalance(token, b.publicKey());
const { claims } = await stamps.card(demo.street, card);
const deadline = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
const ticket = signTicket(
  { street: demo.street, card, shop: b.publicKey(), claim: claims, deadline },
  customer,
  deployment.streetStamps,
  deployment.passphrase,
);
const claim = await stamps.claim(b, ticket);
const after = await stamps.walletBalance(token, b.publicKey());
assert.equal(after - before, 10_000_000n);
assert.deepEqual(
  claim.value.shares.map((s) => [s.shop, s.stamps, s.amount]),
  [
    [a.publicKey(), 3, 6_000_000n],
    [c.publicKey(), 2, 4_000_000n],
  ],
);
assert.equal((await stamps.card(demo.street, card)).stamps.length, 0);
console.log(`- ${DEMO_SHOPS[1]} serves a coffee and receives ${formatMoney(claim.value.total)}`);

await assert.rejects(stamps.claim(b, ticket));
console.log("- The same ticket is refused the second time");

const street = await stamps.street(demo.street);
const evidence = {
  network,
  streetStamps: deployment.streetStamps,
  testDollar: token,
  street: demo.street,
  claimTransaction: claim.hash,
  explorer: deployment.explorer ? `${deployment.explorer}/tx/${claim.hash}` : null,
  receipt: claim.value.shares.map((s) => ({
    shop: street.shops.find((x) => x.address === s.shop)?.name,
    stamps: s.stamps,
    pays: formatMoney(s.amount),
  })),
  checkedAt: new Date().toISOString(),
};
if (network === "testnet") {
  mkdirSync(join(ROOT, "docs/evidence"), { recursive: true });
  writeFileSync(join(ROOT, "docs/evidence/testnet.json"), `${JSON.stringify(evidence, null, 2)}\n`);
}
console.log(JSON.stringify(evidence, null, 2));
