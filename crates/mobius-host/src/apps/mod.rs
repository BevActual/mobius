//! Each app's own part of the engine, in a folder named as its folder in apps/desktop/src/apps.

pub mod browser;
pub mod cad;
pub mod calendar;
pub mod circuits;
pub mod code;
pub mod contacts;
pub mod database;
pub mod design;
pub mod docs;
pub mod files;
pub mod mail;
pub mod media;
pub mod messages;
pub mod music;
pub mod notes;
pub mod passwords;
pub mod photo;
pub mod tasks;
pub mod three_d;
pub mod video;

/// Looks at a file before (when there was one) and after a change, and says what the change left wrong.
type Check = fn(Option<&str>, &str) -> Option<String>;

/// The check behind a tool a card says runs by itself.
fn check_of(tool: &str) -> Option<Check> {
    match tool {
        circuits::circuit_tools::CHECK => Some(circuits::circuit_tools::after_change),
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
        for (tool, path) in [("files.read", "circuits/Lights/Lamp.json"), ("files.write", "circuits/Lights/photo.png"), ("files.write", "notes/Lights.md"), ("files.write", "circuits.json")] {
            assert!(checks_after(tool, path).is_empty(), "{tool} {path}");
        }
    }
}
