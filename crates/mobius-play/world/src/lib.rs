//! What a game is, without how it looks. `Pack` reads a game's files (files.rs), `begin` puts it in a world of things
//! with parts (things.rs), and one `Step` moves it on by a sixtieth of a second: the player (player.rs), what falls and
//! travels (physics.rs), the squares that are near (squares.rs) and the rules (rules.rs). `trial` plays it by itself
//! (trial.rs). The window, and Mobius trying a game without one, run the same step.
//!
//! Metres, z up, places in f64: as 3D has them.
pub mod back;
pub mod code;
pub mod doors;
pub mod drive;
pub mod fallen;
pub mod feats;
pub mod files;
pub mod flat;
pub mod ground;
pub mod held;
pub mod make;
pub mod many;
pub mod minds;
pub mod physics;
pub mod player;
pub mod race;
pub mod road;
pub mod rules;
pub mod save;
pub mod shapes;
pub mod sounds;
pub mod skies;
pub mod air;
pub mod lens;
pub mod squares;
pub mod starts;
pub mod surfaces;
pub mod voices;
pub mod ways;
pub mod moods;
pub mod things;
pub mod trial;
pub mod tri;

pub use bevy_ecs;
pub use files::{Files, Folder, Game, Held, Pack};
pub use physics::{Physics, Pose, Rotation, Vector};
pub use player::{Keys, Moving, Player};
pub use rules::{Happened, Score};
pub use minds::Mind;
pub use things::{Clock, Hearts, Leaving, Lit, Place, Playing, Rules, Shaped, Size, State, Thing, Was, begin, change, go_to, start_again, start_at, start_level, start_here, start_near, step};

/// Steps a second. Drawing goes at its own speed between them.
pub const RATE: f64 = 60.0;
pub const DT: f64 = 1.0 / RATE;
