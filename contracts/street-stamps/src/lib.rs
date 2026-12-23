//! Street Stamps: one stamp card for several shops that settle with each other.
//!
//! For a Solidity reader: this is one contract with a mapping of streets, and inside each
//! street a mapping of shops and a mapping of cards. `require_auth` does the job of a
//! `msg.sender` check. Amounts are in the token's smallest unit.
//!
//! The promise that everything here protects: a shop's deposit is never lower than the value
//! of its live stamps, so every stamp is already paid for on the day it is given.
#![no_std]

mod events;
mod storage;
mod types;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, xdr::ToXdr, Address, Bytes,
    BytesN, Env, Map, String, Vec,
};

pub use types::*;

pub const MAX_SHOPS: u32 = 20;
pub const MAX_STAMPS_PER_GIVE: u32 = 10;
pub const MAX_STAMPS_PER_CARD: u32 = 30;
pub const MAX_NAME_BYTES: u32 = 40;
const SECONDS_PER_DAY: u64 = 86_400;

#[contract]
pub struct StreetStamps;

#[contractimpl]
impl StreetStamps {
    /// Opens a street with `founder` as its first shop. Returns the street's number.
    pub fn open_street(
        env: Env,
        founder: Address,
        shop_name: String,
        name: String,
        reward: String,
        token: Address,
        terms: Terms,
    ) -> u32 {
        founder.require_auth();
        check_name(&env, &shop_name);
        check_name(&env, &name);
        check_name(&env, &reward);
        let terms_ok = terms.stamp_value > 0
            && terms.stamp_value <= i64::MAX as i128
            && (2..=10).contains(&terms.stamps_per_reward)
            && (1..=90).contains(&terms.valid_days);
        if !terms_ok {
            panic_with_error!(&env, Error::BadTerms);
        }

        let id = storage::next_street(&env);
        let street = Street {
            name,
            reward,
            token,
            terms,
            shops: Vec::from_array(&env, [founder.clone()]),
        };
        storage::save_street(&env, id, &street);
        storage::save_shop(&env, id, &founder, &new_shop(&env, shop_name));
        storage::keep_contract_alive(&env);
        events::StreetOpened {
            street: id,
            founder,
        }
        .publish(&env);
        id
    }

    /// A member says it trusts `shop` to join. Returns how many current members have.
    pub fn vouch(env: Env, street: u32, member: Address, shop: Address) -> u32 {
        member.require_auth();
        storage::member(&env, street, &member);
        if is_member(&env, street, &shop) {
            panic_with_error!(&env, Error::AlreadyAMember);
        }
        add_vote(&env, street, &member, &shop)
    }

    /// `shop` joins, once more than half of the members have vouched for it.
    pub fn join(env: Env, street: u32, shop: Address, name: String) {
        shop.require_auth();
        check_name(&env, &name);
        let mut record = storage::street(&env, street);
        let known = storage::find_shop(&env, street, &shop);
        if known.as_ref().is_some_and(|s| s.active) {
            panic_with_error!(&env, Error::AlreadyAMember);
        }
        let members = count_members(&env, street, &record);
        if count_votes(&env, street, &shop) * 2 <= members {
            panic_with_error!(&env, Error::NotEnoughVouches);
        }

        let joined = match known {
            // A returning shop keeps its deposit, live stamps and history.
            Some(old) => Shop {
                name,
                active: true,
                ..old
            },
            None => {
                if record.shops.len() >= MAX_SHOPS {
                    panic_with_error!(&env, Error::StreetFull);
                }
                record.shops.push_back(shop.clone());
                storage::save_street(&env, street, &record);
                new_shop(&env, name)
            }
        };
        storage::save_shop(&env, street, &shop, &joined);
        storage::clear_votes(&env, street, &shop);
        events::ShopJoined { street, shop }.publish(&env);
    }

    /// A member votes to remove another. It happens once more than half of the others agree.
    /// Returns whether the shop is now out. Its live stamps stay good and stay backed.
    pub fn vote_out(env: Env, street: u32, member: Address, shop: Address) -> bool {
        member.require_auth();
        storage::member(&env, street, &member);
        storage::member(&env, street, &shop);
        if member == shop {
            panic_with_error!(&env, Error::NotAMember);
        }
        let votes = add_vote(&env, street, &member, &shop);
        let others = count_members(&env, street, &storage::street(&env, street)) - 1;
        let out = votes * 2 > others;
        if out {
            remove_member(&env, street, &shop, true);
        }
        out
    }

    /// A shop leaves by itself. Its live stamps stay good and stay backed.
    pub fn leave(env: Env, street: u32, shop: Address) {
        shop.require_auth();
        storage::member(&env, street, &shop);
        remove_member(&env, street, &shop, false);
    }

    /// Puts money behind future stamps.
    pub fn deposit(env: Env, street: u32, shop: Address, amount: i128) {
        shop.require_auth();
        check_amount(&env, amount);
        let mut record = storage::member(&env, street, &shop);
        record.deposit += amount;
        storage::save_shop(&env, street, &shop, &record);
        storage::keep_contract_alive(&env);

        let token = storage::street(&env, street).token;
        let here = env.current_contract_address();
        TokenClient::new(&env, &token).transfer(&shop, &here, &amount);
        events::Deposited {
            street,
            shop,
            amount,
        }
        .publish(&env);
    }

    /// Takes out money that isn't behind live stamps. Also open to a shop that has left.
    pub fn withdraw(env: Env, street: u32, shop: Address, amount: i128) {
        shop.require_auth();
        check_amount(&env, amount);
        let terms = storage::street(&env, street).terms;
        let mut record = storage::shop(&env, street, &shop);
        drop_expired(&env, &mut record);
        if free_deposit(&record, &terms) < amount {
            panic_with_error!(&env, Error::DepositTooLow);
        }
        record.deposit -= amount;
        storage::save_shop(&env, street, &shop, &record);

        pay_out(&env, street, &shop, amount);
        events::Withdrawn {
            street,
            shop,
            amount,
        }
        .publish(&env);
    }

    /// A shop stamps a customer's card. Refused if the shop's free deposit can't cover it.
    /// Returns how many good stamps the card now holds.
    pub fn give(env: Env, street: u32, shop: Address, card: BytesN<32>, count: u32) -> u32 {
        shop.require_auth();
        if count == 0 || count > MAX_STAMPS_PER_GIVE {
            panic_with_error!(&env, Error::BadCount);
        }
        let terms = storage::street(&env, street).terms;
        let mut record = storage::member(&env, street, &shop);
        drop_expired(&env, &mut record);
        if free_deposit(&record, &terms) < terms.stamp_value * count as i128 {
            panic_with_error!(&env, Error::DepositTooLow);
        }

        let mut held = storage::card(&env, street, &card);
        held.stamps = good_stamps(&env, &held.stamps);
        if held.stamps.len() + count > MAX_STAMPS_PER_CARD {
            panic_with_error!(&env, Error::CardFull);
        }

        let last_day = today(&env) + terms.valid_days;
        for _ in 0..count {
            held.stamps.push_back(Stamp {
                shop: shop.clone(),
                last_day,
            });
        }
        let live_that_day = record.live.get(last_day).unwrap_or(0);
        record.live.set(last_day, live_that_day + count);
        record.given += count;

        storage::save_shop(&env, street, &shop, &record);
        storage::save_card(&env, street, &card, &held);
        storage::keep_contract_alive(&env);
        let now_on_card = held.stamps.len();
        events::StampsGiven {
            street,
            shop,
            card,
            count,
            last_day,
        }
        .publish(&env);
        now_on_card
    }

    /// `shop` serves the reward to the customer who holds `card`.
    ///
    /// Needs both sides: the shop sends this, and `signature` is the customer's signature over
    /// the ticket that names this shop. The oldest stamps are used up, each issuing shop's
    /// deposit goes down by its share, and `shop` receives the total in one transfer.
    pub fn claim(
        env: Env,
        street: u32,
        shop: Address,
        card: BytesN<32>,
        deadline: u64,
        signature: BytesN<64>,
    ) -> Receipt {
        shop.require_auth();
        storage::member(&env, street, &shop);
        if env.ledger().timestamp() > deadline {
            panic_with_error!(&env, Error::TicketExpired);
        }
        let mut held = storage::card(&env, street, &card);
        let message = ticket_bytes(&env, street, &card, &shop, held.claims, deadline);
        // Stops the whole transaction if the signature is wrong.
        env.crypto().ed25519_verify(&card, &message, &signature);

        let terms = storage::street(&env, street).terms;
        let stamps = good_stamps(&env, &held.stamps);
        let need = terms.stamps_per_reward;
        if stamps.len() < need {
            panic_with_error!(&env, Error::NotEnoughStamps);
        }
        let used = stamps.slice(0..need);
        held.stamps = stamps.slice(need..);
        held.claims += 1;
        storage::save_card(&env, street, &card, &held);

        let shares = settle(&env, street, &shop, &used, terms.stamp_value);
        let total = terms.stamp_value * need as i128;
        pay_out(&env, street, &shop, total);
        events::RewardClaimed {
            street,
            shop,
            card,
            total,
            shares: shares.clone(),
        }
        .publish(&env);
        Receipt { total, shares }
    }

    /// The street's name, reward, token, terms and shops.
    pub fn street(env: Env, street: u32) -> Street {
        storage::street(&env, street)
    }

    /// Every shop that ever joined, with its deposit, live stamps and earnings.
    pub fn shops(env: Env, street: u32) -> Vec<ShopView> {
        let record = storage::street(&env, street);
        let mut views = Vec::new(&env);
        for address in record.shops.iter() {
            let mut shop = storage::shop(&env, street, &address);
            drop_expired(&env, &mut shop);
            let live_stamps = live_stamps(&shop);
            let backing = record.terms.stamp_value * live_stamps as i128;
            views.push_back(ShopView {
                shop: address,
                name: shop.name,
                active: shop.active,
                deposit: shop.deposit,
                backing,
                free: shop.deposit - backing,
                live_stamps,
                given: shop.given,
                served: shop.served,
                paid: shop.paid,
                earned: shop.earned,
            });
        }
        views
    }

    /// The good stamps on a card, and how many rewards it has claimed.
    pub fn card(env: Env, street: u32, card: BytesN<32>) -> Card {
        let mut held = storage::card(&env, street, &card);
        held.stamps = good_stamps(&env, &held.stamps);
        held
    }

    /// Current members who have voted on `shop`: for it to join, or, if it is a member, against.
    pub fn votes(env: Env, street: u32, shop: Address) -> Vec<Address> {
        current_votes(&env, street, &shop)
    }

    /// The exact bytes a customer signs. The web app builds the same bytes on the phone;
    /// this is here so that anyone can check them.
    pub fn claim_message(
        env: Env,
        street: u32,
        card: BytesN<32>,
        shop: Address,
        deadline: u64,
    ) -> Bytes {
        let claims = storage::card(&env, street, &card).claims;
        ticket_bytes(&env, street, &card, &shop, claims, deadline)
    }
}

/// Takes the used stamps off each issuer's books and adds the reward to the server's.
fn settle(
    env: &Env,
    street: u32,
    server: &Address,
    used: &Vec<Stamp>,
    stamp_value: i128,
) -> Vec<Share> {
    let mut by_issuer: Map<Address, Vec<u32>> = Map::new(env);
    let mut order: Vec<Address> = Vec::new(env);
    for stamp in used.iter() {
        let mut days = by_issuer.get(stamp.shop.clone()).unwrap_or(Vec::new(env));
        if days.is_empty() {
            order.push_back(stamp.shop.clone());
        }
        days.push_back(stamp.last_day);
        by_issuer.set(stamp.shop, days);
    }

    let mut shares = Vec::new(env);
    let mut from_others = 0i128;
    for issuer in order.iter() {
        let days = by_issuer.get_unchecked(issuer.clone());
        let amount = stamp_value * days.len() as i128;
        let mut record = storage::shop(env, street, &issuer);
        for day in days.iter() {
            let left = record.live.get(day).unwrap_or(0) - 1;
            if left == 0 {
                record.live.remove(day);
            } else {
                record.live.set(day, left);
            }
        }
        record.deposit -= amount;
        if issuer != *server {
            record.paid += amount;
            from_others += amount;
        }
        storage::save_shop(env, street, &issuer, &record);
        shares.push_back(Share {
            shop: issuer,
            stamps: days.len(),
            amount,
        });
    }

    // Loaded after the loop, because the server can be one of the issuers.
    let mut record = storage::shop(env, street, server);
    record.served += 1;
    record.earned += from_others;
    storage::save_shop(env, street, server, &record);
    shares
}

fn ticket_bytes(
    env: &Env,
    street: u32,
    card: &BytesN<32>,
    shop: &Address,
    claim: u32,
    deadline: u64,
) -> Bytes {
    Ticket {
        card: card.clone(),
        claim,
        contract: env.current_contract_address(),
        deadline,
        network: env.ledger().network_id(),
        shop: shop.clone(),
        street,
    }
    .to_xdr(env)
}

fn pay_out(env: &Env, street: u32, to: &Address, amount: i128) {
    storage::keep_contract_alive(env);
    let token = storage::street(env, street).token;
    TokenClient::new(env, &token).transfer(&env.current_contract_address(), to, &amount);
}

fn today(env: &Env) -> u32 {
    (env.ledger().timestamp() / SECONDS_PER_DAY) as u32
}

fn good_stamps(env: &Env, stamps: &Vec<Stamp>) -> Vec<Stamp> {
    let today = today(env);
    let mut good = Vec::new(env);
    for stamp in stamps.iter() {
        if stamp.last_day >= today {
            good.push_back(stamp);
        }
    }
    good
}

/// Forgets stamps past their last day, which frees the money behind them.
fn drop_expired(env: &Env, shop: &mut Shop) {
    let today = today(env);
    for day in shop.live.keys().iter() {
        if day < today {
            shop.live.remove(day);
        }
    }
}

fn live_stamps(shop: &Shop) -> u32 {
    shop.live.values().iter().sum()
}

fn free_deposit(shop: &Shop, terms: &Terms) -> i128 {
    shop.deposit - terms.stamp_value * live_stamps(shop) as i128
}

fn new_shop(env: &Env, name: String) -> Shop {
    Shop {
        name,
        active: true,
        deposit: 0,
        live: Map::new(env),
        given: 0,
        served: 0,
        paid: 0,
        earned: 0,
    }
}

fn is_member(env: &Env, street: u32, shop: &Address) -> bool {
    storage::find_shop(env, street, shop).is_some_and(|s| s.active)
}

fn count_members(env: &Env, street: u32, record: &Street) -> u32 {
    let active = record.shops.iter().filter(|s| is_member(env, street, s));
    active.count() as u32
}

/// Votes count only while the voter is still a member.
fn current_votes(env: &Env, street: u32, shop: &Address) -> Vec<Address> {
    let mut current = Vec::new(env);
    for voter in storage::votes(env, street, shop).iter() {
        if is_member(env, street, &voter) {
            current.push_back(voter);
        }
    }
    current
}

fn count_votes(env: &Env, street: u32, shop: &Address) -> u32 {
    current_votes(env, street, shop).len()
}

fn add_vote(env: &Env, street: u32, member: &Address, shop: &Address) -> u32 {
    let mut votes = current_votes(env, street, shop);
    if votes.contains(member) {
        panic_with_error!(env, Error::AlreadyVoted);
    }
    votes.push_back(member.clone());
    storage::save_votes(env, street, shop, &votes);
    votes.len()
}

fn remove_member(env: &Env, street: u32, shop: &Address, voted_out: bool) {
    let mut record = storage::member(env, street, shop);
    record.active = false;
    storage::save_shop(env, street, shop, &record);
    storage::clear_votes(env, street, shop);
    events::ShopLeft {
        street,
        shop: shop.clone(),
        voted_out,
    }
    .publish(env);
}

fn check_name(env: &Env, name: &String) {
    if name.is_empty() || name.len() > MAX_NAME_BYTES {
        panic_with_error!(env, Error::BadName);
    }
}

fn check_amount(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::BadAmount);
    }
}

#[cfg(test)]
mod test;
