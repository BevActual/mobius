//! The photographed skies the engine brings with it (skies/README.md): what a game's sky can be `real` as.
use crate::files::{Sky, Sun};
use serde::Deserialize;
use std::sync::LazyLock;

/// One of them, with where its sun stood, how bright that shone, and the colours it is painted with until its picture is there.
#[derive(Clone, Debug, Deserialize)]
pub struct RealSky { pub id: String, pub name: String, pub group: String, pub sun: Sun, pub top: String, pub middle: String, pub horizon: String, pub below: String, /** How far one sees in its air, in metres. */ pub clear: f64 }
static LIST: LazyLock<Vec<RealSky>> = LazyLock::new(|| serde_json::from_str(include_str!("../../skies/skies.json")).unwrap_or_default());
pub fn all() -> &'static [RealSky] { &LIST }
pub fn named(id: &str) -> Option<&'static RealSky> { LIST.iter().find(|s| s.id == id) }
/// What a game's sky is where it says no more than which of them it is.
pub fn sky(id: &str) -> Option<Sky> {
    named(id).map(|s| Sky { real: Some(s.id.clone()), made: None, top: s.top.clone(), middle: s.middle.clone(), horizon: s.horizon.clone(), below: s.below.clone(), strength: 1.0, sun: s.sun.clone(), clear: s.clear, bounces: true })
}
pub fn check(sky: &Sky) -> Result<(), String> {
    if let Some(made) = &sky.made {
        if sky.real.is_some() { return Err("a sky is `real` or `made`, not both".into()) }
        made.check()?;
    }
    let Some(id) = sky.real.as_deref().filter(|id| named(id).is_none()) else { return Ok(()) };
    Err(format!("there is no real sky “{id}”. There are: {}.", LIST.iter().map(|s| s.id.as_str()).collect::<Vec<_>>().join(", ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_sky_is_as_its_picture_unless_the_game_says_otherwise() {
        assert!(all().len() >= 11);
        for s in all() { assert!(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../skies")).join(format!("{}.jpg", s.id)).is_file(), "{}", s.id) }
        let read = |json: &str| serde_json::from_str::<Sky>(json).expect("a sky");
        let (day, moved) = (read(r#"{"real":"clear-day"}"#), read(r#"{"real":"clear-day","sun":{"height":12},"clear":90}"#));
        assert_eq!(Some(&day), sky("clear-day").as_ref());
        assert_eq!((moved.sun.height, moved.clear, moved.sun.from, &moved.top), (12.0, 90.0, day.sun.from, &day.top));
        assert_eq!(read("{}"), Sky::default());
        assert!(check(&day).is_ok() && check(&read(r#"{"real":"mars"}"#)).expect_err("none").contains("clear-day"));
        assert!(serde_json::from_str::<Sky>(r#"{"reel":"clear-day"}"#).is_err());
    }
}
