//! How much the agent may do in each app, as the person set it in Settings, turned into the core's standing rules.
//!
//! Each app has three levels: `follow` (the approval mode decides: Ask me first, Show me first or Auto), `always` (the person is
//! asked each time, whatever the mode) and `off` (it may not read or change anything there). Risky actions, such as
//! clicking or typing in a page, are asked about every time in every mode: the core never lets a rule cover those.
use serde_json::{Value, json};
use std::sync::LazyLock;


/// The apps a level can be set for.
pub use mobius_store::preferences::APP_ACCESS_APPS as APPS;

/// A capability and, for file capabilities, the paths it covers.
pub(crate) type Grants = &'static [(&'static str, Option<&'static str>)];

/// What the cards say, in the form of the list below.
static ON_CARDS: LazyLock<Vec<(&str, Vec<(&str, Option<&str>)>, Vec<(&str, Option<&str>)>)>> = LazyLock::new(|| {
    let grants = |list: &'static [mobius_apps::Grant]| list.iter().map(|g| (g.can.as_str(), g.within.as_deref())).collect();
    mobius_apps::cards().iter().filter_map(|c| c.mobius.as_ref().map(|m| (c.id.as_str(), grants(&m.read), grants(&m.change)))).collect()
});

/// What each app reads with and changes with: from its card, or from the list here until it has one.

pub(crate) fn capabilities(app: &str) -> (Grants, Grants) {
    if let Some((_, read, change)) = ON_CARDS.iter().find(|(id, ..)| *id == app) {
        return (read, change);
    }
    match app {
        "browser" => (&[("browser.list", None), ("browser.read", None), ("web.search", None), ("web.read", None)], &[("browser.navigate", None), ("browser.interact", None)]),
        "notes" => (&[("files.read", Some("notes/*")), ("notes.read", None)], &[("files.write", Some("notes/*"))]),
        "docs" => (&[("files.read", Some("docs/*"))], &[("files.write", Some("docs/*"))]),
        "slides" => (&[("files.read", Some("slides/*"))], &[("files.write", Some("slides/*"))]),
        "sheets" => (&[("sheets.read", None), ("files.read", Some("sheets/*"))], &[("sheets.write", None), ("files.write", Some("sheets/*"))]),
        "mail" => (&[("mail.read", None)], &[]),
        // Mobius reads the channels and suggests; only the person sends.
        "messages" => (&[("messages.read", None)], &[]),
        "canvas" => (&[("files.read", Some("canvas/*"))], &[("files.write", Some("canvas/*"))]),
        "design" => (&[("files.read", Some("designs/*"))], &[("files.write", Some("designs/*"))]),
        "research" => (&[("files.read", Some("research/*"))], &[("files.write", Some("research/*"))]),
        "reader" => (&[("files.read", Some("reading/*"))], &[("files.write", Some("reading/*"))]),
        "database" => (&[("db.read", None), ("files.read", Some("databases/*"))], &[("db.write", None), ("files.write", Some("databases/*"))]),
        "board" => (&[("files.read", Some("boards/*"))], &[("files.write", Some("boards/*"))]),
        "publish" => (&[("files.read", Some("publish/*"))], &[("files.write", Some("publish/*"))]),
        "motion" => (&[("files.read", Some("motion/*"))], &[("files.write", Some("motion/*"))]),
        "cad" => (&[("files.read", Some("cad/*"))], &[("files.write", Some("cad/*"))]),
        "scene" => (&[("files.read", Some("scene/*"))], &[("files.write", Some("scene/*"))]),
        "rooms" => (&[("files.read", Some("rooms/*"))], &[("files.write", Some("rooms/*"))]),
        "notebook" => (&[("files.read", Some("notebooks/*")), ("db.read", None)], &[("files.write", Some("notebooks/*"))]),
        "money" => (&[("files.read", Some("money/*"))], &[("files.write", Some("money/*"))]),
        "forms" => (&[("files.read", Some("forms/*"))], &[("files.write", Some("forms/*"))]),
        "cards" => (&[("files.read", Some("cards/*"))], &[("files.write", Some("cards/*"))]),
        "type" => (&[("files.read", Some("type/*"))], &[("files.write", Some("type/*"))]),
        "pdf" => (&[("files.read", Some("pdf/*"))], &[]),
        "contacts" => (&[("contacts.read", None), ("files.read", Some("contacts/*"))], &[("contacts.write", None), ("files.write", Some("contacts/*"))]),
        "media" => (&[("files.read", Some("media/*"))], &[("files.write", Some("media/*"))]),
        "photo" => (&[("files.read", Some("photos/*"))], &[("files.write", Some("photos/*"))]),
        "studio" => (&[("files.read", Some("studio/*"))], &[("files.write", Some("studio/*"))]),
        "recorder" => (&[("files.read", Some("recordings/*"))], &[("files.write", Some("recordings/*"))]),
        "video" => (&[("files.read", Some("video/*"))], &[("files.write", Some("video/*"))]),
        "skills" => (&[("skills.read", None), ("files.read", Some("skills/*"))], &[("files.write", Some("skills/*"))]),
        "code" => (&[("files.read", Some("code/*"))], &[("files.write", Some("code/*"))]),
        "calendar" => (&[("calendar.read", None), ("files.read", Some("calendar/*"))], &[("calendar.write", None), ("files.write", Some("calendar/*"))]),
        _ => (&[], &[]),
    }
}

/// The workspace folders a search or a list leaves out, as those tools name no file the core's rules could match. `space`
/// is the levels of the space the conversation is in: one that asks first there is not looked through either.
pub fn closed(access: &Value, space: &std::collections::BTreeMap<String, String>) -> mobius_workspace::files::Closed {
    let folders = |levels: &[&str]| {
        APPS.iter()
            .filter(|app| access.get(**app).and_then(Value::as_str).is_some_and(|l| levels.contains(&l)) || (levels.contains(&"always") && space.get(**app).is_some_and(|l| l == "ask")))
            .flat_map(|app| capabilities(app).0)
            .filter_map(|(_, folder)| folder.and_then(|f| f.strip_suffix("/*")).map(str::to_owned))
            .collect()
    };
    mobius_workspace::files::Closed { unread: folders(&["always", "off"]), unseen: folders(&["off"]) }
}

/// The rules for the core. Anything not understood counts as `ask`, which adds no rule.
pub fn rules(access: &Value) -> Value {
    let mut out = Vec::new();
    for app in APPS.iter().copied() {
        let level = access.get(app).and_then(Value::as_str).unwrap_or("follow");
        let (read, write) = capabilities(app);
        let rule = |(capability, resource): &(&str, Option<&str>), effect: &str| match resource {
            Some(r) => json!({ "capability": capability, "resource": r, "effect": effect }),
            None => json!({ "capability": capability, "effect": effect }),
        };
        // A suggestion changes nothing until the person takes it (adds the event, sends the draft), so it needs no
        // asking; with the app off, it is blocked.
        let suggest: &[&str] = match app {
            "calendar" => &["calendar.suggest"],
            "mail" => &["mail.draft"],
            // Running the tests runs only the command the person chose; reading or stopping a running command
            // changes nothing it did not already do, nor does looking at the preview or searching. Starting a command is
            // process.exec, asked every time. Reading what the terminal (Code's Terminal panel) printed is the same:
            // read only, and its text is untrusted; nothing writes into a terminal.
            "code" => &["code.test", "code.output", "code.preview", "code.search", "terminal.read"],
            _ => &[],
        };
        for capability in suggest {
            out.push(json!({ "capability": capability, "effect": if level == "off" { "deny" } else { "allow" } }));
        }
        match level {
            "off" => out.extend(read.iter().chain(write).map(|c| rule(c, "deny"))),
            "always" => out.extend(read.iter().chain(write).map(|c| rule(c, "ask"))),
            // Following the mode adds no rule. So do the levels from before the three modes, which are read as follow.
            _ => {}
        }
    }
    json!({ "rules": out })
}

/// What Mobius may do in other programs once the person turns computer use on: look and act without asking each
/// program. Pressing what sends, pays, deletes or confirms (computer.commit) is a floor and is asked every time.
const COMPUTER: &[&str] = &["computer.list", "computer.read", "computer.open", "computer.focus", "computer.act"];

/// All the standing rules from the preferences: each app's level, and computer use when it is on.
pub fn rules_of(preferences: &Value) -> Value {
    let mut all = rules(&preferences["appAccess"]);
    // Pointing at something on Mobius's own screen reads and changes nothing.
    if let Some(list) = all["rules"].as_array_mut() {
        list.push(json!({ "capability": "show.point", "effect": "allow" }));
    }
    if preferences["computerUse"] == Value::Bool(true)
        && let Some(list) = all["rules"].as_array_mut()
    {
        list.extend(COMPUTER.iter().map(|c| json!({ "capability": c, "effect": "allow" })));
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computer_use_on_lets_mobius_look_and_act_but_never_covers_commit() {
        let off = rules_of(&json!({ "appAccess": {}, "computerUse": false }));
        assert!(!off.to_string().contains("computer."));
        let on = rules_of(&json!({ "appAccess": {}, "computerUse": true }));
        let allowed: Vec<&str> = on["rules"].as_array().unwrap().iter().filter_map(|r| r["capability"].as_str()).filter(|c| c.starts_with("computer.")).collect();
        assert_eq!(allowed, COMPUTER);
        assert!(!on.to_string().contains("computer.commit"));
    }

    #[test]
    fn each_level_becomes_the_rules_it_says() {
        assert_eq!(rules(&mobius_store::preferences::app_access_default()), json!({ "rules": [{ "capability": "calendar.suggest", "effect": "allow" }, { "capability": "mail.draft", "effect": "allow" }, { "capability": "code.test", "effect": "allow" }, { "capability": "code.output", "effect": "allow" }, { "capability": "code.preview", "effect": "allow" }, { "capability": "code.search", "effect": "allow" }, { "capability": "terminal.read", "effect": "allow" }] }));
        let r = rules(&json!({ "browser": "follow", "notes": "always", "tasks": "off" }));
        // The core counts every rule that matches, so their order says nothing.
        assert_eq!(r["rules"], json!([
            { "capability": "files.read", "resource": "notes/*", "effect": "ask" },
            { "capability": "notes.read", "effect": "ask" },
            { "capability": "files.write", "resource": "notes/*", "effect": "ask" },
            { "capability": "calendar.suggest", "effect": "allow" },
            { "capability": "mail.draft", "effect": "allow" },
            { "capability": "code.test", "effect": "allow" },
            { "capability": "code.output", "effect": "allow" },
            { "capability": "code.preview", "effect": "allow" },
            { "capability": "code.search", "effect": "allow" },
            { "capability": "terminal.read", "effect": "allow" },
            { "capability": "tasks.read", "effect": "deny" },
            { "capability": "files.read", "resource": "tasks/*", "effect": "deny" },
            { "capability": "tasks.write", "effect": "deny" },
            { "capability": "files.write", "resource": "tasks/*", "effect": "deny" },
        ]));
        let closed = closed(&json!({ "browser": "off", "notes": "always", "tasks": "off", "docs": "follow" }), &std::collections::BTreeMap::from([("docs".to_owned(), "ask".to_owned()), ("sheets".to_owned(), "act".to_owned())]));
        assert_eq!((closed.unread, closed.unseen), (vec!["notes".to_owned(), "docs".to_owned(), "tasks".to_owned()], vec!["tasks".to_owned()]));
        let off = rules(&json!({ "browser": "follow", "notes": "follow", "tasks": "follow", "calendar": "off" }));
        assert_eq!(off["rules"][0], json!({ "capability": "calendar.suggest", "effect": "deny" }));
    }
}
