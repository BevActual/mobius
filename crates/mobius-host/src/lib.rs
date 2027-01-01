//! `mobius-host`: starts the core daemon as a child process and talks to it. No window toolkit in here, so it is
//! tested against the real daemon and a scripted stand-in.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]
pub mod apps;
pub mod assistant;
pub mod computer_use;
pub mod data;
pub mod making;
pub mod model;
pub mod sign_in;
pub mod sound;
pub mod spaces;
pub mod sync;
pub mod updates;
pub mod games;
pub mod awake;
pub mod bridge;
pub mod notify;
pub mod process;
pub mod quick_entry;
pub mod protocol;
pub mod start;
#[cfg(feature = "dev-bridge")]
pub mod dev_bridge;

pub use bridge::{Bridge, BridgeError};
pub use process::{CallError, CoreProcess, Options, Status};
pub use protocol::{RestartBudget, RpcError};
