//! The ways people move that the engine brings with it (ways/README.md): what a person's `look.way` can be.
use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Clone, Debug, Deserialize)]
pub struct Way { pub id: String, pub name: String }
static LIST: LazyLock<Vec<Way>> = LazyLock::new(|| serde_json::from_str(include_str!("../../ways/ways.json")).unwrap_or_default());
pub fn built_in() -> &'static [Way] { &LIST }
pub fn named(id: &str) -> Option<&'static Way> { LIST.iter().find(|w| w.id == id) }
/// Whether there is one, or what to write instead.
pub fn check(id: &str) -> Result<(), String> {
    if named(id).is_some() { return Ok(()) }
    Err(format!("there is no way to move “{id}”. There are: {}.", LIST.iter().map(|w| w.id.as_str()).collect::<Vec<_>>().join(", ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn each_way_is_there() {
        assert!(!built_in().is_empty());
        for w in built_in() { assert!(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../ways")).join(format!("{}.way", w.id)).is_file(), "{}", w.id) }
        assert!(check("moonwalk").expect_err("there is none").contains(&built_in()[0].id));
    }
}
