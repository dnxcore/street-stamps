import { Keypair } from "@stellar/stellar-sdk";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { expect, test } from "vitest";
import { cardId } from "../../src/lib/demo.ts";
import { type Ticket, cardCode, claimCode, fromHex, readCardCode, readClaimCode, signTicket, ticketBytes } from "../../src/lib/ticket.ts";

const CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const PASSPHRASE = "Test SDF Network ; September 2015";
const customer = Keypair.random();
const ticket: Ticket = {
  street: 7,
  card: cardId(customer),
  shop: Keypair.random().publicKey(),
  claim: 2,
  deadline: 1_798_000_000,
};

/** Draws a QR code as a camera would see it, then reads it back. */
function throughCamera(text: string): string | undefined {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const scale = 4;
  const size = (modules.size + 8) * scale;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [row, col] = [Math.floor(y / scale) - 4, Math.floor(x / scale) - 4];
      const inside = row >= 0 && col >= 0 && row < modules.size && col < modules.size;
      if (inside && modules.get(row, col)) pixels.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    }
  }
  return jsQR(pixels, size, size)?.data;
}

test("codes survive a trip through a QR code", () => {
  const signed = signTicket(ticket, customer, CONTRACT, PASSPHRASE);
  expect(readClaimCode(throughCamera(claimCode(signed)) ?? "")).toEqual(signed);
  expect(readCardCode(throughCamera(cardCode(ticket.card)) ?? "")).toBe(ticket.card);
});

test("the signature covers every part of the ticket", () => {
  const signed = signTicket(ticket, customer, CONTRACT, PASSPHRASE);
  const checks = (t: Ticket, contract = CONTRACT, passphrase = PASSPHRASE) =>
    customer.verify(ticketBytes(t, contract, passphrase), fromHex(signed.signature));
  expect(checks(ticket)).toBe(true);
  expect(checks({ ...ticket, street: 8 })).toBe(false);
  expect(checks({ ...ticket, claim: 3 })).toBe(false);
  expect(checks({ ...ticket, deadline: ticket.deadline + 1 })).toBe(false);
  expect(checks({ ...ticket, shop: Keypair.random().publicKey() })).toBe(false);
  expect(checks({ ...ticket, card: cardId(Keypair.random()) })).toBe(false);
  expect(checks(ticket, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA")).toBe(false);
  expect(checks(ticket, CONTRACT, "Another network")).toBe(false);
});

test("anything that isn't one of our codes is refused", () => {
  const good = claimCode(signTicket(ticket, customer, CONTRACT, PASSPHRASE));
  const bad = ["", "hello", "https://example.com", cardCode(ticket.card), good.slice(0, -1), `${good}.x`, good.replace(".7.", ".x.").replace(":7.", ":-7.")];
  for (const text of bad) expect(readClaimCode(text), text).toBeNull();
  for (const text of ["", "abc", good, `${ticket.card}00`]) expect(readCardCode(text), text).toBeNull();
  // A shop may also type the bare card number.
  expect(readCardCode(` ${ticket.card.toUpperCase()} `)).toBe(ticket.card);
});
