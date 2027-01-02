//! Messages: the chat services, encryption, and the team's space.

pub mod homeserver;
pub mod matrix;
pub mod matrix_crypto;
pub mod matrix_verify;
#[allow(clippy::module_inception)]
pub mod messages;
pub mod messages_tools;
pub mod phone;
pub mod room_ask;
pub mod slack;
pub mod team_chat;
pub mod teams;
pub mod telegram;
