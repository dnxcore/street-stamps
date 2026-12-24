import { type FormEvent, useState } from "react";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { type Action, useAction, useLoaded } from "../hooks.ts";
import { deviceShop, saveDeviceShop } from "../lib/device.ts";
import { StampsError } from "../lib/errors.ts";
import { formatMoney, parseMoney } from "../lib/money.ts";
import type { Receipt, Shop, Stamps, Street } from "../lib/stamps.ts";
import { readCardCode, readClaimCode } from "../lib/ticket.ts";
import { CodeInput } from "./CodeInput.tsx";
import { CopyButton, ShopMoney, Slip, Status, TxLink, inkOf, short } from "./common.tsx";

/** Makes this browser a shop: a new test account with free test XLM and 100 test dollars. */
export function SetUpTill({ stamps, onReady }: { stamps: Stamps; onReady: (key: Keypair) => void }) {
  const action = useAction();
  function setUp() {
    void action.run("Creating a test account with 100 test dollars", async () => {
      const key = Keypair.random();
      await stamps.chain.fund(key.publicKey());
      await stamps.drip(key);
      saveDeviceShop(key);
      onReady(key);
    });
  }
  return (
    <div className="panel">
      <h2>Set up this till</h2>
      <p>This browser gets its own shop account on {stamps.deployment.label}. It is for testing only.</p>
      <button type="button" className="primary" disabled={action.busy !== null} onClick={setUp}>Set up this till</button>
      <Status action={action} />
    </div>
  );
}

export function TillPage({ stamps, id }: { stamps: Stamps; id: number }) {
  const [key, setKey] = useState(deviceShop);
  if (!key) return <SetUpTill stamps={stamps} onReady={setKey} />;
  return <Till stamps={stamps} id={id} me={key} />;
}

function Till({ stamps, id, me }: { stamps: Stamps; id: number; me: Keypair }) {
  const address = me.publicKey();
  const state = useLoaded(
    async () => {
      const [street, votes] = await Promise.all([stamps.street(id), stamps.votes(id, address)]);
      const wallet = await stamps.walletBalance(street.token, address);
      return { street, votes, wallet };
    },
    [stamps, id, address],
  );
  if (!state.data) return <p className="busy">{state.error ?? "Loading the street…"}</p>;

  const { street, votes, wallet } = state.data;
  const shop = street.shops.find((s) => s.address === address);
  const props = { stamps, street, me, reload: state.reload };
  return (
    <section>
      <h1>{shop?.name ?? "Your shop"} on {street.name}</h1>
      <p className="muted">
        Street number {id}. One stamp is worth {formatMoney(street.terms.stampValue)} and lasts {street.terms.validDays} days.{" "}
        {street.terms.stampsPerReward} stamps buy: {street.reward.toLowerCase()}. <a href={`#/street/${id}/card`}>Open the customer's card</a>
      </p>
      {shop && <Earnings shop={shop} wallet={wallet} />}
      {shop?.active ? (
        <div className="columns">
          <GiveStamps {...props} />
          <ServeReward {...props} />
          <Money {...props} shop={shop} wallet={wallet} />
          <Members {...props} />
        </div>
      ) : (
        <div className="columns">
          <Join {...props} vouches={votes.length} />
          {shop && <Money {...props} shop={shop} wallet={wallet} />}
        </div>
      )}
      {state.error && <p className="error">{state.error}</p>}
    </section>
  );
}

interface PanelProps {
  stamps: Stamps;
  street: Street;
  me: Keypair;
  reload: () => Promise<void>;
}

function Earnings({ shop, wallet }: { shop: Shop; wallet: bigint }) {
  return (
    <div className="panel">
      <ShopMoney shop={shop} />
      <dl className="money">
        <div><dt>Earned from other shops</dt><dd className="num">{formatMoney(shop.earned)}</dd></div>
        <div><dt>Paid to other shops</dt><dd className="num">{formatMoney(shop.paid)}</dd></div>
        <div><dt>In your wallet</dt><dd className="num">{formatMoney(wallet)}</dd></div>
      </dl>
      <p className="muted">
        {shop.given} {shop.given === 1 ? "stamp" : "stamps"} given, {shop.liveStamps} still live, {shop.served}{" "}
        {shop.served === 1 ? "reward" : "rewards"} served.
      </p>
    </div>
  );
}

function submit(event: FormEvent, action: Action, label: string, work: () => Promise<string | void>) {
  event.preventDefault();
  void action.run(label, work);
}

function GiveStamps({ stamps, street, me, reload }: PanelProps) {
  const [code, setCode] = useState("");
  const [count, setCount] = useState(1);
  const action = useAction();
  return (
    <form
      className="panel"
      onSubmit={(e) =>
        submit(e, action, "Stamping the card", async () => {
          const card = readCardCode(code);
          if (!card) throw new StampsError("Scan or paste the customer's card code first.");
          const sent = await stamps.give(street.id, me, card, count);
          setCode("");
          await reload();
          return `Done. The card now has ${sent.value} ${sent.value === 1 ? "stamp" : "stamps"}.`;
        })
      }
    >
      <h2>Give stamps</h2>
      <CodeInput label="Card code" read={readCardCode} value={code} onChange={setCode} />
      <label>
        Stamps
        <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(Number(e.target.value))} />
      </label>
      <button type="submit" className="primary" disabled={action.busy !== null}>Give stamps</button>
      <Status action={action} />
    </form>
  );
}

function ServeReward({ stamps, street, me, reload }: PanelProps) {
  const [code, setCode] = useState("");
  const [last, setLast] = useState<{ receipt: Receipt; hash: string } | null>(null);
  const action = useAction();
  const readable = (text: string) => (readClaimCode(text) ? text : null);
  return (
    <form
      className="panel"
      onSubmit={(e) =>
        submit(e, action, "Settling with the other shops", async () => {
          const ticket = readClaimCode(code);
          if (!ticket) throw new StampsError("Scan or paste the customer's claim code first.");
          if (ticket.street !== street.id) throw new StampsError("This claim code is for another street.");
          if (ticket.shop !== me.publicKey()) throw new StampsError("This claim code is for another shop.");
          setLast(null);
          const sent = await stamps.claim(me, ticket);
          setCode("");
          await reload();
          setLast({ receipt: sent.value, hash: sent.hash });
        })
      }
    >
      <h2>Serve a reward</h2>
      <CodeInput label="Claim code" read={readable} value={code} onChange={setCode} />
      <button type="submit" className="primary" disabled={action.busy !== null}>Accept and get paid</button>
      <Status action={action} />
      {last && (
        <>
          <Slip street={street} receipt={last.receipt} server={me.publicKey()} />
          <TxLink deployment={stamps.deployment} hash={last.hash}>See the transaction</TxLink>
        </>
      )}
    </form>
  );
}

function Money({ stamps, street, me, reload, shop, wallet }: PanelProps & { shop: Shop; wallet: bigint }) {
  const [amount, setAmount] = useState("5");
  const action = useAction();

  function move(label: string, done: string, work: (value: bigint) => Promise<unknown>) {
    void action.run(label, async () => {
      const value = parseMoney(amount);
      if (value === null) throw new StampsError("Enter an amount above zero, such as 5 or 2.50.");
      await work(value);
      await reload();
      return `${done} ${formatMoney(value)}.`;
    });
  }

  return (
    <div className="panel">
      <h2>Money</h2>
      <p className="muted">
        You can withdraw {formatMoney(shop.free)}. The rest stands behind stamps your customers still hold.
      </p>
      <label>
        Amount in dollars
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="row">
        {shop.active && (
          <button type="button" className="primary" disabled={action.busy !== null}
            onClick={() => move("Adding to your deposit", "Deposited", (v) => stamps.deposit(street.id, me, v))}>
            Deposit
          </button>
        )}
        <button type="button" className="quiet" disabled={action.busy !== null}
          onClick={() => move("Taking money out", "Withdrew", (v) => stamps.withdraw(street.id, me, v))}>
          Withdraw
        </button>
        {street.token === stamps.deployment.testDollar && wallet < 100_000_000n && (
          <button type="button" className="quiet" disabled={action.busy !== null}
            onClick={() => void action.run("Asking the test faucet", async () => {
              await stamps.drip(me);
              await reload();
              return "You got 100 test dollars.";
            })}>
            Get test dollars
          </button>
        )}
      </div>
      <Status action={action} />
    </div>
  );
}

function Join({ stamps, street, me, reload, vouches }: PanelProps & { vouches: number }) {
  const [name, setName] = useState("");
  const action = useAction();
  const members = street.shops.filter((s) => s.active).length;
  const needed = Math.floor(members / 2) + 1;
  return (
    <form
      className="panel"
      onSubmit={(e) =>
        submit(e, action, "Joining the street", async () => {
          await stamps.join(street.id, me, name.trim());
          await reload();
        })
      }
    >
      <h2>Join this street</h2>
      <p>
        {vouches} of the {needed} vouches you need, from {members} {members === 1 ? "member" : "members"}. Send your shop's address to
        the members so they can vouch for you.
      </p>
      <p className="hash">{me.publicKey()}</p>
      <CopyButton text={me.publicKey()}>Copy your address</CopyButton>
      <label>
        Your shop's name
        <input value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
      </label>
      <button type="submit" className="primary" disabled={vouches < needed || action.busy !== null}>Join</button>
      <Status action={action} />
    </form>
  );
}

function Members({ stamps, street, me, reload }: PanelProps) {
  const [candidate, setCandidate] = useState("");
  const action = useAction();
  const mine = me.publicKey();

  function voteOut(shop: Shop) {
    if (!confirm(`Vote to remove ${shop.name}? It is out once more than half of the other members agree.`)) return;
    void action.run("Voting", async () => {
      const { value: out } = await stamps.voteOut(street.id, me, shop.address);
      await reload();
      return out ? `${shop.name} is no longer a member.` : "Your vote is counted.";
    });
  }

  function leave() {
    if (!confirm("Leave this street? Stamps you gave stay good, and you can still withdraw what is free.")) return;
    void action.run("Leaving", async () => {
      await stamps.leave(street.id, me);
      await reload();
    });
  }

  return (
    <div className="panel">
      <h2>Shops on this street</h2>
      <ul className="members">
        {street.shops.map((shop) => (
          <li key={shop.address}>
            <span className="dot" style={{ background: inkOf(street, shop.address) }} aria-hidden="true" />
            <span>
              {shop.name} {shop.address === mine && "(you)"} {!shop.active && "(left)"}
              <small className="muted"> {short(shop.address)}, deposit {formatMoney(shop.deposit)}, earned {formatMoney(shop.earned)}</small>
            </span>
            {shop.active && shop.address !== mine && (
              <button type="button" className="quiet" disabled={action.busy !== null} onClick={() => voteOut(shop)}>Vote out</button>
            )}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) =>
          submit(e, action, "Vouching", async () => {
            const shop = candidate.trim();
            if (!StrKey.isValidEd25519PublicKey(shop)) throw new StampsError("Paste the shop's address. It starts with G.");
            await stamps.vouch(street.id, me, shop);
            setCandidate("");
            return "Your vouch is counted. The shop can join once more than half of the members have vouched.";
          })
        }
      >
        <label>
          Vouch for a new shop
          <input value={candidate} placeholder="G…" spellCheck={false} onChange={(e) => setCandidate(e.target.value)} />
        </label>
        <div className="row">
          <button type="submit" className="quiet" disabled={action.busy !== null}>Vouch</button>
          <button type="button" className="quiet" disabled={action.busy !== null} onClick={leave}>Leave street</button>
        </div>
      </form>
      <Status action={action} />
    </div>
  );
}
