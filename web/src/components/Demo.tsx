import { useMemo, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import { useAction, useLoaded } from "../hooks.ts";
import { type DemoStreet, cardId, openDemoStreet } from "../lib/demo.ts";
import { saveDemo, savedDemo } from "../lib/device.ts";
import { formatMoney } from "../lib/money.ts";
import type { Receipt, Stamps } from "../lib/stamps.ts";
import { TICKET_SECONDS, signTicket } from "../lib/ticket.ts";
import { Legend, ShopMoney, Slip, StampCard, Status, TxLink, inkOf } from "./common.tsx";

export function Demo({ stamps }: { stamps: Stamps }) {
  const contract = stamps.deployment.streetStamps;
  const [demo, setDemo] = useState<DemoStreet | null>(() => savedDemo(contract));
  const [steps, setSteps] = useState<string[]>([]);
  const action = useAction();

  function start() {
    setSteps([]);
    void action.run("Setting up the street", async () => {
      const opened = await openDemoStreet(stamps, (step) => setSteps((all) => [...all, step]));
      saveDemo(contract, opened);
      setDemo(opened);
    });
  }

  return (
    <section>
      <h1>Demo street</h1>
      <p>
        Three made-up cafes and one customer, all on this page. Every button sends a real transaction on{" "}
        {stamps.deployment.label}. The money is a test token with no value.
      </p>
      {action.busy ? (
        <ol className="steps">
          {steps.map((step, i) => (
            <li key={step} className={i === steps.length - 1 ? "now" : "past"}>{step}</li>
          ))}
        </ol>
      ) : (
        <button type="button" className={demo ? "quiet" : "primary"} onClick={start}>
          {demo ? "Start a new demo street" : "Set up the demo street"}
        </button>
      )}
      {action.error && <Status action={action} />}
      {demo && !action.busy && <DemoStreetView key={demo.street} stamps={stamps} demo={demo} />}
    </section>
  );
}

function DemoStreetView({ stamps, demo }: { stamps: Stamps; demo: DemoStreet }) {
  const customer = useMemo(() => Keypair.fromSecret(demo.card), [demo]);
  const shopKeys = useMemo(() => new Map(demo.shops.map((s) => Keypair.fromSecret(s)).map((k) => [k.publicKey(), k])), [demo]);
  const card = cardId(customer);
  const [last, setLast] = useState<{ receipt: Receipt; server: string; hash: string } | null>(null);
  const action = useAction();
  const state = useLoaded(
    async () => {
      const [street, held] = await Promise.all([stamps.street(demo.street), stamps.card(demo.street, card)]);
      return { street, held };
    },
    [stamps, demo.street, card],
  );

  if (!state.data) return <p className="busy">{state.error ?? "Loading the street…"}</p>;
  const { street, held } = state.data;
  const { deployment } = stamps;
  const ready = held.stamps.length >= street.terms.stampsPerReward;

  function claimAt(shop: string, name: string) {
    void action.run(`${name} is serving the coffee`, async () => {
      // The customer's half: sign a ticket for this shop.
      const { claims } = await stamps.card(demo.street, card);
      const deadline = Math.floor(Date.now() / 1000) + TICKET_SECONDS;
      const ticket = signTicket(
        { street: demo.street, card, shop, claim: claims, deadline },
        customer,
        deployment.streetStamps,
        deployment.passphrase,
      );
      // The shop's half: send it.
      const sent = await stamps.claim(keyOf(shop), ticket);
      await state.reload();
      setLast({ receipt: sent.value, server: shop, hash: sent.hash });
    });
  }

  function giveFrom(shop: string, name: string) {
    void action.run(`${name} is stamping the card`, async () => {
      await stamps.give(demo.street, keyOf(shop), card, 1);
      setLast(null);
      await state.reload();
    });
  }

  function keyOf(shop: string): Keypair {
    const key = shopKeys.get(shop);
    if (!key) throw new Error("This shop isn't part of the demo.");
    return key;
  }

  return (
    <div className="demo">
      <div className="phone" aria-label="Customer's phone">
        <h2>{street.name}</h2>
        <p className="muted">{street.terms.stampsPerReward} stamps from any shop buy: {street.reward.toLowerCase()}</p>
        <StampCard street={street} stamps={held.stamps} />
        <Legend street={street} stamps={held.stamps} />
        <p className="muted">
          {ready ? "The card is full. Claim a coffee at any till." : `${held.stamps.length} of ${street.terms.stampsPerReward} stamps`}
        </p>
        {last && (
          <>
            <Slip street={street} receipt={last.receipt} server={last.server} />
            <TxLink deployment={deployment} hash={last.hash}>See the transaction</TxLink>
          </>
        )}
        <Status action={action} />
      </div>
      <div className="tills">
        {street.shops.map((shop) => (
          <article key={shop.address} className="till" style={{ borderTopColor: inkOf(street, shop.address) }} aria-label={`${shop.name} till`}>
            <h3>{shop.name}</h3>
            <p className="earned"><span>Earned from other shops</span><b className="num">{formatMoney(shop.earned)}</b></p>
            <ShopMoney shop={shop} />
            <div className="row">
              <button type="button" className="primary" disabled={!ready || action.busy !== null} onClick={() => claimAt(shop.address, shop.name)}>
                Claim a coffee
              </button>
              <button type="button" className="quiet" disabled={action.busy !== null} onClick={() => giveFrom(shop.address, shop.name)}>
                Give a stamp
              </button>
            </div>
          </article>
        ))}
        <p className="muted">
          Here the till accepts the customer's claim straight away. On two devices, the shop scans the claim code from the
          customer's phone.
        </p>
      </div>
    </div>
  );
}
