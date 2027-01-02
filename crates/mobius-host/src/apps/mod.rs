//! Each app's own part of the engine, in a folder named as its folder in apps/desktop/src/apps.

pub mod again;
pub mod cad;
pub mod calendar;
pub mod circuits;
pub mod contacts;
pub mod design;
pub mod docs;
pub mod files;
pub mod forms;
pub mod health;
pub mod lab;
pub mod looked;
pub mod made;
pub mod maps;
pub mod media;
pub mod messages;
pub mod money;
pub mod music;
pub mod notebook;
pub mod notes;
pub mod paint;
pub mod passwords;
pub mod photo;
pub mod play;
pub mod rooms;
pub mod sheets;
pub mod store;
pub mod tasks;
pub mod three_d;
pub mod video;
pub mod whiteboard;

// The large ones are crates of their own.
pub use mobius_browser as browser;
pub use mobius_code as code;
pub use mobius_database as database;
pub use mobius_mail as mail;

use mobius_workspace::look;

/// A file Mobius changed: where it is in the workspace, what it said before (when there was one) and what it says now.
pub struct Changed<'a> {
    pub root: &'a std::path::Path,
    pub path: &'a str,
    pub before: Option<&'a str>,
    pub now: &'a str,
}

/// Looks at a change and says what it left wrong.
type Check = fn(&Changed) -> Option<String>;

/// The check behind a tool a card says runs by itself.
fn check_of(tool: &str) -> Option<Check> {
    match tool {
        circuits::circuit_tools::CHECK => Some(|c| circuits::circuit_tools::after_change(c.before, c.now)),
        play::CHECK => Some(play::after_change),
        cad::cad_tools::CHECK => Some(cad::cad_tools::after_change),
        three_d::scene_tools::CHECK => Some(three_d::scene_tools::after_change),
        video::motion_tools::CHECK => Some(video::motion_tools::after_change),
        docs::publish_tools::CHECK => Some(docs::publish_tools::after_change),
        "board.check" => Some(whiteboard::check::after_change),
        "cards.check" => Some(notes::cards_check::after_change),
        "forms.check" => Some(forms::check::after_change),
        "media.check" => Some(media::check::after_change),
        "money.check" => Some(money::check::after_change),
        "notebook.check" => Some(notebook::check::after_change),
        "photos.check" => Some(photo::check::after_change),
        "rooms.check" => Some(rooms::check::after_change),
        "skills.check" => Some(store::check::after_change),
        "songs.check" => Some(music::song_check::after_change),
        "type.check" => Some(design::type_check::after_change),
        "video.check" => Some(video::cut_check::after_change),
        "look.check" => Some(|c| look::after_change(c.root, c.path, c.before, look::text::shared())),
        _ => None,
    }
}

/// The checks that look at the file at `path` by themselves after `tool` changed it, from the apps' cards.
pub fn checks_after(tool: &str, path: &str) -> Vec<Check> {
    // To measure what the checks are worth (scripts/task-speed), in a test copy only.
    if std::env::var_os("MOBIUS_TEST").is_some() && std::env::var_os("MOBIUS_TEST_NO_CHECKS").is_some() {
        return Vec::new();
    }
    let ends = mobius_apps::things().find(|t| t.holds(path)).is_some_and(|t| t.ends.is_empty() || t.ends.iter().any(|e| path.ends_with(e.as_str())));
    if !ends {
        return Vec::new();
    }
    mobius_apps::cards().iter().filter_map(|c| c.mobius.as_ref()).flat_map(|m| &m.checks)
        .filter(|c| c.runs == mobius_apps::Runs::Itself && c.after.iter().any(|a| a == tool) && path.starts_with(c.within.as_str()))
        .filter_map(|c| check_of(&c.tool))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use mobius_workspace::notes as new;

    #[test]
    fn every_check_a_card_says_runs_by_itself_does() {
        for check in mobius_apps::cards().iter().filter_map(|c| c.mobius.as_ref()).flat_map(|m| &m.checks).filter(|c| c.runs == mobius_apps::Runs::Itself) {
            assert!(check_of(&check.tool).is_some(), "{} is on a card and nothing runs it", check.tool);
        }
        assert_eq!(checks_after("files.write", "circuits/Lights/Lamp.json").len(), 1);
        assert_eq!(checks_after("files.edit", "circuits/Lights/Lamp.json").len(), 1);
        assert_eq!(checks_after("files.edit", "slides/Work/Plan.md").len(), 1);
        assert_eq!(checks_after("files.write", "designs/App/Home.json").len(), 1);
        for (tool, path) in [("files.read", "circuits/Lights/Lamp.json"), ("files.write", "circuits/Lights/photo.png"), ("files.write", "notes/Lights.md"), ("files.write", "circuits.json")] {
            assert!(checks_after(tool, path).is_empty(), "{tool} {path}");
        }
    }

    /// What each app starts a new one with has nothing wrong, and neither has work from an older Mobius: a check that
    /// speaks of those would send the model to mend what is right.
    #[test]
    fn a_new_one_and_older_work_pass_every_check() {
        let older = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/older/0.1.47/data/workspace");
        let mut all: Vec<(String, String)> = [
            ("boards/A/B.json", new::board_starter("B")), ("notebooks/A/B.ipynb", new::notebook_starter("B")), ("rooms/A/B.json", new::rooms_starter("B")), ("money/A/B.json", new::money_starter("B")),
            ("cards/A/B.json", new::cards_starter("B")), ("forms/A/B.json", new::forms_starter("B")), ("type/A/B.json", new::type_starter("B")), ("studio/A/B.json", new::song_starter("B")),
            ("circuits/A/B.json", new::circuit_starter("B")), ("scene/A/B.json", new::scene_starter("B")), ("motion/A/B.json", new::composition_starter("B")), ("publish/A/B.json", new::publication_starter("B")),
            ("cad/A/B.json", mobius_workspace::cad::part_starter("B")),
        ].map(|(path, text)| (path.to_owned(), text)).into();
        let mut dirs = vec![older.clone()];
        while let Some(dir) = dirs.pop() {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let (path, name) = (e.path(), e.file_name().to_string_lossy().into_owned());
                if name.starts_with('.') { continue; }
                if path.is_dir() { dirs.push(path) } else if let Ok(text) = std::fs::read_to_string(&path) {
                    all.push((path.strip_prefix(&older).unwrap().to_string_lossy().replace('\\', "/"), text));
                }
            }
        }
        let mut looked = std::collections::BTreeSet::new();
        for (path, text) in &all {
            for check in checks_after("files.write", path) {
                looked.insert(path.split('/').next().unwrap_or("").to_owned());
                let said = check(&Changed { root: &older, path, before: None, now: text });
                assert!(said.as_ref().is_none_or(|s| !s.contains("wrong")), "{path}{}", said.unwrap_or_default());
            }
        }
        for folder in ["boards", "cad", "cards", "circuits", "forms", "money", "motion", "notebooks", "publish", "rooms", "scene", "studio", "type"] {
            assert!(looked.contains(folder), "{folder} was not looked at: {looked:?}");
        }
    }
}
