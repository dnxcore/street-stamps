extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::TokenClient,
    vec, Address, BytesN, Env, IntoVal, String, Vec,
};
use test_dollar::{TestDollar, TestDollarClient};

use crate::*;

const CENTS_20: i128 = 2_000_000;
const DOLLAR: i128 = 10_000_000;
const DAY: u64 = 86_400;
const START: u64 = 20_000 * DAY + 3_600;

struct World {
    env: Env,
    stamps: StreetStampsClient<'static>,
    token: TokenClient<'static>,
    street: u32,
    a: Address,
    b: Address,
    c: Address,
}

struct Customer {
    key: SigningKey,
    card: BytesN<32>,
}

fn text(env: &Env, s: &str) -> String {
    String::from_str(env, s)
}

fn terms() -> Terms {
    Terms {
        stamp_value: CENTS_20,
        stamps_per_reward: 5,
        valid_days: 30,
    }
}

fn customer(env: &Env, seed: u8) -> Customer {
    let key = SigningKey::from_bytes(&[seed; 32]);
    let card = BytesN::from_array(env, &key.verifying_key().to_bytes());
    Customer { key, card }
}

/// Three shops on one street, each with $10 deposited and $90 in its wallet.
fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let token_id = env.register(TestDollar, ());
    let stamps = StreetStampsClient::new(&env, &env.register(StreetStamps, ()));
    let token = TokenClient::new(&env, &token_id);
    let faucet = TestDollarClient::new(&env, &token_id);
    let [a, b, c] = [0; 3].map(|_| Address::generate(&env));
    for shop in [&a, &b, &c] {
        faucet.drip(shop);
    }

    let street = stamps.open_street(
        &a,
        &text(&env, "Shop A"),
        &text(&env, "Mill Lane"),
        &text(&env, "Any coffee"),
        &token_id,
        &terms(),
    );
    stamps.vouch(&street, &a, &b);
    stamps.join(&street, &b, &text(&env, "Shop B"));
    stamps.vouch(&street, &a, &c);
    stamps.vouch(&street, &b, &c);
    stamps.join(&street, &c, &text(&env, "Shop C"));
    for shop in [&a, &b, &c] {
        stamps.deposit(&street, shop, &(10 * DOLLAR));
    }
    World {
        env,
        stamps,
        token,
        street,
        a,
        b,
        c,
    }
}

impl World {
    fn view(&self, shop: &Address) -> ShopView {
        let shops = self.stamps.shops(&self.street);
        shops.iter().find(|s| s.shop == *shop).unwrap()
    }

    fn sign(&self, who: &Customer, shop: &Address, deadline: u64) -> BytesN<64> {
        let message = self
            .stamps
            .claim_message(&self.street, &who.card, shop, &deadline);
        let bytes: std::vec::Vec<u8> = message.iter().collect();
        BytesN::from_array(&self.env, &who.key.sign(&bytes).to_bytes())
    }

    fn claim(&self, who: &Customer, shop: &Address) -> Receipt {
        let deadline = self.env.ledger().timestamp() + 300;
        let signature = self.sign(who, shop, deadline);
        self.stamps
            .claim(&self.street, shop, &who.card, &deadline, &signature)
    }

    /// The two promises the contract makes about money.
    fn check_books(&self) {
        let mut held = 0;
        for shop in self.stamps.shops(&self.street).iter() {
            assert!(shop.free >= 0, "a stamp isn't backed");
            assert_eq!(shop.backing, shop.live_stamps as i128 * CENTS_20);
            held += shop.deposit;
        }
        assert_eq!(self.token.balance(&self.stamps.address), held);
    }
}

// Must-have 1: a stamp needs a deposit behind it.

#[test]
fn a_shop_can_only_give_stamps_its_deposit_covers() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps
        .withdraw(&w.street, &w.a, &(9 * DOLLAR + DOLLAR / 5));
    assert_eq!(w.view(&w.a).free, 4 * CENTS_20);
    assert_eq!(
        w.stamps.try_give(&w.street, &w.a, &jo.card, &5),
        Err(Ok(Error::DepositTooLow.into()))
    );
    assert_eq!(w.stamps.give(&w.street, &w.a, &jo.card, &4), 4);
    assert_eq!(w.view(&w.a).free, 0);
    assert_eq!(
        w.stamps.try_give(&w.street, &w.a, &jo.card, &1),
        Err(Ok(Error::DepositTooLow.into()))
    );
    w.check_books();
}

#[test]
fn money_behind_live_stamps_cannot_be_withdrawn() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    assert_eq!(
        w.stamps.try_withdraw(&w.street, &w.a, &(9 * DOLLAR + 1)),
        Err(Ok(Error::DepositTooLow.into()))
    );
    w.stamps.withdraw(&w.street, &w.a, &(9 * DOLLAR));
    assert_eq!(w.token.balance(&w.a), 99 * DOLLAR);
    w.check_books();
}

#[test]
fn amounts_and_counts_are_checked() {
    let w = world();
    let jo = customer(&w.env, 1);
    for bad in [0, -1] {
        assert_eq!(
            w.stamps.try_deposit(&w.street, &w.a, &bad),
            Err(Ok(Error::BadAmount.into()))
        );
        assert_eq!(
            w.stamps.try_withdraw(&w.street, &w.a, &bad),
            Err(Ok(Error::BadAmount.into()))
        );
    }
    for bad in [0, MAX_STAMPS_PER_GIVE + 1] {
        assert_eq!(
            w.stamps.try_give(&w.street, &w.a, &jo.card, &bad),
            Err(Ok(Error::BadCount.into()))
        );
    }
}

#[test]
fn a_card_holds_at_most_thirty_stamps() {
    let w = world();
    let jo = customer(&w.env, 1);
    for shop in [&w.a, &w.b, &w.c] {
        w.stamps.give(&w.street, shop, &jo.card, &10);
    }
    assert_eq!(
        w.stamps.try_give(&w.street, &w.a, &jo.card, &1),
        Err(Ok(Error::CardFull.into()))
    );
}

// Must-have 2: the claim.

#[test]
fn three_from_a_and_two_from_c_pay_b_one_dollar() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &3);
    w.stamps.give(&w.street, &w.c, &jo.card, &2);
    let before = w.token.balance(&w.b);

    let receipt = w.claim(&jo, &w.b);

    assert_eq!(receipt.total, DOLLAR);
    assert_eq!(
        receipt.shares,
        vec![
            &w.env,
            Share {
                shop: w.a.clone(),
                stamps: 3,
                amount: 3 * CENTS_20
            },
            Share {
                shop: w.c.clone(),
                stamps: 2,
                amount: 2 * CENTS_20
            },
        ]
    );
    assert_eq!(w.token.balance(&w.b) - before, DOLLAR);
    let (a, b, c) = (w.view(&w.a), w.view(&w.b), w.view(&w.c));
    assert_eq!(
        (a.deposit, a.paid, a.live_stamps),
        (94_000_000, 6_000_000, 0)
    );
    assert_eq!(
        (c.deposit, c.paid, c.live_stamps),
        (96_000_000, 4_000_000, 0)
    );
    assert_eq!((b.deposit, b.earned, b.served), (10 * DOLLAR, DOLLAR, 1));
    let card = w.stamps.card(&w.street, &jo.card);
    assert_eq!((card.stamps.len(), card.claims), (0, 1));
    w.check_books();
}

#[test]
fn a_shop_serving_its_own_stamps_gets_its_own_money_back() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.b, &jo.card, &4);
    w.stamps.give(&w.street, &w.a, &jo.card, &1);
    w.claim(&jo, &w.b);
    let b = w.view(&w.b);
    assert_eq!(b.deposit, 10 * DOLLAR - 4 * CENTS_20);
    assert_eq!((b.earned, b.paid, b.served), (CENTS_20, 0, 1));
    assert_eq!(w.token.balance(&w.b), 91 * DOLLAR);
    w.check_books();
}

#[test]
fn the_oldest_stamps_go_first_and_the_rest_stay() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &4);
    w.env.ledger().set_timestamp(START + 3 * DAY);
    w.stamps.give(&w.street, &w.c, &jo.card, &4);
    let receipt = w.claim(&jo, &w.b);
    let split: Vec<u32> = Vec::from_iter(&w.env, receipt.shares.iter().map(|s| s.stamps));
    assert_eq!(split, vec![&w.env, 4, 1]);
    let left = w.stamps.card(&w.street, &jo.card).stamps;
    assert_eq!(left.len(), 3);
    assert!(left.iter().all(|s| s.shop == w.c));
    w.check_books();
}

#[test]
fn four_stamps_are_not_enough() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &4);
    let deadline = START + 300;
    let signature = w.sign(&jo, &w.b, deadline);
    assert_eq!(
        w.stamps
            .try_claim(&w.street, &w.b, &jo.card, &deadline, &signature),
        Err(Ok(Error::NotEnoughStamps.into()))
    );
}

// Who approves a claim.

#[test]
fn a_ticket_works_only_once() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &10);
    let deadline = START + 300;
    let signature = w.sign(&jo, &w.b, deadline);
    w.stamps
        .claim(&w.street, &w.b, &jo.card, &deadline, &signature);
    let again = w
        .stamps
        .try_claim(&w.street, &w.b, &jo.card, &deadline, &signature);
    assert!(again.is_err());
    assert_eq!(w.stamps.card(&w.street, &jo.card).stamps.len(), 5);
}

#[test]
fn a_ticket_for_one_shop_is_useless_to_another() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    let deadline = START + 300;
    let for_b = w.sign(&jo, &w.b, deadline);
    assert!(w
        .stamps
        .try_claim(&w.street, &w.c, &jo.card, &deadline, &for_b)
        .is_err());
    // Nor can a shop stretch the deadline the customer signed.
    assert!(w
        .stamps
        .try_claim(&w.street, &w.b, &jo.card, &(deadline + 1), &for_b)
        .is_err());
}

#[test]
fn someone_elses_signature_cannot_spend_a_card() {
    let w = world();
    let (jo, thief) = (customer(&w.env, 1), customer(&w.env, 2));
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    let deadline = START + 300;
    let message = w.stamps.claim_message(&w.street, &jo.card, &w.b, &deadline);
    let bytes: std::vec::Vec<u8> = message.iter().collect();
    let forged = BytesN::from_array(&w.env, &thief.key.sign(&bytes).to_bytes());
    assert!(w
        .stamps
        .try_claim(&w.street, &w.b, &jo.card, &deadline, &forged)
        .is_err());
}

#[test]
fn a_ticket_is_good_at_its_deadline_and_not_after() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &10);
    let deadline = START + 300;
    let signature = w.sign(&jo, &w.b, deadline);
    w.env.ledger().set_timestamp(deadline + 1);
    assert_eq!(
        w.stamps
            .try_claim(&w.street, &w.b, &jo.card, &deadline, &signature),
        Err(Ok(Error::TicketExpired.into()))
    );
    w.env.ledger().set_timestamp(deadline);
    w.stamps
        .claim(&w.street, &w.b, &jo.card, &deadline, &signature);
}

#[test]
fn the_serving_shop_must_approve_the_claim() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    let deadline = START + 300;
    let signature = w.sign(&jo, &w.b, deadline);
    // Shop A approves a claim that names shop B.
    w.env.mock_auths(&[MockAuth {
        address: &w.a,
        invoke: &MockAuthInvoke {
            contract: &w.stamps.address,
            fn_name: "claim",
            args: (
                w.street,
                w.b.clone(),
                jo.card.clone(),
                deadline,
                signature.clone(),
            )
                .into_val(&w.env),
            sub_invokes: &[],
        },
    }]);
    assert!(w
        .stamps
        .try_claim(&w.street, &w.b, &jo.card, &deadline, &signature)
        .is_err());
}

#[test]
fn every_shop_action_needs_that_shops_approval() {
    let w = world();
    let jo = customer(&w.env, 1);
    let name = text(&w.env, "X");
    w.env.set_auths(&[]);
    let (s, a, b) = (w.street, &w.a, &w.b);
    assert!(w.stamps.try_deposit(&s, a, &1).is_err());
    assert!(w.stamps.try_withdraw(&s, a, &1).is_err());
    assert!(w.stamps.try_give(&s, a, &jo.card, &1).is_err());
    assert!(w.stamps.try_leave(&s, a).is_err());
    assert!(w.stamps.try_vote_out(&s, a, b).is_err());
    assert!(w
        .stamps
        .try_vouch(&s, a, &Address::generate(&w.env))
        .is_err());
    assert!(w.stamps.try_join(&s, a, &name).is_err());
    let token = &w.token.address;
    assert!(w
        .stamps
        .try_open_street(a, &name, &name, &name, token, &terms())
        .is_err());
}

// Unused stamps.

#[test]
fn a_stamp_lasts_through_its_last_day_then_frees_its_money() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    let last_second = (20_000 + 30 + 1) * DAY - 1;

    w.env.ledger().set_timestamp(last_second);
    assert_eq!(w.stamps.card(&w.street, &jo.card).stamps.len(), 5);
    assert_eq!(w.view(&w.a).backing, DOLLAR);

    w.env.ledger().set_timestamp(last_second + 1);
    assert_eq!(w.stamps.card(&w.street, &jo.card).stamps.len(), 0);
    assert_eq!(w.view(&w.a).backing, 0);
    w.stamps.withdraw(&w.street, &w.a, &(10 * DOLLAR));
    assert_eq!(w.token.balance(&w.a), 100 * DOLLAR);
    w.check_books();
}

#[test]
fn a_claim_on_the_last_day_still_works() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    w.env.ledger().set_timestamp((20_000 + 31) * DAY - 1);
    assert_eq!(w.claim(&jo, &w.b).total, DOLLAR);
    w.check_books();
}

// Who is on the street.

#[test]
fn joining_needs_more_than_half_of_the_members() {
    let w = world();
    let d = Address::generate(&w.env);
    let name = text(&w.env, "Shop D");
    w.stamps.vouch(&w.street, &w.a, &d);
    assert_eq!(
        w.stamps.try_vouch(&w.street, &w.a, &d),
        Err(Ok(Error::AlreadyVoted.into()))
    );
    assert_eq!(
        w.stamps.try_join(&w.street, &d, &name),
        Err(Ok(Error::NotEnoughVouches.into()))
    );
    w.stamps.vouch(&w.street, &w.b, &d);
    w.stamps.join(&w.street, &d, &name);
    assert!(w.view(&d).active);
    assert_eq!(
        w.stamps.try_join(&w.street, &d, &name),
        Err(Ok(Error::AlreadyAMember.into()))
    );
}

#[test]
fn outsiders_cannot_vouch_give_or_serve() {
    let w = world();
    let (x, y) = (Address::generate(&w.env), Address::generate(&w.env));
    let jo = customer(&w.env, 1);
    let not_a_member = Err(Ok(Error::NotAMember.into()));
    assert_eq!(w.stamps.try_vouch(&w.street, &x, &y), not_a_member);
    assert_eq!(
        w.stamps.try_give(&w.street, &x, &jo.card, &1),
        Err(Ok(Error::NotAMember.into()))
    );
    w.stamps.give(&w.street, &w.a, &jo.card, &5);
    let deadline = START + 300;
    let signature = w.sign(&jo, &x, deadline);
    assert_eq!(
        w.stamps
            .try_claim(&w.street, &x, &jo.card, &deadline, &signature),
        Err(Ok(Error::NotAMember.into()))
    );
}

#[test]
fn a_vouch_from_a_shop_that_left_no_longer_counts() {
    let w = world();
    let d = Address::generate(&w.env);
    w.stamps.vouch(&w.street, &w.a, &d);
    w.stamps.vouch(&w.street, &w.b, &d);
    w.stamps.leave(&w.street, &w.b);
    // One vouch of two members is not more than half.
    assert_eq!(
        w.stamps.try_join(&w.street, &d, &text(&w.env, "Shop D")),
        Err(Ok(Error::NotEnoughVouches.into()))
    );
}

#[test]
fn a_shop_voted_out_cannot_serve_but_its_stamps_stay_good() {
    let w = world();
    let jo = customer(&w.env, 1);
    w.stamps.give(&w.street, &w.c, &jo.card, &5);
    assert!(!w.stamps.vote_out(&w.street, &w.a, &w.c));
    assert!(w.stamps.vote_out(&w.street, &w.b, &w.c));
    assert!(!w.view(&w.c).active);
    assert_eq!(
        w.stamps.try_give(&w.street, &w.c, &jo.card, &1),
        Err(Ok(Error::NotAMember.into()))
    );
    // It can take its free money, not the money behind its stamps.
    assert_eq!(
        w.stamps.try_withdraw(&w.street, &w.c, &(10 * DOLLAR)),
        Err(Ok(Error::DepositTooLow.into()))
    );
    w.stamps.withdraw(&w.street, &w.c, &(9 * DOLLAR));
    assert_eq!(w.claim(&jo, &w.a).total, DOLLAR);
    assert_eq!(w.view(&w.c).deposit, 0);
    w.check_books();
}

#[test]
fn a_shop_cannot_vote_itself_out_or_be_voted_out_twice() {
    let w = world();
    assert!(w.stamps.try_vote_out(&w.street, &w.a, &w.a).is_err());
    w.stamps.leave(&w.street, &w.c);
    assert_eq!(
        w.stamps.try_vote_out(&w.street, &w.a, &w.c),
        Err(Ok(Error::NotAMember.into()))
    );
}

#[test]
fn a_returning_shop_needs_new_vouches_and_keeps_its_books() {
    let w = world();
    w.stamps.leave(&w.street, &w.c);
    let name = text(&w.env, "Shop C again");
    assert_eq!(
        w.stamps.try_join(&w.street, &w.c, &name),
        Err(Ok(Error::NotEnoughVouches.into()))
    );
    w.stamps.vouch(&w.street, &w.a, &w.c);
    w.stamps.vouch(&w.street, &w.b, &w.c);
    w.stamps.join(&w.street, &w.c, &name);
    assert_eq!(w.view(&w.c).deposit, 10 * DOLLAR);
    assert_eq!(w.stamps.street(&w.street).shops.len(), 3);
}

// Opening streets.

#[test]
fn terms_and_names_are_checked() {
    let w = world();
    let ok = text(&w.env, "ok");
    let long = text(&w.env, &"x".repeat(41));
    let open = |name: &String, terms: &Terms| {
        w.stamps
            .try_open_street(&w.a, &ok, name, &ok, &w.token.address, terms)
    };
    for bad in [text(&w.env, ""), long] {
        assert_eq!(open(&bad, &terms()), Err(Ok(Error::BadName.into())));
    }
    let bad_terms = [
        Terms {
            stamp_value: 0,
            ..terms()
        },
        Terms {
            stamps_per_reward: 1,
            ..terms()
        },
        Terms {
            stamps_per_reward: 11,
            ..terms()
        },
        Terms {
            valid_days: 0,
            ..terms()
        },
        Terms {
            valid_days: 91,
            ..terms()
        },
    ];
    for bad in bad_terms {
        assert_eq!(open(&ok, &bad), Err(Ok(Error::BadTerms.into())));
    }
    assert_eq!(open(&ok, &terms()), Ok(Ok(w.street + 1)));
}

#[test]
fn streets_do_not_share_cards_or_members() {
    let w = world();
    let jo = customer(&w.env, 1);
    let ok = text(&w.env, "Other");
    let other = w
        .stamps
        .open_street(&w.b, &ok, &ok, &ok, &w.token.address, &terms());
    w.stamps.deposit(&other, &w.b, &(5 * DOLLAR));
    w.stamps.give(&other, &w.b, &jo.card, &5);
    assert_eq!(w.stamps.card(&w.street, &jo.card).stamps.len(), 0);
    assert_eq!(
        w.stamps.try_give(&other, &w.a, &jo.card, &1),
        Err(Ok(Error::NotAMember.into()))
    );
    assert_eq!(
        w.stamps.try_street(&99),
        Err(Ok(Error::NoSuchStreet.into()))
    );
}

/// Many random steps. After each one the money must add up and every stamp must be backed.
#[test]
fn the_books_balance_after_any_mix_of_actions() {
    let w = world();
    let people = [
        customer(&w.env, 1),
        customer(&w.env, 2),
        customer(&w.env, 3),
    ];
    let shops = [&w.a, &w.b, &w.c];
    let mut seed = 7u64;
    let mut roll = |n: u64| {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
        (seed >> 33) % n
    };
    let (mut claims, mut refused) = (0, 0);
    for _ in 0..400 {
        let shop = shops[roll(3) as usize];
        let who = &people[roll(3) as usize];
        let ok = match roll(6) {
            0 => w
                .stamps
                .try_deposit(&w.street, shop, &(roll(3) as i128 * CENTS_20))
                .is_ok(),
            1 => w
                .stamps
                .try_withdraw(&w.street, shop, &(roll(40) as i128 * CENTS_20))
                .is_ok(),
            2 | 3 => w
                .stamps
                .try_give(&w.street, shop, &who.card, &(roll(6) as u32))
                .is_ok(),
            4 => {
                let deadline = w.env.ledger().timestamp() + 60;
                let signature = w.sign(who, shop, deadline);
                let done = w
                    .stamps
                    .try_claim(&w.street, shop, &who.card, &deadline, &signature)
                    .is_ok();
                claims += done as u32;
                done
            }
            _ => {
                let now = w.env.ledger().timestamp();
                w.env.ledger().set_timestamp(now + roll(4) * DAY);
                true
            }
        };
        refused += !ok as u32;
        w.check_books();
    }
    assert!(
        claims > 10 && refused > 10,
        "{claims} claims, {refused} refused"
    );
}
