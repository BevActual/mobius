//! Places made by rule. A [`Recipe`] is a few numbers and what a person changed by hand; [`Plan`] works the place out
//! once, coarsely, and then gives any square of it from that alone. Nothing here draws, waits or asks the clock, and
//! every number comes out the same on Windows, Mac, Linux and the web: chance is whole numbers, sines and powers are
//! `libm`'s, and nothing is joined up with `mul_add`. Metres, z up.
mod chance;
mod paint;
mod plan;
mod recipe;
mod square;
mod village;

pub use paint::{Paints, Sheet};
pub use plan::{Cover, Plan, Track};
pub use village::House;
pub use recipe::{Dab, Form, Goes, Grows, Hand, Land, Near, Path, Recipe, VERSION, Village, WIDEST, Water, Way};
pub use square::{Crossing, Edge, Ground, Lost, Square, Thing};

#[cfg(test)]
mod tests;
