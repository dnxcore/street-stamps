import { useEffect, useMemo, useState } from "react";
import { useLoaded } from "../hooks.ts";
import { cardId } from "../lib/demo.ts";
import { deviceCard } from "../lib/device.ts";
import type { Stamps } from "../lib/stamps.ts";
import { type SignedTicket, TICKET_SECONDS, cardCode, claimCode, signTicket } from "../lib/ticket.ts";
import { CopyButton, Legend, Qr, StampCard, nameOf } from "./common.tsx";

export function CardPage({ stamps, id }: { stamps: Stamps; id: number }) {
  const key = useMemo(deviceCard, []);
  const card = cardId(key);
  const [ticket, setTicket] = useState<SignedTicket | null>(null);
  const state = useLoaded(
    async () => {
      const [street, held] = await Promise.all([stamps.street(id), stamps.card(id, card)]);
      return { street, held };
    },
    [stamps, id, card],
    3000,
  );

  if (!state.data) return <p className="busy">{state.error ?? "Loading your card…"}</p>;
  const { street, held } = state.data;
  const need = street.terms.stampsPerReward;
  const served = ticket !== null && held.claims > ticket.claim;

  function claimAt(shop: string) {
    const deadline = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
    const { streetStamps, passphrase } = stamps.deployment;
    setTicket(signTicket({ street: id, card, shop, claim: held.claims, deadline }, key, streetStamps, passphrase));
  }

  return (
    <section className="narrow">
      <h1>{street.name}</h1>
      <p>{need} stamps from any shop on this street buy: {street.reward.toLowerCase()}.</p>
      <StampCard street={street} stamps={held.stamps} />
      <Legend street={street} stamps={held.stamps} />

      {served && ticket && (
        <div className="slip" role="status">
          <strong>Served at {nameOf(street, ticket.shop)}. Enjoy!</strong>
          <button type="button" className="quiet" onClick={() => setTicket(null)}>Done</button>
        </div>
      )}
      {ticket && !served && (
        <ClaimTicket ticket={ticket} shop={nameOf(street, ticket.shop)} onCancel={() => setTicket(null)} />
      )}
      {!ticket && held.stamps.length >= need && (
        <>
          <h2>Where are you?</h2>
          <div className="row">
            {street.shops.filter((s) => s.active).map((shop) => (
              <button key={shop.address} type="button" className="primary" onClick={() => claimAt(shop.address)}>
                Claim at {shop.name}
              </button>
            ))}
          </div>
        </>
      )}
      {!ticket && (
        <>
          <h2>Collect stamps</h2>
          <p>Show this code at the till.</p>
          <Qr text={cardCode(card)} label="Your card code" />
          <CopyButton text={cardCode(card)}>Copy card code</CopyButton>
          <p className="muted">
            This card is a key kept in this browser. You need no wallet and pay no fees. If you clear this site's data, the card is gone.
          </p>
        </>
      )}
      {state.error && <p className="error">{state.error}</p>}
    </section>
  );
}

function ClaimTicket({ ticket, shop, onCancel }: { ticket: SignedTicket; shop: string; onCancel: () => void }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = ticket.deadline - now;
  if (left <= 0) {
    return (
      <div className="slip">
        <strong>This claim code has run out.</strong>
        <button type="button" className="quiet" onClick={onCancel}>Make a new one</button>
      </div>
    );
  }
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className="slip">
      <strong>Show this to {shop}</strong>
      <Qr text={claimCode(ticket)} label={`Claim code for ${shop}`} />
      <p className="muted">Works once, only at {shop}, for {time}.</p>
      <div className="row">
        <CopyButton text={claimCode(ticket)}>Copy claim code</CopyButton>
        <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
