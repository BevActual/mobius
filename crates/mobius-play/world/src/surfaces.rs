//! The photographed surfaces the engine brings with it (surfaces/README.md): what a material can be `made_of` without the
//! game holding a picture. A game's own lie in `surfaces/<name>/`, and go before one of the same name here.
use crate::Files;
use serde::Deserialize;
use std::sync::LazyLock;

/// The pictures of one: what is seen, which way it faces, and how light lies on it.
pub const PICTURES: [&str; 3] = ["colour", "bumps", "shine"];

#[derive(Clone, Debug, Deserialize)]
pub struct Surface { pub id: String, pub name: String, pub group: String, /** How many metres one picture covers. */ pub across: f64, /** What it is from far off. */ pub colour: String,
    /** The grain of its wood goes up the picture, and not across it. */ #[serde(default)] pub up: bool, /** It is a picture of boards, each so many metres wide. */ #[serde(default)] pub board: Option<f64> }
static LIST: LazyLock<Vec<Surface>> = LazyLock::new(|| serde_json::from_str(include_str!("../../surfaces/surfaces.json")).unwrap_or_default());
pub fn built_in() -> &'static [Surface] { &LIST }
pub fn named(id: &str) -> Option<&'static Surface> { LIST.iter().find(|s| s.id == id) }

/// The file of one of a surface's pictures in a game, if the game has it itself.
pub fn own(files: &dyn Files, id: &str, picture: &str) -> Option<String> {
    let lying = files.list(&format!("surfaces/{id}"));
    ["jpg", "png"].iter().map(|end| format!("{picture}.{end}")).find(|f| lying.contains(f)).map(|f| format!("surfaces/{id}/{f}"))
}
/// Whether the game has it itself: its pictures, or the recipe Play makes them from as soon as the game is open there.
pub fn held(files: &dyn Files, id: &str) -> bool { own(files, id, "colour").is_some() || files.list(&format!("surfaces/{id}")).iter().any(|f| f == "recipe.json") }
/// Whether a game can use it, or what to write instead.
pub fn check(files: &dyn Files, id: &str) -> Result<(), String> {
    if named(id).is_some() || held(files, id) { return Ok(()) }
    Err(format!("there is no surface “{id}”. There are: {}.", LIST.iter().map(|s| s.id.as_str()).chain(files.list("surfaces").iter().map(String::as_str)).collect::<Vec<_>>().join(", ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Held;
    #[test]
    fn a_surface_is_the_games_own_or_one_that_is_here() {
        assert!(built_in().len() >= 30 && built_in().iter().all(|s| s.across > 0.0 && s.colour.len() == 7));
        for s in built_in() { for p in PICTURES { assert!(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../surfaces")).join(&s.id).join(format!("{p}.jpg")).is_file(), "{} {p}", s.id) } }
        let game = Held([("surfaces/my-tiles/colour.png".to_owned(), vec![1])].into());
        assert!(check(&game, "my-tiles").is_ok() && check(&game, "old-brick").is_ok());
        assert_eq!(own(&game, "my-tiles", "colour").as_deref(), Some("surfaces/my-tiles/colour.png"));
        assert!(check(&Held([("surfaces/wet-slate/recipe.json".to_owned(), vec![1])].into()), "wet-slate").is_ok());
        let why = check(&game, "gold").expect_err("there is none");
        assert!(why.contains("old-brick") && why.contains("my-tiles"), "{why}");
    }
}
