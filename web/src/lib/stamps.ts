import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import { Chain, type Sent } from "./chain.ts";
import type { Deployment } from "./network.ts";
import { type SignedTicket, addressArg, bytesArg, toHex } from "./ticket.ts";

export interface Terms {
  stampValue: bigint;
  stampsPerReward: number;
  validDays: number;
}

export interface Shop {
  address: string;
  name: string;
  active: boolean;
  deposit: bigint;
  backing: bigint;
  free: bigint;
  liveStamps: number;
  given: number;
  served: number;
  paid: bigint;
  earned: bigint;
}

export interface Street {
  id: number;
  name: string;
  reward: string;
  token: string;
  terms: Terms;
  /** Every shop that ever joined, in joining order. */
  shops: Shop[];
}

export interface Stamp {
  shop: string;
  /** The end of the stamp's last good day. */
  goodUntil: Date;
}

export interface Card {
  stamps: Stamp[];
  claims: number;
}

export interface Receipt {
  total: bigint;
  shares: { shop: string; stamps: number; amount: bigint }[];
}

interface RawStreet {
  name: string;
  reward: string;
  token: string;
  terms: { stamp_value: bigint; stamps_per_reward: number; valid_days: number };
}

interface RawShop extends Omit<Shop, "address" | "liveStamps"> {
  shop: string;
  live_stamps: number;
}

const DAY_MS = 86_400_000;
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const u64 = (n: number) => nativeToScVal(n, { type: "u64" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const text = (s: string) => nativeToScVal(s, { type: "string" });

/** The Street Stamps contract, in the app's own words. One method per contract function. */
export class Stamps {
  readonly chain: Chain;

  constructor(readonly deployment: Deployment) {
    this.chain = new Chain(deployment);
  }

  async street(id: number): Promise<Street> {
    const [raw, shops] = await Promise.all([
      this.read<RawStreet>("street", [u32(id)]),
      this.read<RawShop[]>("shops", [u32(id)]),
    ]);
    return {
      id,
      name: raw.name,
      reward: raw.reward,
      token: raw.token,
      terms: {
        stampValue: raw.terms.stamp_value,
        stampsPerReward: raw.terms.stamps_per_reward,
        validDays: raw.terms.valid_days,
      },
      shops: shops.map(({ shop, live_stamps, ...rest }) => ({ ...rest, address: shop, liveStamps: live_stamps })),
    };
  }

  async card(street: number, card: string): Promise<Card> {
    const raw = await this.read<{ stamps: { shop: string; last_day: number }[]; claims: number }>("card", [
      u32(street),
      bytesArg(card),
    ]);
    const stamps = raw.stamps.map((s) => ({
      shop: s.shop,
      goodUntil: new Date((s.last_day + 1) * DAY_MS - 1),
    }));
    return { stamps, claims: raw.claims };
  }

  votes(street: number, shop: string): Promise<string[]> {
    return this.read("votes", [u32(street), addressArg(shop)]);
  }

  /** The contract's own version of the bytes a customer signs, to compare with ours. */
  async claimMessage(street: number, card: string, shop: string, deadline: number): Promise<string> {
    const args = [u32(street), bytesArg(card), addressArg(shop), u64(deadline)];
    return toHex(await this.read<Uint8Array>("claim_message", args));
  }

  /** What an address holds in its own wallet, outside the contract. */
  walletBalance(token: string, address: string): Promise<bigint> {
    return this.chain.read(token, "balance", [addressArg(address)]);
  }

  openStreet(founder: Keypair, shopName: string, name: string, reward: string, token: string, terms: Terms) {
    // Map keys must be in alphabetical order.
    const rawTerms = nativeToScVal(
      { stamp_value: terms.stampValue, stamps_per_reward: terms.stampsPerReward, valid_days: terms.validDays },
      {
        type: {
          stamp_value: ["symbol", "i128"],
          stamps_per_reward: ["symbol", "u32"],
          valid_days: ["symbol", "u32"],
        },
      },
    );
    const args = [text(shopName), text(name), text(reward), addressArg(token), rawTerms];
    return this.write<number>(founder, "open_street", [addressArg(founder.publicKey()), ...args]);
  }

  vouch(street: number, member: Keypair, shop: string) {
    return this.write<number>(member, "vouch", [u32(street), addressArg(member.publicKey()), addressArg(shop)]);
  }

  join(street: number, shop: Keypair, name: string) {
    return this.write<void>(shop, "join", [u32(street), addressArg(shop.publicKey()), text(name)]);
  }

  voteOut(street: number, member: Keypair, shop: string) {
    return this.write<boolean>(member, "vote_out", [u32(street), addressArg(member.publicKey()), addressArg(shop)]);
  }

  leave(street: number, shop: Keypair) {
    return this.write<void>(shop, "leave", [u32(street), addressArg(shop.publicKey())]);
  }

  deposit(street: number, shop: Keypair, amount: bigint) {
    return this.write<void>(shop, "deposit", [u32(street), addressArg(shop.publicKey()), i128(amount)]);
  }

  withdraw(street: number, shop: Keypair, amount: bigint) {
    return this.write<void>(shop, "withdraw", [u32(street), addressArg(shop.publicKey()), i128(amount)]);
  }

  give(street: number, shop: Keypair, card: string, count: number) {
    const args = [u32(street), addressArg(shop.publicKey()), bytesArg(card), u32(count)];
    return this.write<number>(shop, "give", args);
  }

  claim(shop: Keypair, ticket: SignedTicket): Promise<Sent<Receipt>> {
    const args = [
      u32(ticket.street),
      addressArg(shop.publicKey()),
      bytesArg(ticket.card),
      u64(ticket.deadline),
      bytesArg(ticket.signature),
    ];
    return this.write<Receipt>(shop, "claim", args);
  }

  /** The mock token's faucet: 100 test dollars. */
  drip(to: Keypair) {
    return this.chain.write<void>(to, this.deployment.testDollar, "drip", [addressArg(to.publicKey())]);
  }

  private read<T>(method: string, args: Parameters<Chain["read"]>[2]): Promise<T> {
    return this.chain.read<T>(this.deployment.streetStamps, method, args);
  }

  private write<T>(signer: Keypair, method: string, args: Parameters<Chain["write"]>[3]): Promise<Sent<T>> {
    return this.chain.write<T>(signer, this.deployment.streetStamps, method, args);
  }
}
