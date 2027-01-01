//! Each app's own part of the engine, in a folder named as its folder in apps/desktop/src/apps.

pub mod cad;
pub mod calendar;
pub mod circuits;
pub mod contacts;
pub mod design;
pub mod docs;
pub mod files;
pub mod health;
pub mod lab;
pub mod maps;
pub mod media;
pub mod messages;
pub mod money;
pub mod music;
pub mod notes;
pub mod paint;
pub mod passwords;
pub mod photo;
pub mod play;
pub mod sheets;
pub mod tasks;
pub mod three_d;
pub mod video;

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
        "look.check" => Some(|c| look::after_change(c.root, c.path, c.before, look::text::shared())),
        _ => None,
    }
}

/// The checks that look at the file at `path` by themselves after `tool` changed it, from the apps' cards.
pub fn checks_after(tool: &str, path: &str) -> Vec<Check> {
    let ends = mobius_apps::things().find(|t| t.holds(path)).is_some_and(|t| t.ends.iter().any(|e| path.ends_with(e.as_str())));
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
}
