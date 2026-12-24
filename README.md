<!-- readme-schema: R1-web-app v1 + event-overlay -->
# Street Stamps

One stamp card for a whole street of small shops. The shops that gave the stamps pay the one that serves the free coffee.

## Demo

https://github.com/user-attachments/assets/82c3cd35-cccf-404c-a271-89a888204ffa

Narrated by a synthetic voice; the waiting between testnet steps is cut out.

**Live:** https://dnxcore.github.io/street-stamps/ (Stellar testnet, no wallet needed to try it)

## What it does

**The problem.** Three cafes on one street each have a paper stamp card that few customers fill. Sharing one card would help all three, but then somebody serves a free coffee for stamps that somebody else gave out. Who pays, and when? Without a good answer, the shops don't share.

**What this does.** Each shop puts a deposit in a contract. A shop can only give a stamp if its deposit covers it, so every stamp is already paid for. Five stamps from any mix of shops buy one coffee at any of them. In one transaction the stamps disappear and each shop that gave them pays its share to the shop that serves.

**Example.** A card has three stamps from Alder and two from Cedar. The customer claims at Birch. Alder pays $0.60, Cedar pays $0.40 and Birch receives $1.00.

### Who it is for

Independent shops that sit close together and share customers: cafes, bakeries, bookshops. The customer needs no wallet, no account and no crypto. The card is a key in the phone's browser, shown as a QR code.

### What is new here

Shared loyalty schemes normally need a company in the middle that holds the money and settles up later. Here nobody runs it. The shops admit each other by vouching, the deposits are visible to all of them, and settling happens at the moment the coffee is served.

### Evidence, and where it is thin

- Guides for small shops name the same sticking point. Meed tells neighbouring cafes to agree ["who pays for each redemption, and when you settle up"](https://www.meedloyalty.com/post/the-caf%C3%A9-next-door-isn-t-your-competition-running-a-shared-loyalty-reward-with-neighbouring-indepen). Loyally.ai says redeeming anywhere ["requires some form of settlement between partners"](https://loyally.ai/blog/posts/co-op-marketing-loyalty-programs-local-businesses-share-costs-customers). Both companies sell loyalty software.
- Independent cafes have shared a card before: six in Washington, D.C. ran [one punch card together](https://grist.org/living/coffeeshop-disloyalty-program-rewards-you-for-trying-different-cafes/), reported in 2014.
- The closest product we found, [Rewardly Protocol](https://www.rewardly.live/), nets points between the shops of one property each period, and needs an operator.
- **What we don't have:** interviews, a survey or a pilot. No shop has used this. Three shops who trust each other could also settle with a spreadsheet, so the case is strongest where they don't, or where nobody wants to keep the books.

## Quickstart

You need [Node](https://nodejs.org) 22.12 or later. No wallet, account or Docker: the page runs against the contracts on Stellar testnet and makes its own test accounts.

```bash
npm ci
npm start
```

Open http://localhost:5173, choose **Try the demo street**, then **Set up the demo street** (about a minute), then **Claim a coffee** at Birch & Bean.

## Built at Stellar Hacks: Full Orbit

An entry for the open pool, built between 23 and 29 December 2026 by a solo developer working with AI coding agents. Everything in this repository was made during the event. It uses Stellar's token contracts for the money and Soroban's built-in Ed25519 check for the customer's card.

## How it works

1. A shop opens a street and fixes the terms: what a stamp is worth, how many buy the reward, and how many days a stamp lasts.
2. Another shop joins once more than half of the members have vouched for it. More than half of the others can vote a shop out.
3. Each shop deposits money. The part behind live stamps is locked. The rest can be withdrawn at any time.
4. The customer shows a card code. The till scans it and gives stamps.
5. To claim, the customer picks the shop. The phone signs a ticket that names that shop, this claim and a five-minute deadline, and shows it as a QR code.
6. The till scans the ticket and sends the claim. The contract checks both sides, uses the oldest stamps, takes each issuer's share from its deposit and pays the shop.
7. Stamps that nobody uses expire, and the money behind them is free again without anyone doing anything.

The contract is in [`contracts/street-stamps`](contracts/street-stamps/src/lib.rs). Two rules hold after every action, and a test with 400 random steps checks them each time: the contract holds exactly what the shops deposited, and no shop's deposit falls below the value of its live stamps.

| Action | Who has to approve |
|---|---|
| Give stamps, deposit, withdraw, leave | That shop |
| Claim a reward | The customer's card key and the serving shop |
| Join | The new shop, after vouches from more than half of the members |
| Vote out | More than half of the other members |

The contract has no owner, no admin and no upgrade function.

## Tech stack

- **Contracts:** Rust, soroban-sdk 30.0.0, Protocol 30
- **Web app:** TypeScript, React, Vite, `@stellar/stellar-sdk` 17.4.0
- **Tests:** Rust unit tests, Vitest against real contracts on a private network, Playwright in CI

## Run locally

| What | Command | Needs |
|---|---|---|
| Contract tests | `cargo test` | Rust 1.97 |
| Unit tests | `npm test` | Node |
| Tests against real contracts | `npm run demo -- --no-app`, then `npm run test:chain` | Docker |
| Browser tests | the same, then `npm run test:browser` | Docker, `npx playwright install chromium` |
| Rebuild the contracts | `stellar contract build --out-dir artifacts` | Rust, Stellar CLI 30.0.1 |

## Contract addresses

On Stellar testnet, deployed on 24 December 2026.

| Contract | Address |
|---|---|
| Street Stamps | [`CCXEEKNWZ4JZ3AHBOVRWV4V7DF2GDE6NZCFHAVNOLZSZP7KHDF3HDPML`](https://stellar.expert/explorer/testnet/contract/CCXEEKNWZ4JZ3AHBOVRWV4V7DF2GDE6NZCFHAVNOLZSZP7KHDF3HDPML) |
| Test dollar (mock) | [`CAW5PA7NKQON7CONKFJEQG2M35KGOHZMVX4G5VHFCQ6S44E5ISBJOAF7`](https://stellar.expert/explorer/testnet/contract/CAW5PA7NKQON7CONKFJEQG2M35KGOHZMVX4G5VHFCQ6S44E5ISBJOAF7) |

One claim to look up: [`4156d086f6`](https://stellar.expert/explorer/testnet/tx/4156d086f6287dc68e7827cc6535aa5bc1c42d61083e9782f92fa6de1d74aa40). In that single transaction Alder pays $0.60, Cedar pays $0.40 and Birch receives $1.00 (street 1, recorded in [`docs/evidence/testnet.json`](docs/evidence/testnet.json)).

The deployed code is what is in [`artifacts/`](artifacts): its SHA-256 is `2d4e90b78c5377c001f5f95423e7447aa7020f74760a19657b10256809d84121`.

## Run it all on your own machine

1. Install Node 22.12 or later and start [Docker](https://docs.docker.com/get-docker/).
2. `npm ci`
3. `npm run demo`

This starts a private Stellar network on port 8000, puts the built contracts from `artifacts/` on it and opens the app on port 5173. The first run downloads the official `stellar/quickstart` image. No accounts, keys or settings are needed.

To check the numbers without clicking, run `npm run prove:local`. It plays the whole story with fresh accounts, checks each amount and tries to use a ticket twice.

To put it on testnet yourself, run `npm run deploy:testnet` and then `npm run prove:testnet`.

| Optional setting | Purpose |
|---|---|
| `DEPLOYER_SECRET` | Deploy with your own test account instead of a throwaway one |
| `VITE_NETWORK` | `local` or `testnet`, for the web app |

**What is mocked:** the money is our own test dollar, which anyone can mint. The three demo shops are made up. In the demo page, the till accepts the customer's ticket directly instead of scanning it. The contracts, signatures, deposits and payments are real transactions on a test network.

## Roadmap

### Known limits

- The contract is unaudited. Don't use it with real money.
- Shops trust the majority of their street, because a majority decides who joins.
- A member could take a friend's stamps without serving a coffee. It can only take stamps that customer really holds, and the others can vote it out.
- All shops on a street share one stamp value and one reward size.
- Shop and card keys live in the browser. That is fine for testing, but a real till needs a proper wallet.
- Cards are pseudonymous, and their stamps and claims are public on the ledger.

### Next

A pilot with one real street, USDC instead of the test dollar, and wallet support for shops.

## License

[MIT](LICENSE)
