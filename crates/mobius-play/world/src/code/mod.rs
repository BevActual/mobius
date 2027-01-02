//! Rules written as code: a small part of JavaScript, so that whoever knows that knows this. It is read into small steps
//! (read.rs) and worked through (run.rs) with everything it holds in plain sight, so a script can wait in the middle,
//! be stopped when it goes round for ever, and be gone back to. It reaches the game by the words in `WORDS` and nothing
//! else: no files, no network, no clock but the game's.
mod read;
mod run;

pub use read::read;
pub use run::{Running, Stopped};
use std::sync::Arc;

/// What a script says to the game, by the word for it, with how many things it takes at least and at most.
pub const WORDS: &[(&str, Word, usize, usize)] = &[
    ("light", Word::Light, 1, 1), ("dark", Word::Dark, 1, 1), ("vanish", Word::Vanish, 1, 1), ("runAway", Word::RunAway, 1, 1), ("hurt", Word::Hurt, 1, 1), ("feel", Word::Feel, 2, 2), ("speak", Word::Speak, 2, 2), ("make", Word::Make, 2, 2), ("heartsOf", Word::HeartsOf, 1, 1), ("howMany", Word::HowMany, 1, 1),
    ("play", Word::Play, 1, 1), ("say", Word::Say, 1, 1), ("shake", Word::Shake, 0, 0),
    ("count", Word::Count, 1, 1), ("add", Word::Add, 1, 2), ("take", Word::Take, 1, 2), ("set", Word::Set, 2, 2),
    ("loseHeart", Word::LoseHeart, 0, 0), ("gainHeart", Word::GainHeart, 0, 0), ("hearts", Word::Hearts, 0, 0),
    ("keep", Word::Keep, 0, 0), ("goBack", Word::GoBack, 0, 0), ("backToStart", Word::BackToStart, 0, 0), ("goTo", Word::GoTo, 1, 1), ("win", Word::Win, 0, 0),
    ("isLit", Word::IsLit, 1, 1), ("allLit", Word::AllLit, 1, 1), ("all", Word::All, 1, 1), ("near", Word::Near, 3, 3), ("distance", Word::Distance, 2, 2), ("exists", Word::Exists, 1, 1),
    ("place", Word::Place, 1, 1), ("put", Word::Put, 2, 2), ("turn", Word::Turn, 2, 2), ("launch", Word::Launch, 1, 1),
    ("wait", Word::Wait, 0, 1), ("random", Word::Random, 0, 0), ("time", Word::Time, 0, 0),
];
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Word { Hurt, Feel, Speak, Make, HeartsOf, HowMany, Light, Dark, Vanish, RunAway, Play, Say, Shake, Count, Add, Take, Set, LoseHeart, GainHeart, Hearts, Keep, GoBack, BackToStart, GoTo, Win, IsLit, AllLit, All, Near, Distance, Exists, Place, Put, Turn, Launch, Wait, Random, Time }

#[derive(Clone, Debug, PartialEq)]
pub enum Val {
    Nothing,
    Is(bool),
    Num(f64),
    Words(Arc<str>),
    /// Something in the game, or whoever plays, by its name.
    Thing(Arc<str>),
    /// A list or a set of names with values, by where it lies in what the script holds.
    List(usize),
    Named(usize),
}
/// The one who plays, among things; no file can name a thing so.
pub const YOU: &str = "\u{1}you";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum With { Add, Less, Times, By, Rest, Power, Same, Other, Under, Over, UpTo, From }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sum { Min, Max, Abs, Round, Floor, Ceil, Sqrt, Sin, Cos, Atan2, Sign }
pub const SUMS: &[(&str, Sum, usize)] = &[("min", Sum::Min, 2), ("max", Sum::Max, 2), ("abs", Sum::Abs, 1), ("round", Sum::Round, 1), ("floor", Sum::Floor, 1), ("ceil", Sum::Ceil, 1), ("sqrt", Sum::Sqrt, 1), ("sin", Sum::Sin, 1), ("cos", Sum::Cos, 1), ("atan2", Sum::Atan2, 2), ("sign", Sum::Sign, 1)];

/// One small step. They work on a pile of values: each takes what it needs from the top and leaves what it gives.
#[derive(Clone, Debug, PartialEq)]
pub enum Op {
    Line(u32), Give(Val), It, Load(usize), Store(usize), Drop, Twice, TwoTwice,
    With(With), Not, Minus,
    Jump(usize), /** Takes it. */ Unless(usize), /** Leaves it when it goes there. */ AndElse(usize), OrElse(usize),
    List(usize), Named(Arc<[Arc<str>]>), Get, Put, /** `list.push(x)`, `list.pop()`. */ Push, Pop,
    Say(Word, usize), Sum(Sum), Call(usize, usize), Back,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Part { pub name: String, pub at: usize, pub takes: usize, /** How many values it keeps by name. */ pub holds: usize }
/// A script that was read.
#[derive(Clone, Debug, PartialEq)]
pub struct Script { pub name: Arc<str>, pub ops: Vec<Op>, pub parts: Vec<Part>, /** Words it says somewhere, and the words that are written out after them, with their lines. */ pub says: Vec<(Word, Option<Arc<str>>, u32)> }
impl Script {
    pub fn says(&self, word: Word) -> bool { self.says.iter().any(|(w, ..)| *w == word) }
}
