import { Address, Keypair, StrKey, hash, nativeToScVal, scvSortedMap, xdr } from "@stellar/stellar-sdk";

/**
 * A claim ticket: the customer's signed permission for one shop to use up one reward's worth
 * of stamps. It names the shop, the claim number and a deadline, so it works once, there, and
 * only for a few minutes.
 */
export interface Ticket {
  street: number;
  card: string;
  shop: string;
  /** How many rewards the card had claimed when this was signed. */
  claim: number;
  /** Seconds since 1970. */
  deadline: number;
}

export interface SignedTicket extends Ticket {
  /** 64 bytes, as hex. */
  signature: string;
}

export const TICKET_SECONDS = 5 * 60;
const CARD_PREFIX = "stamps-card:";
const CLAIM_PREFIX = "stamps-claim:";

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fromHex(text: string): Uint8Array {
  const pairs = text.match(/../g) ?? [];
  return Uint8Array.from(pairs, (pair) => Number.parseInt(pair, 16));
}

export function bytesArg(hex: string): xdr.ScVal {
  return nativeToScVal(fromHex(hex), { type: "bytes" });
}

export function addressArg(address: string): xdr.ScVal {
  return new Address(address).toScVal();
}

/** The bytes the customer signs. They must equal the contract's `claim_message`. */
export function ticketBytes(ticket: Ticket, contract: string, passphrase: string): Uint8Array {
  const field = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
  const map = scvSortedMap([
    field("card", bytesArg(ticket.card)),
    field("claim", nativeToScVal(ticket.claim, { type: "u32" })),
    field("contract", addressArg(contract)),
    field("deadline", nativeToScVal(ticket.deadline, { type: "u64" })),
    field("network", nativeToScVal(hash(new TextEncoder().encode(passphrase)), { type: "bytes" })),
    field("shop", addressArg(ticket.shop)),
    field("street", nativeToScVal(ticket.street, { type: "u32" })),
  ]);
  return map.toXDR();
}

export function signTicket(ticket: Ticket, key: Keypair, contract: string, passphrase: string): SignedTicket {
  const signature = key.sign(ticketBytes(ticket, contract, passphrase));
  return { ...ticket, signature: toHex(signature) };
}

/** What the customer's QR code says when they collect stamps. */
export function cardCode(card: string): string {
  return CARD_PREFIX + card;
}

export function readCardCode(text: string): string | null {
  const card = text.trim().toLowerCase().replace(CARD_PREFIX, "");
  return /^[0-9a-f]{64}$/.test(card) ? card : null;
}

/** What the customer's QR code says when they claim. */
export function claimCode(t: SignedTicket): string {
  return CLAIM_PREFIX + [t.street, t.card, t.shop, t.claim, t.deadline, t.signature].join(".");
}

export function readClaimCode(text: string): SignedTicket | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(CLAIM_PREFIX)) return null;
  const [street, card, shop, claim, deadline, signature, extra] = trimmed.slice(CLAIM_PREFIX.length).split(".");
  const whole = /^\d{1,12}$/;
  if (!street || !card || !shop || !claim || !deadline || !signature || extra !== undefined) return null;
  if (![street, claim, deadline].every((n) => whole.test(n))) return null;
  if (!/^[0-9a-f]{64}$/.test(card) || !/^[0-9a-f]{128}$/.test(signature)) return null;
  if (!StrKey.isValidEd25519PublicKey(shop) && !StrKey.isValidContract(shop)) return null;
  return { street: Number(street), card, shop, claim: Number(claim), deadline: Number(deadline), signature };
}
