//! `mobius-host`: starts the core daemon as a child process and talks to it. No window toolkit in here, so it is
//! tested against the real daemon and a scripted stand-in.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]
// What every app shares is a crate of its own, which knows no app (crates/mobius-center).
pub use mobius_center::{assistant, computer_use, making, model, process, protocol, sound, spaces};

pub mod apps;
pub mod data;
pub mod helpers;
pub mod sign_in;
pub mod sync;
pub mod updates;
pub mod watching;
pub mod awake;
pub mod bridge;
pub mod notify;
pub mod open_elsewhere;
pub mod quick_entry;
pub mod start;
#[cfg(feature = "dev-bridge")]
pub mod dev_bridge;
#[cfg(feature = "dev-bridge")]
pub mod dev_pages;

pub use bridge::{Bridge, BridgeError};
pub use process::{CallError, CoreProcess, Options, Status};
pub use protocol::{RestartBudget, RpcError};
