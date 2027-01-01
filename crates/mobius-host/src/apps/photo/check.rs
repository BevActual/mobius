//! Looks over a photo's edits (docs/agent/photo.md): amounts Photo does not have or that go past their ends, areas it
//! does not know, and pictures placed on it that are not in the album. How the file is read is in
//! apps/desktop/src/apps/photo/photo-edit.ts.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;

pub const AMOUNTS: [&str; 15] = ["exposure", "highlights", "shadows", "contrast", "saturation", "warmth", "tint", "texture", "clarity", "dehaze", "sharpen", "noise", "colorNoise", "vignette", "grain"];
const ONE_WAY: [&str; 4] = ["grain", "sharpen", "noise", "colorNoise"];
/// What an adjustment holds beside its amounts.
const BESIDE: [&str; 8] = ["id", "name", "area", "hidden", "mix", "curve", "grade", "why"];
const AREAS: [&str; 6] = ["below", "above", "ellipse", "brush", "subject", "sky"];
const BANDS: [&str; 8] = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"];
const BLENDS: [&str; 9] = ["normal", "multiply", "screen", "overlay", "soft-light", "darken", "lighten", "color", "luminosity"];

pub fn after_change(c: &Changed) -> Option<String> {
    let album = c.root.join(c.path.rsplit_once('/').map_or("", |(dir, _)| dir));
    // The person's own filters are looks, not edits.
    if c.path.contains("/.presets/") { return None; }
    looked::json(c, "a photo's edits", |e| look(e, &|name| album.join(name).is_file()))
}

fn look(edits: &Value, exists: &dyn Fn(&str) -> bool) -> Found {
    let mut f = Found::default();
    for (i, a) in list(edits, "adjustments").iter().enumerate() {
        let name = words(a, "name");
        let who = if name.is_empty() { format!("The {} adjustment", looked::nth(i)) } else { format!("The adjustment {}", quoted(name)) };
        for (k, v) in a.as_object().into_iter().flatten() {
            if AMOUNTS.contains(&k.as_str()) {
                looked::within(a, k, if ONE_WAY.contains(&k.as_str()) { 0.0 } else { -100.0 }, 100.0, &who, &mut f);
            } else if !BESIDE.contains(&k.as_str()) && !v.is_null() {
                f.wrong(format!("{who}: Photo has no amount called {k}, so it does nothing. The amounts are {}.", looked::or(&AMOUNTS)));
            }
        }
        if let Some(area) = a.get("area").filter(|x| x.is_object()) {
            looked::one_of(area, "kind", &AREAS, &format!("{who}: its area"), &mut f);
            for k in ["at", "soft", "cx", "cy"] {
                looked::within(area, k, 0.0, 1.0, &format!("{who}: its area"), &mut f);
            }
        }
        for (band, shift) in a["mix"].as_object().into_iter().flatten() {
            if !BANDS.contains(&band.as_str()) {
                f.wrong(format!("{who}: mix has no colour {band}; use {}.", looked::or(&BANDS)));
            }
            for k in ["h", "s", "l"] {
                looked::within(shift, k, -100.0, 100.0, &format!("{who}: {band} in mix"), &mut f);
            }
        }
    }
    let g = &edits["geometry"];
    looked::within(g, "straighten", -45.0, 45.0, "geometry", &mut f);
    let crop = |k: &str, d: f64| g["crop"][k].as_f64().unwrap_or(d);
    if g["crop"].is_object() && (crop("x", 0.0) + crop("w", 1.0) > 1.001 || crop("y", 0.0) + crop("h", 1.0) > 1.001 || crop("x", 0.0) < 0.0 || crop("y", 0.0) < 0.0) {
        f.wrong("The crop reaches past the photo: x + w and y + h are at most 1, measured as shares of the photo.");
    }
    for p in list(edits, "images") {
        let (file, who) = (words(p, "file"), format!("The picture {}", quoted(words(p, "name"))));
        if !exists(file) {
            f.wrong(format!("{who} is {}, which is not in this album.", quoted(file)));
        }
        looked::one_of(p, "blend", &BLENDS, &who, &mut f);
        looked::within(p, "opacity", 0.0, 1.0, &who, &mut f);
        if [("x", 0.5), ("y", 0.5)].iter().any(|(k, d)| !(-0.2..=1.2).contains(&p[*k].as_f64().unwrap_or(*d))) {
            f.wrong(format!("{who} sits off the photo: x and y are 0 to 1."));
        }
    }
    looked::one_of(edits, "label", &["red", "yellow", "green", "blue", "purple"], "The photo", &mut f);
    looked::one_of(edits, "flag", &["pick", "reject"], "The photo", &mut f);
    looked::within(edits, "rating", 0.0, 5.0, "The photo", &mut f);
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    #[test]
    fn the_amounts_are_the_apps_own() {
        let ours = include_str!("../../../../../apps/desktop/src/apps/photo/photo-edit.ts");
        for (name, all) in [("AMOUNTS", &AMOUNTS[..]), ("BANDS", &BANDS[..]), ("BLENDS", &BLENDS[..])] {
            let list = ours.split_once(&format!("export const {name} = [")).unwrap().1.split_once(']').unwrap().0.replace([' ', '\''], "");
            assert_eq!(list.split(',').collect::<Vec<_>>(), all, "{name}");
        }
    }

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/photo.md")), &|_| true), Found::default());
    }

    #[test]
    fn what_would_do_nothing_is_told() {
        let edits = json!({ "adjustments": [{ "id": "a1", "name": "Pop", "brightness": 20, "grain": -5, "warmth": 140, "area": { "kind": "left", "at": 2 }, "mix": { "teal": { "s": 10 } } }],
            "geometry": { "crop": { "x": 0.5, "y": 0, "w": 0.8, "h": 1 } }, "images": [{ "name": "Title", "file": "title.png", "x": 4 }], "label": "pink" });
        let all = look(&edits, &|_| false).wrong.join("\n");
        for part in ["no amount called brightness", "grain is -5, and can be 0 to 100", "warmth is 140", "kind can't be \"left\"", "at is 2", "no colour teal", "crop reaches past", "\"title.png\", which is not in this album", "sits off the photo", "label can't be \"pink\""] {
            assert!(all.contains(part), "{part}\n{all}");
        }
    }
}
