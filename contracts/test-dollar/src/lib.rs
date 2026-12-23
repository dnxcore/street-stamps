//! Test dollar: a MOCK token for the Street Stamps demo. It has no value.
//!
//! In Solidity terms this is a small ERC-20 with a public faucet. Anyone can call `drip`.
//! Street Stamps works with any Stellar token, so a real street would use USDC instead.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenInterface,
    Address, Env, MuxedAddress, String,
};

/// 100 test dollars, at 7 decimals like USDC on Stellar.
pub const DRIP: i128 = 100_0000000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    BalanceTooLow = 2,
    AllowanceTooLow = 3,
    BadExpiry = 4,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Balance(Address),
    Allowance(Address, Address),
}

#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    live_until_ledger: u32,
}

#[contract]
pub struct TestDollar;

#[contractimpl]
impl TestDollar {
    /// Faucet: gives `to` 100 test dollars. Open to everyone on purpose.
    pub fn drip(env: Env, to: Address) {
        credit(&env, &to, DRIP);
    }
}

#[contractimpl]
impl TokenInterface for TestDollar {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        read_allowance(&env, &from, &spender)
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        check_amount(&env, amount);
        if amount > 0 && live_until_ledger < env.ledger().sequence() {
            panic_with_error!(&env, Error::BadExpiry);
        }
        env.storage().persistent().set(
            &Key::Allowance(from, spender),
            &Allowance {
                amount,
                live_until_ledger,
            },
        );
    }

    fn balance(env: Env, id: Address) -> i128 {
        read_balance(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        debit(&env, &from, amount);
        credit(&env, &to.address(), amount);
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        debit(&env, &from, amount);
        credit(&env, &to, amount);
    }

    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        debit(&env, &from, amount);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        debit(&env, &from, amount);
    }

    fn decimals(_env: Env) -> u32 {
        7
    }

    fn name(env: Env) -> String {
        String::from_str(&env, "Test dollar (mock)")
    }

    fn symbol(env: Env) -> String {
        String::from_str(&env, "TUSD")
    }
}

fn check_amount(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, Error::NegativeAmount);
    }
}

fn read_balance(env: &Env, id: &Address) -> i128 {
    let key = Key::Balance(id.clone());
    env.storage().persistent().get(&key).unwrap_or(0)
}

fn write_balance(env: &Env, id: &Address, amount: i128) {
    let key = Key::Balance(id.clone());
    let store = env.storage().persistent();
    store.set(&key, &amount);
    let max = env.storage().max_ttl();
    store.extend_ttl(&key, max / 2, max);
}

fn credit(env: &Env, id: &Address, amount: i128) {
    check_amount(env, amount);
    write_balance(env, id, read_balance(env, id) + amount);
}

fn debit(env: &Env, id: &Address, amount: i128) {
    check_amount(env, amount);
    let balance = read_balance(env, id);
    if balance < amount {
        panic_with_error!(env, Error::BalanceTooLow);
    }
    write_balance(env, id, balance - amount);
}

fn read_allowance(env: &Env, from: &Address, spender: &Address) -> i128 {
    let key = Key::Allowance(from.clone(), spender.clone());
    match env.storage().persistent().get::<_, Allowance>(&key) {
        Some(a) if a.live_until_ledger >= env.ledger().sequence() => a.amount,
        _ => 0,
    }
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    check_amount(env, amount);
    let left = read_allowance(env, from, spender);
    if left < amount {
        panic_with_error!(env, Error::AllowanceTooLow);
    }
    let key = Key::Allowance(from.clone(), spender.clone());
    if let Some(mut a) = env.storage().persistent().get::<_, Allowance>(&key) {
        a.amount = left - amount;
        env.storage().persistent().set(&key, &a);
    }
}

#[cfg(test)]
mod test;
