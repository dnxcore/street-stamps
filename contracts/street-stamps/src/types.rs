use soroban_sdk::{contracterror, contracttype, Address, BytesN, Map, String, Vec};

/// Numbered from 901 so that they never look like an error from the token contract.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The street number doesn't exist.
    NoSuchStreet = 901,
    /// The shop isn't a current member of this street.
    NotAMember = 902,
    /// The shop is already a member.
    AlreadyAMember = 903,
    /// The shop hasn't been vouched for by more than half of the members.
    NotEnoughVouches = 904,
    /// The street has reached its limit of shops.
    StreetFull = 905,
    /// Stamp value, stamps per reward or days are outside the allowed range.
    BadTerms = 906,
    /// A name is empty or too long.
    BadName = 907,
    /// The amount must be above zero.
    BadAmount = 908,
    /// The number of stamps is zero or above the limit for one go.
    BadCount = 909,
    /// The shop's free deposit doesn't cover this.
    DepositTooLow = 910,
    /// The card can't hold that many stamps.
    CardFull = 911,
    /// The card doesn't have enough unexpired stamps.
    NotEnoughStamps = 912,
    /// The customer's ticket has passed its deadline.
    TicketExpired = 913,
    /// This member has already voted on this shop.
    AlreadyVoted = 914,
}

/// Fixed when a street opens. The same for every shop on it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    /// What one stamp is worth, in the token's smallest unit.
    pub stamp_value: i128,
    /// How many stamps buy the reward.
    pub stamps_per_reward: u32,
    /// How many days a stamp lasts after the day it was given.
    pub valid_days: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Street {
    pub name: String,
    /// What the stamps buy, for example "Any coffee".
    pub reward: String,
    pub token: Address,
    pub terms: Terms,
    /// Every shop that ever joined. `Shop::active` says who is a member now.
    pub shops: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Shop {
    pub name: String,
    pub active: bool,
    /// Money the contract holds for this shop.
    pub deposit: i128,
    /// Live stamps this shop has given, by the last day they are valid.
    pub live: Map<u32, u32>,
    /// Stamps given, ever.
    pub given: u32,
    /// Rewards served, ever.
    pub served: u32,
    /// Paid to other shops for serving this shop's stamps.
    pub paid: i128,
    /// Received from other shops for serving their stamps.
    pub earned: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stamp {
    pub shop: Address,
    /// Days since 1970, UTC. The stamp is good through the end of this day.
    pub last_day: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Card {
    /// Oldest first.
    pub stamps: Vec<Stamp>,
    /// Rewards claimed so far. It is part of every ticket, so a ticket works once.
    pub claims: u32,
}

/// What the customer signs to claim a reward. The signature covers its XDR bytes.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ticket {
    pub card: BytesN<32>,
    pub claim: u32,
    pub contract: Address,
    pub deadline: u64,
    pub network: BytesN<32>,
    pub shop: Address,
    pub street: u32,
}

/// One issuing shop's part of a reward.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Share {
    pub shop: Address,
    pub stamps: u32,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub total: i128,
    pub shares: Vec<Share>,
}

/// A shop as the pages show it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShopView {
    pub shop: Address,
    pub name: String,
    pub active: bool,
    pub deposit: i128,
    /// The part of the deposit that stands behind live stamps.
    pub backing: i128,
    /// The part of the deposit that can back new stamps or be withdrawn.
    pub free: i128,
    pub live_stamps: u32,
    pub given: u32,
    pub served: u32,
    pub paid: i128,
    pub earned: i128,
}
