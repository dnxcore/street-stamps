use soroban_sdk::{contracttype, panic_with_error, Address, BytesN, Env, IntoVal, Val, Vec};

use crate::types::{Card, Error, Shop, Street};

#[contracttype]
#[derive(Clone)]
enum Key {
    /// How many streets exist. The last street's number.
    Streets,
    Street(u32),
    Shop(u32, Address),
    Card(u32, BytesN<32>),
    /// Members who voted on a shop: to let it in, or, if it is a member, to vote it out.
    Votes(u32, Address),
}

/// Saves an entry and keeps it alive as long as the network allows.
/// An entry that still runs out is archived, not deleted, and can be restored.
fn save<V: IntoVal<Env, Val>>(env: &Env, key: &Key, value: &V) {
    let store = env.storage().persistent();
    store.set(key, value);
    let max = env.storage().max_ttl();
    store.extend_ttl(key, max / 2, max);
}

pub fn keep_contract_alive(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage().instance().extend_ttl(max / 2, max);
}

pub fn next_street(env: &Env) -> u32 {
    let id = env.storage().instance().get(&Key::Streets).unwrap_or(0u32) + 1;
    env.storage().instance().set(&Key::Streets, &id);
    id
}

pub fn street(env: &Env, id: u32) -> Street {
    match env.storage().persistent().get(&Key::Street(id)) {
        Some(street) => street,
        None => panic_with_error!(env, Error::NoSuchStreet),
    }
}

pub fn save_street(env: &Env, id: u32, street: &Street) {
    save(env, &Key::Street(id), street);
}

pub fn find_shop(env: &Env, street: u32, shop: &Address) -> Option<Shop> {
    let key = Key::Shop(street, shop.clone());
    env.storage().persistent().get(&key)
}

/// A shop that is, or once was, on the street.
pub fn shop(env: &Env, street: u32, shop: &Address) -> Shop {
    match find_shop(env, street, shop) {
        Some(record) => record,
        None => panic_with_error!(env, Error::NotAMember),
    }
}

/// A shop that is on the street now.
pub fn member(env: &Env, street: u32, address: &Address) -> Shop {
    let record = shop(env, street, address);
    if !record.active {
        panic_with_error!(env, Error::NotAMember);
    }
    record
}

pub fn save_shop(env: &Env, street: u32, address: &Address, record: &Shop) {
    save(env, &Key::Shop(street, address.clone()), record);
}

pub fn card(env: &Env, street: u32, card: &BytesN<32>) -> Card {
    let key = Key::Card(street, card.clone());
    env.storage().persistent().get(&key).unwrap_or(Card {
        stamps: Vec::new(env),
        claims: 0,
    })
}

pub fn save_card(env: &Env, street: u32, card: &BytesN<32>, record: &Card) {
    save(env, &Key::Card(street, card.clone()), record);
}

pub fn votes(env: &Env, street: u32, shop: &Address) -> Vec<Address> {
    let key = Key::Votes(street, shop.clone());
    let found = env.storage().persistent().get(&key);
    found.unwrap_or(Vec::new(env))
}

pub fn save_votes(env: &Env, street: u32, shop: &Address, votes: &Vec<Address>) {
    save(env, &Key::Votes(street, shop.clone()), votes);
}

pub fn clear_votes(env: &Env, street: u32, shop: &Address) {
    let key = Key::Votes(street, shop.clone());
    env.storage().persistent().remove(&key);
}
