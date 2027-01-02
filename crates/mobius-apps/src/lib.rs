//! Every app's card (docs/design/app-cards.md): one file an app, `packages/shared/apps/<id>.json`, that says what the
//! app is, what it keeps in the workspace, and what Mobius may read and change in it. The window reads the same files
//! (`packages/shared/src/apps.ts`). They are built in: nothing read while Mobius runs can change what an app may do.
//!
//! Here too is what an app is given of Mobius when it is a crate of its own: a way to tell the window something
//! ([`Emit`]), to ask the model about many things at once ([`ask`]), and where keys are kept ([`secrets`]).
use serde::Deserialize;
use serde_json::{Value, json};
use std::{borrow::Cow, collections::BTreeMap, sync::{Arc, LazyLock}};

pub mod ask;
pub mod secrets;
pub mod steering;

/// A way to tell the window something: the name of an event, and what it says.
pub type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Card {
    /// Never changes once the app has shipped: it is in people's settings and rules.
    pub id: String,
    pub name: String,
    pub group: String,
    /// The app it is a part of, when it opens inside another (Knowledge in Notes).
    #[serde(default)]
    pub mode_of: Option<String>,
    /// One of Mobius's own, opened from its switcher and not from the list of apps.
    #[serde(default)]
    pub own: bool,
    /// Other words the app is found by.
    #[serde(default)]
    pub also: Option<String>,
    /// What people call its things when they ask for one ("flashcard"): its guide then goes with their message. Two
    /// words joined by + must both be said, for a word that other apps have too ("notebook+csv").
    #[serde(default)]
    pub asked: Vec<String>,
    pub things: Vec<Thing>,
    /// What it can keep current inside a card Mobius makes (docs/design/made-for-you.md).
    #[serde(default)]
    pub shows: Vec<Shows>,
    /// What another app can be given of its things, best first (docs/design/handing-over.md). The window's to read.
    #[serde(default)]
    pub gives: Vec<Form>,
    /// What can be put in one of its things.
    #[serde(default)]
    pub takes: Vec<Take>,
    /// Its own ways to work with Mobius (Mail's Triage).
    #[serde(default)]
    pub modes: Vec<Mode>,
    #[serde(default)]
    pub mobius: Option<Mobius>,
    /// Why Mobius has nothing to do in the app, for one with no `mobius`.
    #[serde(default)]
    pub mobius_none: Option<String>,
    /// Mobius's guide to the app's files (docs/agent/), read with `skills.read app:<id>`.
    #[serde(skip)]
    pub guide_text: Option<&'static str>,
}

/// What work can be on its way from one app to another.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Form {
    Picture,
    /// Separate short lines.
    Lines,
    /// Formatted words, in Markdown.
    Words,
    /// Rows and columns.
    Table,
    Film,
    Sound,
    /// Something in 3D, as a .glb file.
    Shape,
}

/// Something an app's things can be given: how that is said ("On a new slide"), and what a new one for it is called.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Take {
    pub form: Form,
    #[serde(rename = "as")]
    pub said: String,
    pub new: String,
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
    /// Each is a folder of such files there, as a workbook is of its sheets.
    #[serde(default)]
    pub is_folder: bool,
    pub ends: Vec<String>,
    /// Files kept beside one, under its name with one of these endings: a change there is a change of it.
    #[serde(default)]
    pub beside: Vec<String>,
    /// Much of one is in the `<name> files` folder beside it (a game's kinds and rules): a change there is a change of it.
    #[serde(default)]
    pub in_files: bool,
    /// Kept as `<folder>/<notebook>/<page>`, and opened by that path.
    pub page: bool,
    /// The name of its calls from the window, and of the event that says one changed (`mobius:<calls>-changed`).
    pub calls: String,
    /// What the event says changed: its `path` in the folder, or its name alone under another word (`list`).
    pub tells: String,
    #[serde(default)]
    pub tells_of: TellsOf,
    pub sync: bool,
}

/// A live part an app has for a card Mobius makes: Mobius asks for it as `<app>/<id>` and the window draws it.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Shows {
    pub id: String,
    /// What Mobius must be allowed to read to ask for it.
    pub can: String,
    pub takes: Takes,
    /// Who asks for it: left out, Mobius and the person; `person` is kept from inside the app, and Mobius isn't told of it.
    #[serde(default)]
    pub by: Option<By>,
}

/// Who a live part is for, when it is not for both.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum By {
    Person,
}

/// An app's own way to work with Mobius: a preset, not new machinery. A name the window shows, instructions added to the
/// usual ones for the turn, and what the turn may do.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mode {
    pub id: String,
    /// What Mobius is told, from `docs/agent/<app>-<id>.md`.
    #[serde(skip)]
    pub instructions: &'static str,
    /// Reads and answers only, as Ask does: nothing that changes things runs.
    #[serde(default)]
    pub read_only: bool,
    /// Reads it always starts with, done before the model is asked.
    #[serde(default)]
    pub reads: Vec<Read>,
    /// It ends in changes: the turn is done once a round's changes are all made, with no closing answer.
    #[serde(default)]
    pub finish: bool,
    /// The kinds of tools it works with: only theirs are offered. Empty offers all.
    #[serde(default)]
    pub tools: Vec<String>,
    /// How hard the model thinks before it writes (`none`, `low`): work that is sorting and writing, not working something
    /// out, starts sooner. None keeps the person's setting.
    #[serde(default)]
    pub effort: Option<String>,
    /// At most this many calls of a tool run in one of its turns: a call past it is not made, and the model is told so
    /// plainly, so a limit is kept in code rather than reported to the person.
    #[serde(default)]
    pub caps: BTreeMap<String, u32>,
}

/// A tool and what it is called with.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Read {
    pub tool: String,
    pub arguments: Value,
}

/// What a live part is of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Takes {
    /// One of the app's things, by its name.
    List,
    /// A day.
    Day,
    /// One of the app's things by its path, with what is chosen in it after a `!`: `sheets/Trip/Costs!A1:C6`.
    Place,
}

/// What the event names.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TellsOf {
    #[default]
    Thing,
    /// The folder it is in: a contact's address book.
    Folder,
    /// None of them: Paint hears that some picture changed and not which, so an open one is not read over.
    Any,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Mobius {
    pub read: Vec<Grant>,
    pub change: Vec<Grant>,
    /// What is never asked about, as it changes nothing, or nothing until the person takes it (a draft). Off blocks it.
    #[serde(default)]
    pub free: Vec<String>,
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
const FILES: [(&str, Option<&str>); 41] = [
    (include_str!("../../../packages/shared/apps/board.json"), None),
    (include_str!("../../../packages/shared/apps/browser.json"), None),
    (include_str!("../../../packages/shared/apps/cad.json"), Some(include_str!("../../../docs/agent/cad.md"))),
    (include_str!("../../../packages/shared/apps/calendar.json"), None),
    (include_str!("../../../packages/shared/apps/canvas.json"), None),
    (include_str!("../../../packages/shared/apps/cards.json"), Some(include_str!("../../../docs/agent/cards.md"))),
    (include_str!("../../../packages/shared/apps/circuits.json"), Some(include_str!("../../../docs/agent/circuits.md"))),
    (include_str!("../../../packages/shared/apps/code.json"), None),
    (include_str!("../../../packages/shared/apps/contacts.json"), None),
    (include_str!("../../../packages/shared/apps/database.json"), None),
    (include_str!("../../../packages/shared/apps/design.json"), Some(include_str!("../../../docs/agent/design.md"))),
    (include_str!("../../../packages/shared/apps/docs.json"), None),
    (include_str!("../../../packages/shared/apps/forms.json"), Some(include_str!("../../../docs/agent/forms.md"))),
    (include_str!("../../../packages/shared/apps/health.json"), Some(include_str!("../../../docs/agent/health.md"))),
    (include_str!("../../../packages/shared/apps/lab.json"), Some(include_str!("../../../docs/agent/lab.md"))),
    (include_str!("../../../packages/shared/apps/maps.json"), Some(include_str!("../../../docs/agent/maps.md"))),
    (include_str!("../../../packages/shared/apps/mail.json"), None),
    (include_str!("../../../packages/shared/apps/media.json"), Some(include_str!("../../../docs/agent/media.md"))),
    (include_str!("../../../packages/shared/apps/messages.json"), None),
    (include_str!("../../../packages/shared/apps/money.json"), Some(include_str!("../../../docs/agent/money.md"))),
    (include_str!("../../../packages/shared/apps/motion.json"), Some(include_str!("../../../docs/agent/motion.md"))),
    (include_str!("../../../packages/shared/apps/notebook.json"), Some(include_str!("../../../docs/agent/notebook.md"))),
    (include_str!("../../../packages/shared/apps/notes.json"), None),
    (include_str!("../../../packages/shared/apps/pdf.json"), None),
    (include_str!("../../../packages/shared/apps/photo.json"), Some(include_str!("../../../docs/agent/photo.md"))),
    (include_str!("../../../packages/shared/apps/play.json"), Some(include_str!("../../../docs/agent/play.md"))),
    (include_str!("../../../packages/shared/apps/publish.json"), Some(include_str!("../../../docs/agent/publish.md"))),
    (include_str!("../../../packages/shared/apps/reader.json"), None),
    (include_str!("../../../packages/shared/apps/recorder.json"), None),
    (include_str!("../../../packages/shared/apps/research.json"), None),
    (include_str!("../../../packages/shared/apps/rooms.json"), Some(include_str!("../../../docs/agent/rooms.md"))),
    (include_str!("../../../packages/shared/apps/scene.json"), Some(include_str!("../../../docs/agent/scene.md"))),
    (include_str!("../../../packages/shared/apps/sheets.json"), None),
    (include_str!("../../../packages/shared/apps/skills.json"), None),
    (include_str!("../../../packages/shared/apps/slides.json"), Some(include_str!("../../../docs/agent/slides.md"))),
    (include_str!("../../../packages/shared/apps/studio.json"), Some(include_str!("../../../docs/agent/music.md"))),
    (include_str!("../../../packages/shared/apps/tasks.json"), None),
    (include_str!("../../../packages/shared/apps/type.json"), Some(include_str!("../../../docs/agent/type.md"))),
    (include_str!("../../../packages/shared/apps/video.json"), Some(include_str!("../../../docs/agent/video.md"))),
    (include_str!("../../../packages/shared/apps/views.json"), None),
    (include_str!("../../../packages/shared/apps/wiki.json"), None),
];

/// What each mode tells Mobius, by its app and its id.
const MODES: [(&str, &str, &str); 4] = [
    ("mail", "triage", include_str!("../../../docs/agent/mail-triage.md")),
    ("docs", "review", include_str!("../../../docs/agent/docs-review.md")),
    ("sheets", "analyse", include_str!("../../../docs/agent/sheets-analyse.md")),
    ("code", "debug", include_str!("../../../docs/agent/code-debug.md")),
];

static CARDS: LazyLock<Vec<Card>> = LazyLock::new(|| {
    FILES.iter().filter_map(|(text, guide)| {
        let mut card = Card { guide_text: *guide, ..serde_json::from_str(text).ok()? };
        for mode in &mut card.modes {
            mode.instructions = MODES.iter().find(|(app, id, _)| *app == card.id && *id == mode.id)?.2.trim_end();
        }
        Some(card)
    }).collect()
});

/// Every card there is.
pub fn cards() -> &'static [Card] {
    &CARDS
}

pub fn card(id: &str) -> Option<&'static Card> {
    cards().iter().find(|c| c.id == id)
}

/// An app's own mode, by its id: no two apps have one of the same.
pub fn mode(id: &str) -> Option<&'static Mode> {
    cards().iter().flat_map(|c| &c.modes).find(|m| m.id == id)
}

/// The workspace folder the tools or calls of `name` work in, by its part before the dot: "circuits" for `circuit.build`
/// and "canvas" for the window's `paint`. None for an app that keeps no files, and for what is no app's.
pub fn folder_of(name: &str) -> Option<&'static str> {
    let name = name.split('.').next().unwrap_or(name);
    if let Some(t) = things().find(|t| t.calls == name || t.folder == name) {
        return Some(&t.folder);
    }
    let card = cards().iter().find(|c| c.mobius.as_ref().is_some_and(|m| m.tools.own.iter().any(|o| o == name)))?;
    card.things.first().map(|t| t.folder.as_str())
}

/// Every thing on every card.
pub fn things() -> impl Iterator<Item = &'static Thing> {
    cards().iter().flat_map(|c| &c.things)
}

impl Thing {
    /// Where the one of this name or path is in the workspace. A name comes without the file's ending, a path with it.
    pub fn place(&self, name: &str) -> String {
        let end = if self.is_folder || self.tells == "path" { "" } else { self.ends.first().map_or("", String::as_str) };
        format!("{}/{name}{end}", self.folder)
    }

    /// Whether it goes by a name, and not by its path or by the folder it is in.
    pub fn is_named(&self) -> bool {
        self.tells != "path" && self.tells_of == TellsOf::Thing
    }

    /// The event that says one of these changed, and what it says of the one at `path` in the workspace. No path, or one
    /// that is not of these, says that any may have. For a thing that is a folder it says which file in it too.
    pub fn changed(&self, path: Option<&str>, by: &str) -> (String, Value) {
        let inner = path.and_then(|p| p.strip_prefix(&self.folder)?.strip_prefix('/'));
        let mut said = json!({ "by": by });
        said[self.tells.as_str()] = json!(inner.and_then(|p| self.named(p)));
        if self.is_folder {
            said["path"] = json!(inner.and_then(|p| p.split_once('/')).map(|(_, file)| file));
        }
        (format!("mobius:{}-changed", self.calls), said)
    }

    /// What the event calls the one that the file at `inner` in its folder is, or is part of.
    fn named<'a>(&self, inner: &'a str) -> Option<Cow<'a, str>> {
        let without = |ends: &[String]| ends.iter().find_map(|end| inner.strip_suffix(end.as_str()));
        if self.tells_of == TellsOf::Any {
            return None;
        }
        if self.is_folder || self.tells_of == TellsOf::Folder {
            return inner.split('/').next().map(Cow::from);
        }
        if self.tells == "path" {
            if let Some((of, _)) = inner.split_once(" files/").filter(|_| self.in_files) {
                return Some(format!("{of}{}", self.ends.first().map_or("", String::as_str)).into());
            }
            return Some(without(&self.beside).unwrap_or(inner).into());
        }
        // One shared with a team is kept in a folder of its own name; anything else in there is not the thing.
        without(&self.beside).or_else(|| without(&self.ends)).and_then(|p| match p.split_once('/') { Some((dir, name)) => (dir == name).then_some(name.into()), None => Some(p.into()) })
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
    fn a_mode_has_its_instructions_and_an_id_of_its_own() {
        assert_eq!(cards().len(), FILES.len(), "a card with a mode that has no text is left out");
        let modes: Vec<(&str, &Mode)> = cards().iter().flat_map(|c| c.modes.iter().map(|m| (c.id.as_str(), m))).collect();
        assert_eq!(modes.len(), MODES.len());
        for (i, (app, m)) in modes.iter().enumerate() {
            assert!(!m.instructions.is_empty() && modes[..i].iter().all(|(_, o)| o.id != m.id), "{app}: {}", m.id);
            assert!(m.effort.as_deref().is_none_or(|e| ["none", "low", "medium", "high"].contains(&e)) && m.reads.iter().all(|r| r.arguments.is_object()), "{app}: {}", m.id);
        }
    }

    #[test]
    fn a_tool_or_a_call_works_in_its_apps_folder() {
        for (name, folder) in [("circuit.build", "circuits"), ("paint", "canvas"), ("songs", "studio"), ("music.generate", "studio"), ("db.execute", "databases"), ("design.edit", "designs"), ("papers.add", "research"), ("terminal.run", "code"), ("docs", "docs")] {
            assert_eq!(folder_of(name), Some(folder), "{name}");
        }
        assert_eq!((folder_of("mail.send"), folder_of("shell.run")), (None, None));
    }

    #[test]
    fn a_change_is_told_as_each_app_listens_for_it() {
        let told = |id: &str, path: Option<&str>| card(id).unwrap().things[0].changed(path, "undo");
        let one = |id: &str, path: &str| { let (_, said) = told(id, Some(path)); said[card(id).unwrap().things[0].tells.as_str()].as_str().map(str::to_owned) };
        assert_eq!(told("play", Some("play/Games/Island files/kinds/lamp.json")), ("mobius:play-changed".to_owned(), json!({ "path": "Games/Island.json", "by": "undo" })));
        assert_eq!(told("circuits", Some("circuits/Bench/Lamp.json")), ("mobius:circuits-changed".to_owned(), json!({ "path": "Bench/Lamp.json", "by": "undo" })));
        assert_eq!(told("tasks", Some("tasks/Inbox.md")), ("mobius:tasks-changed".to_owned(), json!({ "list": "Inbox", "by": "undo" })));
        assert_eq!(told("tasks", None).1, json!({ "list": null, "by": "undo" }));
        for path in ["tasks/Inbox.md.bak", "notes/Home/Plan.md"] { assert_eq!(one("tasks", path), None); }
        assert_eq!(told("calendar", Some("calendar/Work.ics")), ("mobius:calendar-changed".to_owned(), json!({ "calendar": "Work", "by": "undo" })));
        assert_eq!(one("calendar", "calendar/Team/Team.ics").as_deref(), Some("Team"), "a team's calendar");
        assert_eq!((one("calendar", "calendar/Team/Other.ics"), one("calendar", "calendar/Team/notes.md")), (None, None));
        // A workbook is a folder: whichever file in it changed, the workbook did.
        assert_eq!(told("sheets", Some("sheets/Costs/Rent.csv")).1, json!({ "workbook": "Costs", "path": "Rent.csv", "by": "undo" }));
        assert_eq!(told("code", Some("code/site/src/a.ts")), ("mobius:code-changed".to_owned(), json!({ "project": "site", "path": "src/a.ts", "by": "undo" })));
        assert_eq!(told("code", None).1, json!({ "project": null, "path": null, "by": "undo" }));
        assert_eq!(told("contacts", Some("contacts/Friends/a1.vcf")), ("mobius:contacts-changed".to_owned(), json!({ "book": "Friends", "by": "undo" })));
        // What is kept beside one says it changed.
        assert_eq!(told("photo", Some("photos/Trip/a.jpg.edits.json")), ("mobius:photos-changed".to_owned(), json!({ "path": "Trip/a.jpg", "by": "undo" })));
        assert_eq!(one("photo", "photos/Trip/a.jpg").as_deref(), Some("Trip/a.jpg"));
        for path in ["databases/Boat.sqlite", "databases/Boat.list.json", "databases/Boat.works.json", "databases/Boat.sqlite-wal"] { assert_eq!(one("database", path).as_deref(), Some("Boat")); }
        // Paint is told that some picture changed, not which.
        assert_eq!(told("canvas", Some("canvas/Sky.ora")), ("mobius:paint-changed".to_owned(), json!({ "path": null, "by": "undo" })));
    }
}
