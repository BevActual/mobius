//! Looks over a film's cut (docs/agent/video.md): clips that are not in the project, parts past a clip's end, and
//! settings the app would leave out. How the file is read is in apps/desktop/src/common/media/cut-format.ts.

use crate::apps::{Changed, looked::{self, Found, list, n, quoted, words}};
use mobius_workspace::video::{CUT, Video, duration_ms, picture_type};
use serde_json::Value;

/// How long a clip is, when it is there: in seconds, or unknown.
type Long<'a> = &'a dyn Fn(&str) -> Option<Option<f64>>;

pub fn after_change(c: &Changed) -> Option<String> {
    let (project, file) = c.path.strip_prefix("video/")?.split_once('/')?;
    if file != CUT { return None; }
    let video = Video::new(c.root);
    looked::json(c, "a film's cut", |cut| look(cut, &|clip| video.clip_path(project, clip).ok().map(|p| duration_ms(&p).map(|ms| ms as f64 / 1000.0))))
}

fn is_colour(v: &str) -> bool {
    v.len() == 7 && v.starts_with('#') && v[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

/// The part of a clip something plays: there, the right way round, and within the clip.
fn part(x: &Value, who: &str, long: Long, f: &mut Found) -> f64 {
    let clip = words(x, "clip");
    let from = x["in"].as_f64().unwrap_or(0.0);
    let to = x["out"].as_f64().unwrap_or(from + 3.0);
    if to <= from {
        f.wrong(format!("{who}: out is {} and in is {}; out has to come after in.", n(to), n(from)));
    }
    if clip.starts_with("@paint/") { return (to - from).max(0.0); }
    match long(clip) {
        // A picture shows for as long as it is asked to, and is a shot: nothing plays it as a sound or over one.
        Some(_) if picture_type(clip).is_some() => {
            if !who.starts_with("Shot ") {
                f.wrong(format!("{who} plays {clip}, which is a picture; a picture can only be a shot."));
            }
        }
        None => f.wrong(format!("{who} plays {}, which is not in the project. video.clips lists what is.", quoted(clip))),
        Some(Some(s)) if to > s + 0.1 && x["loop"] != true => f.wrong(format!("{who} plays {clip} to {} s, and the clip is {} s long.", n(to), n((s * 100.0).floor() / 100.0))),
        _ => {}
    }
    (to - from).max(0.0)
}

fn look(cut: &Value, long: Long) -> Found {
    let mut f = Found::default();
    if !cut["shots"].is_array() {
        f.wrong("There is no shots list, so the film is empty.");
        return f;
    }
    for (name, one) in [("shots", "shot"), ("sounds", "sound"), ("overlays", "overlay")] {
        looked::ids(cut, &[(name, one)], &mut f);
    }
    let mut film = 0.0;
    for (i, s) in list(cut, "shots").iter().enumerate() {
        let who = format!("Shot {}", words(s, "id"));
        let mut long_ = if s.get("card").is_some() {
            if !is_colour(words(s, "card")) {
                f.wrong(format!("{who}: card is {}, and has to be a colour such as #1d2b53.", s["card"]));
            }
            let t = s["out"].as_f64().unwrap_or(3.0) - s["in"].as_f64().unwrap_or(0.0);
            if !(0.5..=30.0).contains(&t) {
                f.wrong(format!("{who} is a card of {} s, and can be 0.5 to 30.", n(t)));
            }
            t.clamp(0.5, 30.0)
        } else {
            part(s, &who, long, &mut f)
        };
        for (field, lo, hi) in [("speed", 0.25, 4.0), ("volume", 0.0, 1.0), ("fadeIn", 0.0, 5.0), ("fadeOut", 0.0, 5.0), ("dissolve", 0.0, 2.0)] {
            looked::within(s, field, lo, hi, &who, &mut f);
        }
        for k in ["brightness", "contrast", "saturation"] {
            looked::within(&s["adjust"], k, 0.0, 200.0, &format!("{who}: adjust"), &mut f);
        }
        for (field, of) in [
            ("titleAt", &["top", "middle", "bottom"][..]), ("titleSize", &["s", "m", "l"]), ("titleStyle", &["cinema", "story", "name", "poster", "outline", "glow"]),
            ("titleIn", &["fade", "rise", "spread", "focus", "type"]), ("look", &["bw", "warm", "cool", "vivid", "faded"]), ("move", &["in", "out", "left", "right"]),
            ("between", &["wipe", "push", "zoom", "iris", "blur", "light", "white", "black"]),
        ] {
            looked::one_of(s, field, of, &who, &mut f);
        }
        long_ /= s["speed"].as_f64().unwrap_or(1.0).clamp(0.25, 4.0);
        let dissolve = s["dissolve"].as_f64().unwrap_or(0.0);
        if dissolve > 0.0 && i == 0 {
            f.wrong(format!("{who} is the first, so there is nothing for it to dissolve from."));
        } else if dissolve > long_ {
            f.wrong(format!("{who} lasts {} s, less than its dissolve of {} s.", n(long_), n(dissolve)));
        }
        let (from, to) = (s["in"].as_f64().unwrap_or(0.0), s["out"].as_f64().unwrap_or(f64::INFINITY));
        let at: Vec<f64> = list(s, "points").iter().filter_map(|p| p["at"].as_f64()).collect();
        if at.iter().any(|t| *t < from - 0.01 || *t > to + 0.01) {
            f.wrong(format!("{who}: its points are in the clip's seconds, from {} to {}; one is outside.", n(from), n(to)));
        } else if at.windows(2).any(|w| w[1] < w[0]) {
            f.wrong(format!("{who}: its points are not in the order of their times."));
        }
        film += long_;
    }
    if let Some(m) = cut.get("music").filter(|m| m.is_object()) {
        let clip = words(m, "clip");
        if long(clip).is_none() {
            f.wrong(format!("The music is {}, which is not in the project.", quoted(clip)));
        }
        looked::within(m, "volume", 0.0, 1.0, "The music", &mut f);
    }
    for (name, one) in [("sounds", "Sound"), ("overlays", "Overlay")] {
        for x in list(cut, name) {
            let who = format!("{one} {}", words(x, "id"));
            part(x, &who, long, &mut f);
            let at = x["at"].as_f64().unwrap_or(0.0);
            if at >= film {
                f.wrong(format!("{who} starts at {} s, and the film ends at {} s, so it is never {}.", n(at), n((film * 100.0).round() / 100.0), if name == "sounds" { "heard" } else { "seen" }));
            }
            looked::within(x, "volume", 0.0, 1.0, &who, &mut f);
            looked::one_of(x, "place", &["full", "tl", "tr", "bl", "br"], &who, &mut f);
        }
    }
    looked::one_of(cut, "shape", &["16:9", "9:16", "1:1"], "The film", &mut f);
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/video.md")), &|_| Some(Some(30.0))), Found::default());
    }

    #[test]
    fn a_cut_that_would_not_play_as_written_is_told() {
        let cut = json!({ "shots": [
            { "id": "s1", "clip": "a.mp4", "in": 0, "out": 12, "dissolve": 1, "look": "sepia" },
            { "id": "s2", "clip": "b.mp4", "in": 4, "out": 2 },
            { "id": "s3", "card": "navy", "out": 60 },
            { "id": "s4", "clip": "a.mp4", "in": 1, "out": 3, "speed": 9, "points": [{ "at": 8, "zoom": 2 }] },
            { "id": "s5", "clip": "logo.png", "in": 0, "out": 90 },
        ], "overlays": [{ "id": "v1", "clip": "logo.png", "at": 0, "in": 0, "out": 2 }], "music": { "clip": "song.mp3" }, "sounds": [{ "id": "a1", "clip": "a.mp4", "at": 500, "in": 0, "out": 2 }], "shape": "4:3" });
        let all = look(&cut, &|c| match c { "a.mp4" => Some(Some(10.0)), "logo.png" => Some(None), _ => None }).wrong.join("\n");
        for part in ["a.mp4 to 12 s, and the clip is 10 s long", "nothing for it to dissolve from", "look can't be \"sepia\"", "out is 2 and in is 4", "\"b.mp4\", which is not in the project", "card is \"navy\"", "card of 60 s", "speed is 9", "one is outside", "music is \"song.mp3\"", "never heard", "shape can't be \"4:3\"", "Overlay v1 plays logo.png, which is a picture"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        assert!(!all.contains("s5"), "a picture is a shot for as long as it is asked to be\n{all}");
    }
}
