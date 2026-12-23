import { type FormEvent, useState } from "react";
import type { Keypair } from "@stellar/stellar-sdk";
import { useAction } from "../hooks.ts";
import { deviceShop } from "../lib/device.ts";
import { StampsError } from "../lib/errors.ts";
import { parseMoney } from "../lib/money.ts";
import type { Stamps } from "../lib/stamps.ts";
import { Status } from "./common.tsx";
import { SetUpTill } from "./TillPage.tsx";

export function Home() {
  const [number, setNumber] = useState("");
  const go = (page: "till" | "card") => {
    if (/^\d+$/.test(number)) location.hash = `#/street/${number}/${page}`;
  };
  return (
    <section>
      <h1>One stamp card for the whole street</h1>
      <p className="lead">
        Small shops share a stamp card. When a customer claims a free coffee, the shops that gave the stamps pay the one that
        serves it, in the same moment.
      </p>
      <p><a className="button primary" href="#/demo">Try the demo street</a></p>
      <ol className="how">
        <li><b>Every stamp is already paid for.</b> A shop can only give a stamp if its deposit covers it.</li>
        <li><b>Any shop can serve.</b> Stamps from different shops count together.</li>
        <li><b>Nobody runs it.</b> The shops vouch for each other, and the contract does the settling.</li>
      </ol>
      <div className="columns">
        <form className="panel" onSubmit={(e) => { e.preventDefault(); go("till"); }}>
          <h2>Go to a street</h2>
          <label>
            Street number
            <input inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value.trim())} />
          </label>
          <div className="row">
            <button type="submit" className="primary">I run a shop</button>
            <button type="button" className="quiet" onClick={() => go("card")}>I'm a customer</button>
          </div>
        </form>
        <div className="panel">
          <h2>Open a street</h2>
          <p>Start one for your own shops. You are its first member.</p>
          <a className="button quiet" href="#/open">Open a street</a>
        </div>
      </div>
    </section>
  );
}

export function OpenStreet({ stamps }: { stamps: Stamps }) {
  const [key, setKey] = useState(deviceShop);
  if (!key) return <SetUpTill stamps={stamps} onReady={setKey} />;
  return <OpenForm stamps={stamps} me={key} />;
}

function OpenForm({ stamps, me }: { stamps: Stamps; me: Keypair }) {
  const [form, setForm] = useState({ shop: "", street: "", reward: "Any coffee", value: "0.20", need: "5", days: "30" });
  const action = useAction();
  const field = (name: keyof typeof form) => ({
    value: form[name],
    required: true,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  function open(event: FormEvent) {
    event.preventDefault();
    void action.run("Opening the street", async () => {
      const stampValue = parseMoney(form.value);
      if (stampValue === null) throw new StampsError("Enter what one stamp is worth, such as 0.20.");
      const terms = { stampValue, stampsPerReward: Number(form.need), validDays: Number(form.days) };
      const token = stamps.deployment.testDollar;
      const sent = await stamps.openStreet(me, form.shop.trim(), form.street.trim(), form.reward.trim(), token, terms);
      location.hash = `#/street/${sent.value}/till`;
    });
  }

  return (
    <form className="panel narrow" onSubmit={open}>
      <h1>Open a street</h1>
      <p>These terms are the same for every shop and can't be changed later.</p>
      <label>Your shop's name<input maxLength={40} {...field("shop")} /></label>
      <label>The street's name<input maxLength={40} {...field("street")} /></label>
      <label>What a full card buys<input maxLength={40} {...field("reward")} /></label>
      <label>One stamp is worth (dollars)<input inputMode="decimal" {...field("value")} /></label>
      <label>Stamps for a full card<input type="number" min={2} max={10} {...field("need")} /></label>
      <label>Days a stamp lasts<input type="number" min={1} max={90} {...field("days")} /></label>
      <button type="submit" className="primary" disabled={action.busy !== null}>Open the street</button>
      <Status action={action} />
    </form>
  );
}
