//! Finished games that a new one starts from, by the names of their folders in `games/`.
use crate::files::Held;

type Files = &'static [(&'static str, &'static [u8])];
const STARTS: &[(&str, Files)] = include!(concat!(env!("OUT_DIR"), "/starts.rs"));

/// One island with everything Lantern Island is made of ready to put on it, and nothing to do yet.
pub const OPEN_GROUND: &str = "open-ground";

pub fn names() -> impl Iterator<Item = &'static str> { STARTS.iter().map(|(name, _)| *name).chain([OPEN_GROUND]) }
pub fn start(name: &str) -> Option<Held> {
    if name == OPEN_GROUND {
        let mut held = start("lantern-island")?;
        held.0.retain(|path, _| !path.starts_with("squares/"));
        for (path, text) in [
            ("squares/0_0.json", "{\"version\":1,\"things\":[\n {\"id\":\"start-island-1\",\"kind\":\"start-island\",\"at\":[0,0,0]}\n]}\n"),
            ("rules.json", "{\"version\":1,\"rules\":[\n {\"when\":{\"falls_below\":-9},\"do\":[{\"play\":\"back\"},\"go_back\"]}\n]}\n"),
        ] { held.0.insert(path.to_owned(), text.as_bytes().to_vec()); }
        return Some(held);
    }
    let (_, files) = STARTS.iter().find(|(n, _)| *n == name)?;
    Some(Held(files.iter().map(|(path, bytes)| ((*path).to_owned(), bytes.to_vec())).collect()))
}
