use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};

fn setup() -> (Env, TestDollarClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(TestDollar, ());
    let client = TestDollarClient::new(&env, &id);
    (env, client)
}

#[test]
fn drip_transfer_and_burn_move_the_right_amounts() {
    let (env, token) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    token.drip(&a);
    token.transfer(&a, &b, &30_0000000);
    token.burn(&b, &10_0000000);
    assert_eq!(token.balance(&a), 70_0000000);
    assert_eq!(token.balance(&b), 20_0000000);
}

#[test]
fn cannot_spend_more_than_the_balance_or_a_negative_amount() {
    let (env, token) = setup();
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    token.drip(&a);
    assert_eq!(
        token.try_transfer(&a, &b, &(DRIP + 1)),
        Err(Ok(Error::BalanceTooLow.into()))
    );
    assert_eq!(
        token.try_transfer(&a, &b, &-1),
        Err(Ok(Error::NegativeAmount.into()))
    );
}

#[test]
fn allowance_is_spent_and_expires() {
    let (env, token) = setup();
    let (a, b, c) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    token.drip(&a);
    token.approve(&a, &b, &10, &100);
    token.transfer_from(&b, &a, &c, &4);
    assert_eq!(token.allowance(&a, &b), 6);
    env.ledger().set_sequence_number(101);
    assert_eq!(token.allowance(&a, &b), 0);
    assert_eq!(
        token.try_transfer_from(&b, &a, &c, &1),
        Err(Ok(Error::AllowanceTooLow.into()))
    );
}

#[test]
#[should_panic]
fn transfer_needs_the_owner() {
    let env = Env::default();
    let id = env.register(TestDollar, ());
    let token = TestDollarClient::new(&env, &id);
    let (a, b) = (Address::generate(&env), Address::generate(&env));
    token.drip(&a);
    token.transfer(&a, &b, &1);
}
