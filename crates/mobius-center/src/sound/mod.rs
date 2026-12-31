//! Voice and hearing, and the program that makes sound on this computer.

pub mod hearing;
// How numbers and the like are said: one file, shared with the voice program (crates/mobius-voice).
#[path = "../../../mobius-voice/src/numbers.rs"]
pub mod numbers;
pub mod sound_local;
pub mod voice;
pub mod voice_design;
pub mod voice_local;
