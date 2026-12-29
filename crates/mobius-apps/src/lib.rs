//! Every app's card (docs/design/app-cards.md): one file an app, `packages/shared/apps/<id>.json`, that says what the
//! app is, what it keeps in the workspace, and what Mobius may read and change in it. The window reads the same files
//! (`packages/shared/src/apps.ts`). They are built in: nothing read while Mobius runs can change what an app may do.
//!
//! An app without a card yet is still in the lists kept by hand; each list says so where it is.
use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Card {
    /// Never changes once the app has shipped: it is in people's settings and rules.
    pub id: String,
    pub name: String,
    pub group: String,
    /// Other words the app is found by.
    #[serde(default)]
    pub also: Option<String>,
    pub things: Vec<Thing>,
    #[serde(default)]
    pub mobius: Option<Mobius>,
    /// Why Mobius has nothing to do in the app, for one with no `mobius`.
    #[serde(default)]
    pub mobius_none: Option<String>,
    /// Mobius's guide to the app's files (docs/agent/), read with `skills.read app:<id>`.
    #[serde(skip)]
    pub guide_text: Option<&'static str>,
}

/// Something the app keeps in a workspace folder of its own.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Thing {
    pub kind: String,
    /// What a changed one is called where changes are listed.
    pub label: String,
    pub one: String,
    pub many: String,
    /// Its folder in the workspace. Never changes, whatever the app is called later.
    pub folder: String,
    pub ends: Vec<String>,
    /// Kept as `<folder>/<notebook>/<page>`, and opened by that path.
    pub page: bool,
    /// The name of its calls from the window, and of the event that says one changed (`mobius:<calls>-changed`).
    pub calls: String,
    /// What the event says changed: its `path` in the folder, or its name alone under another word (`list`).
    pub tells: String,
    pub sync: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mobius {
    pub read: Vec<Grant>,
    pub change: Vec<Grant>,
    /// Why there is no guide, for an app without one.
    #[serde(default)]
    pub guide_none: Option<String>,
    pub tools: Tools,
    #[serde(default)]
    pub checks: Vec<Check>,
    /// Why nothing looks over what Mobius changes there, for an app without a check.
    #[serde(default)]
    pub checks_none: Option<String>,
}

/// What the levels in Settings and the rules of a space are made from.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Grant {
    pub can: String,
    #[serde(default, rename = "in")]
    pub within: Option<String>,
}

/// Kinds of tools, by the part of their name before the dot.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tools {
    pub own: Vec<String>,
    /// Other apps' kinds that work here needs too.
    pub with: Vec<String>,
}

/// What looks at a change and says what is wrong with it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Check {
    pub tool: String,
    pub after: Vec<String>,
    /// The folder it is for, ending in `/`.
    #[serde(rename = "in")]
    pub within: String,
    pub runs: Runs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Runs {
    /// What it finds comes back with the answer of the tool that made the change.
    Itself,
    /// The model has to call it.
    Asked,
}

/// The cards, and each one's guide.
const FILES: [(&str, Option<&str>); 2] = [
    (include_str!("../../../packages/shared/apps/circuits.json"), Some(include_str!("../../../docs/agent/circuits.md"))),
    (include_str!("../../../packages/shared/apps/tasks.json"), None),
];

static CARDS: LazyLock<Vec<Card>> = LazyLock::new(|| FILES.iter().filter_map(|(text, guide)| Some(Card { guide_text: *guide, ..serde_json::from_str(text).ok()? })).collect());

/// Every card there is.
pub fn cards() -> &'static [Card] {
    &CARDS
}

pub fn card(id: &str) -> Option<&'static Card> {
    cards().iter().find(|c| c.id == id)
}

/// Every thing on every card.
pub fn things() -> impl Iterator<Item = &'static Thing> {
    cards().iter().flat_map(|c| &c.things)
}

impl Thing {
    /// The event that says one of these changed, and what it says of the one at `path` in the workspace. No path, or one
    /// that is not of these, says that any may have.
    pub fn changed(&self, path: Option<&str>) -> (String, &str, Option<String>) {
        let inner = path.and_then(|p| p.strip_prefix(&self.folder)?.strip_prefix('/'));
        let told = if self.tells == "path" { inner } else { inner.and_then(|p| self.ends.iter().find_map(|end| p.strip_suffix(end.as_str()))) };
        (format!("mobius:{}-changed", self.calls), &self.tells, told.map(str::to_owned))
    }

    pub fn holds(&self, path: &str) -> bool {
        path.strip_prefix(&self.folder).is_some_and(|rest| rest.starts_with('/'))
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn every_card_reads_and_says_why_what_is_missing_is_missing() {
        for (text, _) in FILES {
            assert!(serde_json::from_str::<Card>(text).is_ok(), "{:?}: {text}", serde_json::from_str::<Card>(text).err());
        }
        for (i, c) in cards().iter().enumerate() {
            assert!(cards()[..i].iter().all(|o| o.id != c.id), "{} has two cards", c.id);
            assert_ne!(c.mobius.is_some(), c.mobius_none.is_some(), "{}: what Mobius may do there, or why nothing", c.id);
            if let Some(m) = &c.mobius {
                assert_ne!(c.guide_text.is_some(), m.guide_none.is_some(), "{}: a guide, or why none", c.id);
                assert_eq!(m.checks.is_empty(), m.checks_none.is_some(), "{}: a check, or why none", c.id);
                // Off has to mean neither way in: through the app's own tools, or through its files.
                for t in &c.things {
                    let files = |list: &[Grant], can: &str| list.iter().any(|g| g.can == can && g.within.as_deref() == Some(&format!("{}/*", t.folder)));
                    assert!(files(&m.read, "files.read") && files(&m.change, "files.write"), "{}: its files in {}/", c.id, t.folder);
                }
            }
        }
    }

    #[test]
    fn a_change_is_told_as_each_app_listens_for_it() {
        let told = |id: &str, path: Option<&str>| card(id).unwrap().things[0].changed(path);
        assert_eq!(told("circuits", Some("circuits/Bench/Lamp.json")), ("mobius:circuits-changed".to_owned(), "path", Some("Bench/Lamp.json".to_owned())));
        assert_eq!(told("tasks", Some("tasks/Inbox.md")), ("mobius:tasks-changed".to_owned(), "list", Some("Inbox".to_owned())));
        assert_eq!(told("tasks", Some("tasks/Inbox.md.bak")).2, None);
        assert_eq!(told("tasks", Some("notes/Home/Plan.md")).2, None);
        assert_eq!(told("tasks", None).2, None);
    }
}
