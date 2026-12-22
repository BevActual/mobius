//! A voice from a description: "a calm man, deep and a bit husky" picks the base voice for Mobius's voice
//! (the Studio voice, or one of `NANO_VOICES`) and sets the voice box (`speakTune`) and speed. Words, not a model: it
//! answers at once, offline, and the same description always makes the same voice. The agent can go further with
//! the same settings; this is what Settings' "Describe a voice" uses.

use crate::voice_local::{BaseVoice, NANO_VOICE, NANO_VOICES};
use serde_json::{Map, Value, json};

/// A word that sets a knob: the words, the knob, and how far (scaled by "a bit" or "very" before it).
const KNOBS: &[(&[&str], &str, f64)] = &[
    (&["deep", "low", "lower", "bass", "baritone"], "pitch", -2.5),
    (&["high", "higher", "squeaky"], "pitch", 2.5),
    (&["husky", "raspy", "breathy", "airy", "smoky", "gravelly"], "breath", 0.45),
    (&["warm", "warmer", "rich", "mellow"], "warmth", 0.5),
    (&["bright", "crisp", "sharp", "clear"], "warmth", -0.4),
    (&["monotone", "flat", "deadpan", "robotic"], "range", -0.7),
    (&["animated", "expressive", "melodic", "sing-song", "dramatic"], "range", 0.5),
    (&["lively", "energetic", "upbeat", "bubbly", "playful"], "expressive", 0.75),
    (&["steady", "even", "measured", "controlled"], "expressive", 0.2),
    (&["unhurried", "relaxed", "thoughtful", "laid-back"], "pauses", 0.5),
    (&["snappy", "brisk", "punchy"], "pauses", -0.5),
    (&["radio", "broadcast", "announcer", "podcast", "newsreader", "presenter"], "presence", 0.7),
    (&["big", "large", "older", "mature", "elderly", "grand"], "size", 0.4),
    (&["small", "young", "younger", "youthful", "little", "child-like"], "size", -0.4),
    (&["distant", "echoey", "hall", "room", "roomy"], "room", 0.45),
];

/// Characters: the words, the base voice they start from, and the voice box they set. Nobody's own voice: each is a kind
/// of voice, and the person can turn every knob from there.
const CHARACTERS: &[(&[&str], &str, &[(&str, f64)])] = &[
    (&["villain", "masked", "warlord", "overlord", "vader", "darth"], "victor", &[("pitch", -4.0), ("layers", 0.35), ("mask", 0.7), ("breathing", 0.7), ("echo", 0.15)]),
    (&["robot", "android", "cyborg", "machine"], "victor", &[("robot", 0.9)]),
    (&["computer", "ai"], "claire", &[("robot", 0.3), ("range", -0.6), ("room", 0.2)]),
    (&["demon", "devil", "monster", "beast"], "hank", &[("pitch", -5.0), ("layers", 1.0), ("echo", 0.35)]),
    (&["giant", "ogre", "troll"], "hank", &[("pitch", -5.0), ("size", 0.8), ("echo", 0.2)]),
    (&["ghost", "spirit", "phantom"], "luna", &[("breath", 0.7), ("echo", 0.9)]),
    (&["wizard", "sorcerer", "mage"], "walter", &[("pitch", -1.0), ("echo", 0.3)]),
    (&["goblin", "gremlin", "imp"], "toby", &[("pitch", 4.0), ("size", -0.7), ("breath", 0.3)]),
    (&["fairy", "pixie", "elf", "sprite"], "pip", &[("pitch", 2.0), ("size", -0.4), ("echo", 0.2)]),
    (&["pilot", "captain", "astronaut", "walkie-talkie", "dispatcher"], "miles", &[("radio", 0.9)]),
];

/// Words for a mood of the Studio voice's delivery.
const MOODS: &[(&[&str], &str)] = &[
    (&["calm", "gentle", "soothing", "soft", "quiet", "peaceful", "relaxed"], "calm"),
    (&["excited", "enthusiastic", "cheerful", "happy", "joyful", "energetic", "upbeat"], "excited"),
    (&["friendly", "kind", "welcoming", "smiling", "approachable", "warm-hearted"], "friendly"),
    (&["serious", "firm", "authoritative", "stern", "commanding", "formal", "professional"], "serious"),
];

const WOMAN: &[&str] = &["woman", "female", "girl", "lady", "she", "her", "feminine"];
const MAN: &[&str] = &["man", "male", "guy", "boy", "gentleman", "he", "him", "masculine"];
/// Accents asked for that Mobius's voice can't speak: it sounds American whichever voice it starts from, so the answer
/// says so. Kokoro's British voices do speak British English.
const BRITISH: &[&str] = &["british", "english", "uk", "london", "posh", "england", "londoner", "cockney"];
const ACCENTS: &[&str] = &["accent", "scottish", "irish", "welsh", "australian", "indian", "french", "german", "italian", "spanish", "southern", "scotland", "ireland", "australia"];
const AMERICAN: &[&str] = &["american", "us", "usa", "states", "california"];

/// The character effects a description asks for, for a voice newly made from it (`DeviceVoice::make_voice`). The voice
/// already has the pitch, pace and manner described; a mask, a radio or a hall is added as it speaks.
#[must_use]
pub fn effects(description: &str) -> Value {
    let mut tune = design(description)["speakTune"].take();
    if let Some(tune) = tune.as_object_mut() {
        tune.retain(|knob, _| ["layers", "mask", "breathing", "robot", "radio", "echo"].contains(&knob.as_str()));
    }
    tune
}

/// The voice described: `speakVoice` (Mobius's own, or `nano:<base voice>`), `speakTune`, `speakSpeed` when it was
/// asked for, and a line saying what was chosen.
#[must_use]
pub fn design(description: &str) -> Value {
    let lower = description.to_lowercase();
    let words: Vec<&str> = lower.split(|c: char| !(c.is_alphanumeric() || c == '-')).filter(|w| !w.is_empty()).collect();
    let has = |set: &[&str]| words.iter().any(|w| set.contains(w));
    let (woman, man, british, american) = (has(WOMAN), has(MAN), has(BRITISH), has(AMERICAN));
    let mut tune = Map::new();
    let character = CHARACTERS.iter().find(|(set, ..)| has(set));
    for (knob, by) in character.map_or(&[][..], |c| c.2) {
        tune.insert((*knob).to_owned(), json!(by));
    }
    let mut said = Vec::new();
    for (n, word) in words.iter().enumerate() {
        // "a bit husky", "slightly deep": half; "very deep", "really husky": half again as much.
        let before = |back: usize| n.checked_sub(back).and_then(|i| words.get(i)).copied().unwrap_or("");
        let scale = if ["bit", "slightly", "little", "somewhat"].contains(&before(1)) && word != &"little" {
            0.5
        } else if ["very", "really", "extremely", "super"].contains(&before(1)) {
            1.5
        } else {
            1.0
        };
        if let Some((_, knob, by)) = KNOBS.iter().find(|(set, ..)| set.contains(word)) {
            if !tune.contains_key(*knob) {
                let range = if *knob == "pitch" { 6.0 } else { 1.0 };
                let low = if ["breath", "room", "presence", "expressive"].contains(knob) { 0.0 } else { -range };
                tune.insert((*knob).to_owned(), json!(((by * scale * 100.0).round() / 100.0).clamp(low, range)));
                said.push(format!("{knob} {}", word));
            }
        }
        if let Some((_, mood)) = MOODS.iter().find(|(set, _)| set.contains(word))
            && !tune.contains_key("mood")
        {
            tune.insert("mood".to_owned(), json!(mood));
        }
    }
    let speed = if has(&["fast", "quick", "quickly", "rapid"]) {
        Some(1.15)
    } else if has(&["slow", "slowly", "leisurely"]) {
        Some(0.88)
    } else {
        None
    };
    // The base voice: one made for the character asked for ("storyteller", "butler"); else, for a man, the voice that
    // best fits the traits named; else the Studio voice.
    let traits = |v: &BaseVoice| v.traits.split(' ').filter(|t| words.contains(t)).count();
    let fits = |v: &&BaseVoice| if woman { v.woman } else { !man || !v.woman };
    let base = NANO_VOICES.iter().filter(fits).filter(|v| man && !woman || v.designed && traits(v) > 0).max_by_key(|v| traits(v));
    let base = character.and_then(|c| NANO_VOICES.iter().filter(fits).find(|v| v.id == c.1)).or(base);
    let (voice, name) = base.map_or_else(|| (NANO_VOICE.to_owned(), "Mobius's Studio voice".to_owned()), |v| (format!("nano:{}", v.id), format!("{} ({})", v.label, if v.woman { "woman" } else { "man" })));
    let mut summary = format!("Starting from {name}");
    if let Some((set, ..)) = character {
        summary.push_str(&format!(", as a {}", set[0]));
    }
    if let Some(mood) = tune.get("mood").and_then(Value::as_str) {
        summary.push_str(&format!(", {mood}"));
    }
    if !said.is_empty() {
        summary.push_str(&format!(", with {}", said.iter().map(|s| s.split(' ').nth(1).unwrap_or("")).collect::<Vec<_>>().join(", ")));
    }
    summary.push('.');
    if british {
        summary.push_str(" It can't speak with a British accent yet; Kokoro's Emma, Isabella, George and Fable do.");
    } else if has(ACCENTS) && !american {
        summary.push_str(" It can't speak with that accent yet.");
    }
    let mut out = json!({ "ok": true, "speakVoice": voice, "speakTune": Value::Object(tune), "summary": summary });
    if let Some(speed) = speed {
        out["speakSpeed"] = json!(speed);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_voice_takes_only_the_effects_of_its_description() {
        assert_eq!(effects("a masked villain, very deep"), json!({ "layers": 0.35, "mask": 0.7, "breathing": 0.7, "echo": 0.15 }));
        assert_eq!(effects("a calm, deep man"), json!({}));
    }

    #[test]
    fn a_description_picks_the_base_voice_and_the_knobs() {
        let d = design("A calm British man, very deep and a bit husky");
        assert_eq!(d["speakVoice"], "nano:bm_lewis", "deep and calm, as Lewis is: {d}");
        assert_eq!(d["speakTune"], json!({ "pitch": -3.75, "breath": 0.23, "mood": "calm" }), "{d}");
        assert!(d["summary"].as_str().unwrap_or("").starts_with("Starting from Lewis (man), calm"), "{d}");
        assert!(d["summary"].as_str().unwrap_or("").contains("can't speak with a British accent yet"), "{d}");
        assert!(design("a cheerful Irish man")["summary"].as_str().unwrap_or("").ends_with("can't speak with that accent yet."));
        let w = design("friendly, lively woman with a warm radio voice, speaking fast");
        assert_eq!(w["speakVoice"], NANO_VOICE, "a woman with no accent asked is the Studio voice: {w}");
        assert_eq!(w["speakTune"]["mood"], "friendly");
        assert_eq!(w["speakTune"]["presence"], 0.7);
        assert_eq!(w["speakTune"]["expressive"], 0.75);
        assert_eq!(w["speakSpeed"], 1.15);
        let a = design("young American man, lively");
        assert_eq!(a["speakVoice"], "nano:am_puck", "{a}");
        assert_eq!(a["speakTune"]["size"], -0.4);
        assert!(!a["summary"].as_str().unwrap_or("").contains("accent"), "{a}");
    }

    #[test]
    fn a_character_asked_for_is_the_voice_made_for_it() {
        for (asked, voice) in [("an old storyteller", "walter"), ("a documentary narrator", "victor"), ("a posh butler", "edmund"), ("a news anchor", "claire"), ("a kind grandmother", "rose"), ("an encouraging coach", "marcus")] {
            assert_eq!(design(asked)["speakVoice"], format!("nano:{voice}"), "{asked}");
        }
        assert_eq!(design("a woman who coaches")["speakVoice"], NANO_VOICE);
        assert_eq!(design("a woman, a storyteller")["speakVoice"], NANO_VOICE, "no woman storyteller, so not a man's voice");
    }

    #[test]
    fn a_kind_of_character_sets_the_effects_too() {
        let v = design("a masked villain, like Darth Vader");
        assert_eq!((&v["speakVoice"], &v["speakTune"]["mask"], &v["speakTune"]["breathing"]), (&json!("nano:victor"), &json!(0.7), &json!(0.7)), "{v}");
        assert_eq!(design("an old robot")["speakTune"]["robot"], 0.9);
        for (words, voice, _) in CHARACTERS {
            assert!(NANO_VOICES.iter().any(|v| v.id == *voice), "{words:?} starts from a voice there is");
        }
    }

    #[test]
    fn nothing_recognised_leaves_the_studio_voice_as_it_is() {
        let d = design("something nice");
        assert_eq!(d["speakVoice"], NANO_VOICE);
        assert_eq!(d["speakTune"], json!({}));
        assert!(d.get("speakSpeed").is_none());
    }
}
