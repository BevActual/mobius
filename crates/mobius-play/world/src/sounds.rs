//! Sounds every game has without bringing them, made in Music (crates/mobius-audio/game-sounds). One of its own with the
//! same name comes first.
macro_rules! sounds { ($($name:literal),* $(,)?) => { &[$(($name, include_bytes!(concat!("../../../mobius-audio/game-sounds/", $name, ".ogg")) as &[u8])),*] } }

pub const LIBRARY: &[(&str, &[u8])] = sounds![
    "break",
    "button",
    "checkpoint",
    "coin",
    "door-close",
    "door-open",
    "explosion",
    "gem",
    "hit",
    "hurt",
    "jump",
    "land",
    "locked",
    "lose",
    "pick-up",
    "power-up",
    "splash",
    "step-grass",
    "step-snow",
    "step-stone",
    "step-wood",
    "swing",
    "win",
];
/// Where a pack says one of these is, which no file of a game can be.
const AT: &str = "library/";
pub fn path(name: &str) -> String { format!("{AT}{name}.ogg") }
pub fn bytes(path: &str) -> Option<&'static [u8]> {
    let name = path.strip_prefix(AT)?.strip_suffix(".ogg")?;
    LIBRARY.iter().find(|(n, _)| *n == name).map(|(_, b)| *b)
}
