//! Looks over a song (docs/agent/music.md): one the engine can't play, notes outside their clip or what was recorded,
//! and clips on top of each other. How the file is read is in apps/desktop/src/apps/music/song-format.ts. How it
//! sounds is for `audio.analyze`.

use crate::apps::{Changed, looked::{self, Found, list, n, quoted, words}};
use serde_json::Value;

const INSTRUMENTS: [&str; 14] = ["piano", "bass", "pad", "lead", "drums", "string", "mallet", "breath", "electric", "wavetable", "fm", "analog", "device", "recorded"];
const EFFECTS: [&str; 19] = ["eq", "compressor", "gate", "limiter", "saturator", "drumbuss", "autofilter", "chorus", "phaser", "beatrepeat", "pump", "beatshaper", "talkbox", "delay", "echo", "reverb", "device", "stack", "plugin"];
/// The keys each recorded instrument was recorded over (`RECORDED_KEYS`).
const RECORDED: [(&str, f64, f64); 10] = [("strings", 36.0, 88.0), ("violins", 55.0, 88.0), ("cellos", 36.0, 77.0), ("short-strings", 36.0, 79.0), ("brass", 29.0, 77.0), ("horns", 33.0, 77.0), ("trombones", 34.0, 67.0), ("tuba", 29.0, 62.0), ("piano", 21.0, 103.0), ("concert-drums", 36.0, 57.0)];

pub fn after_change(c: &Changed) -> Option<String> {
    if c.path.contains(" files/") { return None; }
    if let Err(why) = mobius_audio::song::Song::parse(c.now) {
        // What is wrong in the song's own words, where it can be told: "expected a sequence at column 30" helps nobody.
        let plain = serde_json::from_str::<Value>(c.now).map(|song| look(&song).wrong.into_iter().take(3).collect::<Vec<_>>().join(" ")).unwrap_or_default();
        let why = if plain.is_empty() { why } else { plain };
        return Some(looked::broken("a song", &format!("{why}.").replace("..", ".")));
    }
    looked::json(c, "a song", look)
}

fn look(song: &Value) -> Found {
    let mut f = Found::default();
    let bar = song["signature"].as_array().and_then(|s| Some(s.first()?.as_f64()? * 4.0 / s.get(1)?.as_f64()?)).unwrap_or(4.0);
    let end = song["bars"].as_f64().unwrap_or(8.0) * bar;
    let returns: Vec<&str> = list(song, "returns").iter().map(|r| words(r, "id")).collect();
    looked::ids(song, &[("tracks", "track"), ("returns", "return")], &mut f);
    for t in list(song, "tracks") {
        let name = words(t, "name");
        let who = format!("The track {}", quoted(if name.is_empty() { words(t, "id") } else { name }));
        let sound = t["instrument"].as_str().unwrap_or("piano");
        looked::one_of(t, "instrument", &INSTRUMENTS, &who, &mut f);
        looked::within(t, "volume", 0.0, 1.0, &who, &mut f);
        looked::within(t, "pan", -1.0, 1.0, &who, &mut f);
        for fx in list(t, "fx") {
            looked::one_of(fx, "kind", &EFFECTS, &format!("{who}: an effect's"), &mut f);
        }
        for to in t["sends"].as_object().into_iter().flatten().map(|(k, _)| k.as_str()).filter(|k| !returns.contains(k)) {
            f.wrong(format!("{who} sends to {}, and the song has no such return.", quoted(to)));
        }
        let keys = match sound {
            "recorded" => {
                let of = t["recorded"]["name"].as_str().unwrap_or("strings");
                let known = RECORDED.iter().find(|(k, ..)| *k == of);
                if known.is_none() {
                    f.wrong(format!("{who}: {} was not recorded; use {}.", quoted(of), looked::or(&RECORDED.map(|(k, ..)| k))));
                }
                known.map(|(k, lo, hi)| (*k, *lo, *hi))
            }
            "drums" if t["kind"].is_null() => Some(("drums", 36.0, 51.0)),
            _ => None,
        };
        for part in ["clips", "notes"] {
            looked::is_list(t, part, &format!("{who}: its"), &mut f);
        }
        let mut clips: Vec<(f64, f64, &str)> = Vec::new();
        for c in list(t, "clips") {
            looked::is_list(c, "notes", &format!("{who}: a clip's"), &mut f);
            let (Some(start), Some(length)) = (c["start"].as_f64(), c["length"].as_f64()) else {
                f.wrong(format!("{who}: a clip has no start and length in beats, so it is left out."));
                continue;
            };
            let id = words(c, "id");
            if start >= end {
                f.wrong(format!("{who}: the clip {id} starts at beat {}, after the song's end at {}. Give the song more bars, or move it.", n(start), n(end)));
            }
            if let Some(other) = clips.iter().find(|o| (o.0 + o.1).min(start + length) - o.0.max(start) > 0.01) {
                f.wrong(format!("{who}: the clips {} and {id} are on top of each other.", other.2));
            }
            clips.push((start, length, id));
            // A looped clip's notes are read from its loop, which may be longer than what is heard.
            let own = c["loop"]["end"].as_f64().unwrap_or(0.0).max(length + c["offset"].as_f64().unwrap_or(0.0));
            let out = list(c, "notes").iter().filter_map(|x| x["start"].as_f64()).filter(|s| *s >= own || *s < 0.0).count();
            if out > 0 {
                f.wrong(format!("{who}: {out} of the clip {id}'s notes start outside it, so they are left out. A note's start counts from its clip's own start, and the clip is {} beats long.", n(length)));
            }
        }
        if let Some((of, lo, hi)) = keys {
            let notes = list(t, "clips").iter().flat_map(|c| list(c, "notes")).chain(list(t, "notes"));
            let odd: std::collections::BTreeSet<i64> = notes.filter_map(|x| x["pitch"].as_f64()).filter(|p| *p < lo || *p > hi).map(|p| p as i64).collect();
            if !odd.is_empty() && t["pads"].is_null() {
                let said = format!("{who} has notes at {}, and {of} {} {} to {}.", odd.iter().take(4).map(i64::to_string).collect::<Vec<_>>().join(", "), if of == "drums" { "are at" } else { "was recorded over" }, n(lo), n(hi));
                if of == "drums" { f.wrong(said) } else { f.open(said) }
            }
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::changed;
    use serde_json::json;

    #[test]
    fn the_kinds_are_the_apps_own() {
        let ours = include_str!("../../../../../apps/desktop/src/apps/music/song-format.ts");
        let of = |name: &str| ours.split_once(&format!("export const {name}")).unwrap().1.split_once("= [").unwrap().1.split_once(']').unwrap().0.replace([' ', '\''], "");
        assert_eq!(of("INSTRUMENTS").split(',').collect::<Vec<_>>(), INSTRUMENTS);
        assert_eq!(of("EFFECT_KINDS").split(',').collect::<Vec<_>>(), EFFECTS[..16]);
        for (name, lo, hi) in RECORDED {
            assert!(ours.contains(&format!("{name}: {{ low: {lo}, high: {hi} }}")) || ours.contains(&format!("'{name}': {{ low: {lo}, high: {hi} }}")), "{name}");
        }
    }

    #[test]
    fn what_the_guide_shows_plays_and_passes() {
        let song = looked::tests::example(include_str!("../../../../../docs/agent/music.md"));
        assert_eq!(after_change(&changed("studio/A/B.json", None, &song.to_string())), None);
        assert!(song["key"].is_string() && mobius_audio::song::Song::parse(&song.to_string()).is_ok());
    }

    #[test]
    fn a_song_that_would_not_play_as_written_is_told() {
        let note = |pitch: u32, start: f64| json!({ "pitch": pitch, "start": start, "length": 1, "velocity": 0.8 });
        let song = json!({ "version": 2, "tempo": 120, "bars": 4, "tracks": [
            { "id": "t1", "name": "Beat", "instrument": "drums", "clips": [{ "id": "c1", "start": 0, "length": 8, "notes": [note(36, 0.0), note(60, 1.0)] }, { "id": "c2", "start": 4, "length": 4, "notes": [note(38, 5.0)] }] },
            { "id": "t2", "name": "Horns", "instrument": "recorded", "recorded": { "name": "horns" }, "sends": { "r1": 0.3 }, "clips": [{ "id": "c3", "start": 16, "length": 4, "notes": [note(90, 0.0)] }], "fx": [{ "kind": "flanger" }] },
        ] });
        let found = look(&song);
        let all = found.wrong.join("\n");
        for part in ["clips c1 and c2 are on top", "1 of the clip c2's notes start outside it", "notes at 60, and drums are at 36 to 51", "sends to \"r1\"", "c3 starts at beat 16, after the song's end at 16", "kind can't be \"flanger\""] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        assert!(found.open[0].contains("horns was recorded over 33 to 77"), "{found:?}");
        let odd = json!({ "version": 2, "tempo": 96, "bars": 8, "tracks": { "drums": { "clips": [] } } }).to_string();
        let said = after_change(&changed("studio/A/B.json", None, &odd)).unwrap();
        assert!(said.contains("can't be opened as a song. The file's tracks must be a list, [ … ], and it is an object"), "{said}");
        let odd = look(&json!({ "tempo": 96, "bars": 8, "tracks": [{ "id": "t1", "name": "Bass", "clips": { "a": 1 } }] }));
        assert_eq!(odd.wrong, ["The track \"Bass\": its clips must be a list, [ … ], and it is an object, so none of it is there."]);
        assert!(after_change(&changed("studio/A/B.json", None, "{\"tempo\": 9000, \"bars\": 4}")).unwrap().contains("can't be opened as a song"));
    }
}
