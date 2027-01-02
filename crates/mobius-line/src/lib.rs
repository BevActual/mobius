//! A phone line of one's own, over the internet: signs in to a phone service with SIP, answers the calls it passes on
//! and carries the sound both ways. The computer opens the connection, so nothing has to reach it from outside and no
//! server of ours is needed. What is said on a call is up to who uses this (mobius-host, apps/messages/phone.rs).

pub mod call;
pub mod ears;
pub mod fake;
pub mod g711;
pub mod line;
mod media;
pub mod sip;

pub use call::{Call, Heard, Said};
pub use line::{Answer, Line, Service, State};

/// Samples a second on a phone line.
pub const RATE: u32 = 8000;
/// Samples in one packet: 20 ms.
pub const FRAME: usize = 160;
