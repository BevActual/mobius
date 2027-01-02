//! How someone can feel (moods.json): what their face does for it, by the usual names for the shapes of a face.
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::LazyLock;

#[derive(Clone, Debug, Deserialize)]
pub struct Mood { pub id: String, pub name: String, pub face: BTreeMap<String, f32> }
static LIST: LazyLock<Vec<Mood>> = LazyLock::new(|| serde_json::from_str(include_str!("../moods.json")).unwrap_or_default());
pub fn all() -> &'static [Mood] { &LIST }
/// Which of them it is, or what to write instead.
pub fn named(id: &str) -> Result<u8, String> {
    LIST.iter().position(|m| m.id == id).map(|n| n as u8).ok_or_else(|| format!("nobody can feel “{id}”. They can feel: {}.", LIST.iter().map(|m| m.id.as_str()).collect::<Vec<_>>().join(", ")))
}

#[cfg(test)]
mod tests {
    #[test]
    fn each_is_found_by_its_name() {
        assert!(super::all().len() > 5 && super::all()[0].face.is_empty(), "the first is calm");
        assert_eq!(super::named("glad"), Ok(1));
        assert!(super::named("peckish").expect_err("there is none").contains("surprised"));
    }
}
