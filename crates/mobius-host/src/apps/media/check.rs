//! Looks over Media's library (docs/agent/media.md): playlists with keys that are none, and what only Media writes.
//! What is in the person's own folders is not known here, so a key that reads as one is taken as it is.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;

pub fn after_change(c: &Changed) -> Option<String> {
    if c.path != "media/library.json" { return None; }
    let old = c.before.and_then(|t| serde_json::from_str::<Value>(t).ok());
    looked::json(c, "a media library", |lib| {
        let mut f = look(lib);
        // Said of what is there now and not of the library as it was.
        if let Some(old) = old.as_ref().filter(|old| *old != lib) {
            lost(old, lib, &mut f);
        }
        f
    })
}

/// The folder's number or `p`, then a path: `0/Music/a.mp3`, `p/A Show/1.mp3`.
fn is_key(key: &str) -> bool {
    key.split_once('/').is_some_and(|(first, rest)| !rest.is_empty() && (first == "p" || (!first.is_empty() && first.bytes().all(|b| b.is_ascii_digit()))))
}

fn look(lib: &Value) -> Found {
    let mut f = Found::default();
    let mut names: Vec<&str> = Vec::new();
    for p in list(lib, "playlists") {
        let name = words(p, "name");
        if name.is_empty() {
            f.wrong("A playlist has no name, so it is left out.");
            continue;
        }
        if names.contains(&name) {
            f.wrong(format!("There are two playlists called {}.", quoted(name)));
        }
        names.push(name);
        let bad: Vec<String> = list(p, "items").iter().filter(|k| !k.as_str().is_some_and(is_key)).map(|k| k.as_str().map_or_else(|| k.to_string(), quoted)).take(3).collect();
        if !bad.is_empty() {
            f.wrong(format!("The playlist {} has {}, which no file is called. Use the keys from the list you were given, such as 0/Music/a.mp3.", quoted(name), bad.join(", ")));
        }
        if list(p, "items").is_empty() {
            f.open(format!("The playlist {} is empty.", quoted(name)));
        }
    }
    for p in list(lib, "podcasts") {
        if !words(p, "feed").starts_with("http") {
            f.wrong(format!("The podcast {} has no feed address, so it is left out.", quoted(words(p, "title"))));
        }
    }
    f
}

/// What the person's own listening left there, and the playlists they made.
fn lost(old: &Value, now: &Value, f: &mut Found) {
    if old["places"].as_object().is_some_and(|was| was.iter().any(|(k, v)| now["places"].get(k) != Some(v))) {
        f.wrong("places was changed: it says where the person left each file. Put it back as it was.");
    }
    for (list_, field, one) in [("playlists", "name", "playlist"), ("podcasts", "feed", "podcast")] {
        for x in list(old, list_).iter().filter(|x| !list(now, list_).iter().any(|y| y[field] == x[field])) {
            f.open(format!("The {one} {} is no longer there. Put it back if you were not asked to take it out.", quoted(words(x, field))));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::{changed, example};
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes_and_what_is_lost_is_told() {
        let was = example(include_str!("../../../../../docs/agent/media.md"));
        assert_eq!(look(&was), Found::default());
        let mut now = was.clone();
        now["playlists"] = json!([{ "name": "Rain", "items": ["So What.mp3", "0/Music/a.mp3"] }]);
        now["places"] = json!({});
        let said = after_change(&changed("media/library.json", Some(&was.to_string()), &now.to_string())).unwrap();
        for part in ["has \"So What.mp3\", which no file is called", "places was changed", "playlist \"Long drive\" is no longer there"] {
            assert!(said.contains(part), "{part}\n{said}");
        }
    }
}
