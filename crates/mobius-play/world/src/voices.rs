//! Who says their lines aloud, and where the sound of each is kept. Mobius makes it on the computer, once for each line and
//! voice (the Play app asks, `play.voice` in the host); a game only plays it. The list is the app's as well (play-voices.ts).
use serde::Deserialize;
use std::sync::LazyLock;

/// A voice as a kind has it: `"voice": {"of": "walter", "like": "giant", "high": -2, "pace": 0.9}`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Voice {
    /// Whose it is, by its name in voices.json.
    pub of: String,
    /// What is done to it, by its name in voices.json.
    #[serde(default)]
    pub like: Option<String>,
    /// How much higher, in half tones, from -6 to 6.
    #[serde(default)]
    pub high: f64,
    /// How quick, from half to twice.
    #[serde(default = "one")]
    pub pace: f64,
}
fn one() -> f64 { 1.0 }

#[derive(Deserialize)]
pub struct Named { pub id: String, pub name: String, #[serde(default)] pub about: String, /** What the voice box is told for it. */ #[serde(default)] pub tune: serde_json::Map<String, serde_json::Value> }
#[derive(Deserialize, Default)]
pub struct List { pub voices: Vec<Named>, pub like: Vec<Named> }
pub static LIST: LazyLock<List> = LazyLock::new(|| serde_json::from_str(include_str!("../voices.json")).unwrap_or_default());

/// The longest line that is said, in letters.
pub const LONGEST: usize = 300;

impl Voice {
    /// What is wrong with it, if anything.
    pub fn wrong(&self) -> Option<String> {
        let all = |l: &[Named]| l.iter().map(|v| v.id.as_str()).collect::<Vec<_>>().join(", ");
        if !LIST.voices.iter().any(|v| v.id == self.of) { return Some(format!("there is no voice “{}”. There are: {}.", self.of, all(&LIST.voices))) }
        if let Some(like) = self.like.as_ref().filter(|l| !LIST.like.iter().any(|v| v.id == **l)) { return Some(format!("a voice is not like “{like}”. It can be like: {}.", all(&LIST.like))) }
        if !(-6.0..=6.0).contains(&self.high) { return Some("a voice’s “high” is from -6 to 6.".into()) }
        if !(0.5..=2.0).contains(&self.pace) { return Some("a voice’s “pace” is from 0.5 to 2.".into()) }
        None
    }
    /// The sound of one of its lines, by its path in the game: another voice or other words have another.
    pub fn file(&self, words: &str) -> String {
        let hundredths = |v: f64| (v * 100.0 + 0.5).floor() as i64;
        let (mut a, mut b) = (0x811c_9dc5_u32, 0x1505_u32);
        for c in format!("{}|{}|{}|{}|{words}", self.of, self.like.as_deref().unwrap_or_default(), hundredths(self.high), hundredths(self.pace)).bytes() {
            a = (a ^ u32::from(c)).wrapping_mul(0x0100_0193);
            b = b.wrapping_mul(33).wrapping_add(u32::from(c));
        }
        format!("voices/{a:08x}{b:08x}.ogg")
    }
    /// What Mobius's voice box is told for it.
    pub fn tune(&self) -> serde_json::Value {
        let mut tune = LIST.like.iter().find(|l| Some(&l.id) == self.like.as_ref()).map(|l| l.tune.clone()).unwrap_or_default();
        if self.high != 0.0 { tune.insert("pitch".into(), self.high.into()); }
        tune.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A start brings its voices with it, so that they are heard before one's own is set up. After a change of words or voice
    /// they are made again: open the game in Play, and take the new files over from `voices/`.
    #[test]
    fn what_is_said_in_a_start_has_its_sound() {
        use crate::files::{Do, Pack};
        for name in crate::starts::names() {
            let pack = Pack::read(&crate::starts::start(name).expect("a start")).expect("it reads");
            let mut lines: Vec<(usize, &str)> = pack.kinds.iter().enumerate().flat_map(|(k, kind)| kind.mind.iter().flat_map(move |m| m.says.iter().map(move |s| (k, s.as_str())))).collect();
            for d in pack.rules.iter().flat_map(|r| &r.does) { if let Do::Speaks { who, words } = d { lines.push((pack.kind(if who == "you" { &pack.game.play } else { who }).expect("named, not it"), words)) } }
            let wanted: std::collections::BTreeSet<String> = lines.iter().filter_map(|(k, words)| Some(pack.kinds[*k].voice.as_ref()?.file(words))).collect();
            assert_eq!(wanted, pack.voices, "{name}");
        }
    }
    #[test]
    fn a_line_has_a_sound_of_its_own_for_each_voice() {
        let v = Voice { of: "walter".into(), like: None, high: 0.0, pace: 1.0 };
        // The app works out the same one (play-voices.test.ts).
        assert_eq!(v.file("Hello there, it’s late"), "voices/f272c708505c866e.ogg");
        let other = Voice { like: Some("giant".into()), high: -1.5, pace: 0.85, ..v.clone() };
        assert_eq!(other.file("Hello there, it’s late"), "voices/a65664b8cec89230.ogg");
        assert_eq!(other.tune(), serde_json::json!({ "size": 0.8, "echo": 0.2, "pitch": -1.5 }));
        assert!(v.wrong().is_none() && other.wrong().is_none());
        assert!(Voice { of: "nobody".into(), ..v.clone() }.wrong().is_some_and(|w| w.contains("walter")));
        assert!(Voice { like: Some("cat".into()), ..v.clone() }.wrong().is_some() && Voice { pace: 3.0, ..v }.wrong().is_some());
    }
}
