//! Device sync with a Mobius server (docs/design/mobius-server.md): the vault key and sealing, each document as a
//! Yrs CRDT, and the sync round between a workspace folder and the server. The server only ever sees sealed blobs.

pub mod account;
pub mod chat;
pub mod chunk;
pub mod doc;
mod table;
pub mod grant;
pub mod job;
pub mod json;
pub mod key;
pub mod pair;
pub mod presence;
pub mod remote;
pub mod round;
pub mod seal;
pub mod share;

pub type Res<T> = Result<T, String>;
