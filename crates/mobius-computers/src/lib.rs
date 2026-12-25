//! The line between one person's own computers (docs/design/one-switch.md), in the way WireGuard works: each computer
//! has a key of its own, only the keys let in are answered, everything between them is sealed, and an address that
//! changes doesn't matter. No relay and no server on the internet is used: the computers must be on the same network.
//!
//! One computer is the [`Hub`]: it runs the Mobius server for the others and lets them in with a code. Each other one
//! holds a [`Line`] to it, which looks to the rest of Mobius like a server on this computer.

mod hub;
mod known;
mod line;
mod wire;

pub use hub::{Hub, HubOptions};
pub use known::{CODE_MINUTES, Computer};
pub use line::{Joined, Line, Standing, join, look};

pub type Res<T> = Result<T, String>;

/// A new key for a computer, to keep in the system's secret store.
pub fn new_key() -> Res<[u8; 32]> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
    Ok(b)
}
