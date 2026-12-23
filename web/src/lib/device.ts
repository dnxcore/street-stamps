import { Keypair } from "@stellar/stellar-sdk";
import type { DemoStreet } from "./demo.ts";

/**
 * Keys kept in this browser. They are for test networks only: anyone who can open this
 * browser can use them, and clearing the site's data loses them.
 */
const CARD = "street-stamps.card";
const SHOP = "street-stamps.shop";
const DEMO = "street-stamps.demo";

function readKey(name: string): Keypair | null {
  const secret = localStorage.getItem(name);
  try {
    return secret ? Keypair.fromSecret(secret) : null;
  } catch {
    return null;
  }
}

/** The customer's card. Made on the first visit. It needs no account on Stellar. */
export function deviceCard(): Keypair {
  const saved = readKey(CARD);
  if (saved) return saved;
  const key = Keypair.random();
  localStorage.setItem(CARD, key.secret());
  return key;
}

export function deviceShop(): Keypair | null {
  return readKey(SHOP);
}

export function saveDeviceShop(key: Keypair): void {
  localStorage.setItem(SHOP, key.secret());
}

/** The demo street belongs to one deployment, so a new deployment starts a new one. */
export function savedDemo(contract: string): DemoStreet | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DEMO) ?? "null") as (DemoStreet & { contract: string }) | null;
    return saved?.contract === contract ? saved : null;
  } catch {
    return null;
  }
}

export function saveDemo(contract: string, demo: DemoStreet): void {
  localStorage.setItem(DEMO, JSON.stringify({ ...demo, contract }));
}
