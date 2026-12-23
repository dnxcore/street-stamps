import { Keypair } from "@stellar/stellar-sdk";
import type { Stamps, Terms } from "./stamps.ts";
import { toHex } from "./ticket.ts";

/** Made-up shops. None of these is a real business. */
export const DEMO_SHOPS = ["Alder Coffee", "Birch & Bean", "Cedar Cafe"] as const;
export const DEMO_STREET = "Mill Lane (demo)";
export const DEMO_REWARD = "Any coffee";
export const DEMO_TERMS: Terms = { stampValue: 2_000_000n, stampsPerReward: 5, validDays: 30 };
export const DEMO_DEPOSIT = 100_000_000n;

export interface DemoStreet {
  street: number;
  /** Secret keys of throwaway test accounts, in the order of DEMO_SHOPS. */
  shops: [string, string, string];
  /** Secret key of the customer's card. */
  card: string;
}

export function cardId(key: Keypair): string {
  return toHex(key.rawPublicKey());
}

/**
 * Opens a fresh street with three shops and hands the customer five stamps: three from the
 * first shop and two from the third. Every step is a real transaction.
 */
export async function openDemoStreet(stamps: Stamps, onStep: (text: string) => void): Promise<DemoStreet> {
  const [a, b, c] = [Keypair.random(), Keypair.random(), Keypair.random()];
  const customer = Keypair.random();
  const shops = [a, b, c];

  onStep("Creating three test accounts");
  await Promise.all(shops.map((shop) => stamps.chain.fund(shop.publicKey())));
  onStep("Giving each shop 100 test dollars");
  await Promise.all(shops.map((shop) => stamps.drip(shop)));

  onStep(`${DEMO_SHOPS[0]} opens the street`);
  const token = stamps.deployment.testDollar;
  const opened = await stamps.openStreet(a, DEMO_SHOPS[0], DEMO_STREET, DEMO_REWARD, token, DEMO_TERMS);
  const street = opened.value;
  onStep(`${DEMO_SHOPS[1]} is vouched for and joins`);
  await stamps.vouch(street, a, b.publicKey());
  await stamps.join(street, b, DEMO_SHOPS[1]);
  onStep(`${DEMO_SHOPS[2]} is vouched for by both and joins`);
  await stamps.vouch(street, a, c.publicKey());
  await stamps.vouch(street, b, c.publicKey());
  await stamps.join(street, c, DEMO_SHOPS[2]);

  onStep("Each shop deposits $10");
  await Promise.all(shops.map((shop) => stamps.deposit(street, shop, DEMO_DEPOSIT)));
  onStep("The customer collects five stamps");
  await stamps.give(street, a, cardId(customer), 3);
  await stamps.give(street, c, cardId(customer), 2);

  return { street, shops: [a.secret(), b.secret(), c.secret()], card: customer.secret() };
}
