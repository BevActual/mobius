//! Mobius core: the trusted layer that holds the workspace's truth and enforces its rules.
//!
//! Everything that acts in a workspace (a person in the UI, the agent, an MCP server, a plugin) is a
//! [`model::Principal`] and passes through the same permission gate. The core owns the event log.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]

pub mod builtin;
pub mod commands;
pub mod core;
pub mod model;
pub mod permissions;
pub mod rpc;
pub mod signins;
pub mod store;

/// The version of this Mobius. `npm run package -- --version` sets it while it builds (scripts/package.mjs); a build
/// made any other way has the workspace's own, 0.0.0.
pub const VERSION: &str = match option_env!("MOBIUS_VERSION") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};
