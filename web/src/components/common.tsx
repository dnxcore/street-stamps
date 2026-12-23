import { type ReactNode, useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Action } from "../hooks.ts";
import { formatMoney } from "../lib/money.ts";
import type { Deployment } from "../lib/network.ts";
import type { Receipt, Shop, Stamp, Street } from "../lib/stamps.ts";

/** One ink per shop, by joining order. All are dark enough for white text. */
const INKS = ["#b5442e", "#1f6f6b", "#6a3d73", "#8a5a00", "#2e5a9c", "#4d6b1f", "#9c2e5a", "#45505c"];

export function inkOf(street: Street, shop: string): string {
  const index = street.shops.findIndex((s) => s.address === shop);
  return INKS[Math.max(index, 0) % INKS.length] ?? "#45505c";
}

export function nameOf(street: Street, shop: string): string {
  return street.shops.find((s) => s.address === shop)?.name ?? "Unknown shop";
}

export function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
}

export function short(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function StampCard({ street, stamps }: { street: Street; stamps: Stamp[] }) {
  const need = street.terms.stampsPerReward;
  const slots = Math.max(need, stamps.length);
  return (
    <ol className="stamp-card" aria-label={`${stamps.length} of ${need} stamps`}>
      {Array.from({ length: slots }, (_, i) => {
        const stamp = stamps[i];
        if (!stamp) return <li key={i} className="slot" aria-label="Empty" />;
        const name = nameOf(street, stamp.shop);
        const until = stamp.goodUntil.toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
        return (
          <li key={i} className="slot stamped" style={{ color: inkOf(street, stamp.shop) }} title={`${name}, good until ${until}`}>
            <span aria-hidden="true">{initials(name)}</span>
            <span className="sr-only">{`${name}, good until ${until}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Legend({ street, stamps }: { street: Street; stamps: Stamp[] }) {
  const shops = [...new Set(stamps.map((s) => s.shop))];
  return (
    <ul className="legend">
      {shops.map((shop) => {
        const mine = stamps.filter((s) => s.shop === shop);
        return (
          <li key={shop}>
            <span className="dot" style={{ background: inkOf(street, shop) }} aria-hidden="true" />
            {nameOf(street, shop)}: {mine.length}
          </li>
        );
      })}
    </ul>
  );
}

export function Slip({ street, receipt, server }: { street: Street; receipt: Receipt; server: string }) {
  return (
    <div className="slip" role="status">
      <strong>{street.reward} served by {nameOf(street, server)}</strong>
      <ul>
        {receipt.shares.map((share) => (
          <li key={share.shop}>
            <span>
              {share.shop === server ? `${nameOf(street, share.shop)}, from its own deposit` : `${nameOf(street, share.shop)} pays`}
              {` (${share.stamps} ${share.stamps === 1 ? "stamp" : "stamps"})`}
            </span>
            <span className="num">{formatMoney(share.amount)}</span>
          </li>
        ))}
        <li className="total">
          <span>{nameOf(street, server)} receives</span>
          <span className="num">{formatMoney(receipt.total)}</span>
        </li>
      </ul>
    </div>
  );
}

export function ShopMoney({ shop }: { shop: Shop }) {
  return (
    <dl className="money">
      <div><dt>Deposit</dt><dd className="num">{formatMoney(shop.deposit)}</dd></div>
      <div><dt>Behind live stamps</dt><dd className="num">{formatMoney(shop.backing)}</dd></div>
      <div><dt>Free</dt><dd className="num">{formatMoney(shop.free)}</dd></div>
    </dl>
  );
}

export function TxLink({ deployment, hash, children }: { deployment: Deployment; hash: string; children: ReactNode }) {
  if (!deployment.explorer) return <span className="hash">Transaction {short(hash)}</span>;
  return (
    <a href={`${deployment.explorer}/tx/${hash}`} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function Status({ action }: { action: Action }) {
  return (
    <div aria-live="polite" className="status">
      {action.busy && <p className="busy">{action.busy}…</p>}
      {action.error && <p className="error">{action.error}</p>}
      {action.done && <p className="done">{action.done}</p>}
    </div>
  );
}

export function Qr({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let current = true;
    void QRCode.toString(text, { type: "svg", margin: 2, errorCorrectionLevel: "M" }).then((s) => current && setSvg(s));
    return () => {
      current = false;
    };
  }, [text]);
  // The markup comes from the QR library, not from the text it encodes.
  return <div className="qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function CopyButton({ text, children }: { text: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button type="button" className="quiet" onClick={() => void copy()}>
      {copied ? "Copied" : children}
    </button>
  );
}
