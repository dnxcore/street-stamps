use soroban_sdk::{contractevent, Address, BytesN, Vec};

use crate::types::Share;

#[contractevent]
pub struct StreetOpened {
    #[topic]
    pub street: u32,
    pub founder: Address,
}

#[contractevent]
pub struct ShopJoined {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
}

#[contractevent]
pub struct ShopLeft {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
    pub voted_out: bool,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
    pub amount: i128,
}

#[contractevent]
pub struct StampsGiven {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
    #[topic]
    pub card: BytesN<32>,
    pub count: u32,
    pub last_day: u32,
}

#[contractevent]
pub struct RewardClaimed {
    #[topic]
    pub street: u32,
    #[topic]
    pub shop: Address,
    #[topic]
    pub card: BytesN<32>,
    pub total: i128,
    pub shares: Vec<Share>,
}
