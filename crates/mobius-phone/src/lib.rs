//! The computer's side of Mobius on a phone (docs/design/phone.md).
//!
//! The computer and each phone have a key of their own. A phone is let in once with a one-time code shown on the
//! computer, and is known by its key from then on. What they say to each other is sealed between those two keys, so the
//! relay that carries it sees who, when and how much, and never what.

mod link;
mod phones;

pub use link::{ALPN, Answer, Link, MAX_BODY, MAX_HEAD, REFUSED};
pub use phones::{CODE_MINUTES, CODE_TRIES, Phone, Phones};

pub type Res<T> = Result<T, String>;
