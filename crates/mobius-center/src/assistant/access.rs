//! How much the agent may do in each app, as the person set it in Settings, turned into the core's standing rules.
//!
//! Each app has three levels: `follow` (the approval mode decides: Ask me first, Show me first or Auto), `always` (the person is
//! asked each time, whatever the mode) and `off` (it may not read or change anything there). Risky actions, such as
//! sending something on a website, are asked about every time in every mode: the core never lets a rule cover those.
use serde_json::{Value, json};
use std::sync::LazyLock;

/// The apps a level can be set for.
pub use mobius_store::preferences::APP_ACCESS_APPS as APPS;

/// A capability and, for file capabilities, the paths it covers.
pub type Grants = &'static [(&'static str, Option<&'static str>)];

/// What the cards say.
static ON_CARDS: LazyLock<Vec<(&str, Vec<(&str, Option<&str>)>, Vec<(&str, Option<&str>)>)>> = LazyLock::new(|| {
    let grants = |list: &'static [mobius_apps::Grant]| list.iter().map(|g| (g.can.as_str(), g.within.as_deref())).collect();
    mobius_apps::cards().iter().filter_map(|c| c.mobius.as_ref().map(|m| (c.id.as_str(), grants(&m.read), grants(&m.change)))).collect()
});

/// What each app reads with and changes with, from its card.
pub fn capabilities(app: &str) -> (Grants, Grants) {
    ON_CARDS.iter().find(|(id, ..)| *id == app).map_or((&[], &[]), |(_, read, change)| (read, change))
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
    mobius_workspace::files::Closed { unread: folders(&["always", "off"]), unseen: folders(&["off"]), ..Default::default() }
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
        // Never asked about: a suggestion changes nothing until the person takes it, running the tests runs only the
        // command the person chose, and reading what a command or the terminal printed changes nothing. Starting a
        // command is process.exec, asked every time.
        for capability in mobius_apps::card(app).and_then(|c| c.mobius.as_ref()).iter().flat_map(|m| &m.free) {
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

/// What the person set for using websites. Every one of these only makes it stricter: what can't be taken back is asked
/// about every time anyway, and without a rule one yes covers a site for the job (the engine keeps that).
fn on_websites(preferences: &Value) -> Vec<Value> {
    use mobius_core::permissions::{FINISH_ON_A_SITE, SITE, USE_A_SITE};
    let mut out = Vec::new();
    if preferences["websiteUse"] == "ask" {
        out.push(json!({ "capability": USE_A_SITE, "effect": "ask" }));
    }
    for r in preferences["websiteRules"].as_array().into_iter().flatten() {
        let Some(site) = r["site"].as_str() else { continue };
        let resource = format!("{}{site}", SITE);
        if r["rule"] == "look" {
            out.extend([USE_A_SITE, FINISH_ON_A_SITE].map(|c| json!({ "capability": c, "resource": resource, "effect": "deny" })));
        } else {
            out.push(json!({ "capability": USE_A_SITE, "resource": resource, "effect": "ask" }));
        }
    }
    out
}

/// What Mobius may do in other programs once the person turns computer use on: look and act without asking each
/// program. Pressing what sends, pays, deletes or confirms (computer.commit) is a floor and is asked every time.
const COMPUTER: &[&str] = &["computer.list", "computer.read", "computer.open", "computer.focus", "computer.act"];

/// All the standing rules from the preferences: each app's level, and computer use when it is on.
pub fn rules_of(preferences: &Value) -> Value {
    let mut all = rules(&preferences["appAccess"]);
    // Pointing at something on Mobius's own screen reads and changes nothing; nor does a card, whose rows are each
    // looked at under their own app's level (bridge/made.rs); nor does offering to watch for something, which the person
    // turns on (bridge/watch.rs).
    if let Some(list) = all["rules"].as_array_mut() {
        list.extend(on_websites(preferences));
        list.extend(["show.point", "show.card", "watch.add"].map(|c| json!({ "capability": c, "effect": "allow" })));
    }
    if preferences["computerUse"] == Value::Bool(true)
        && let Some(list) = all["rules"].as_array_mut()
    {
        list.extend(COMPUTER.iter().map(|c| json!({ "capability": c, "effect": "allow" })));
    }
    // Settings, Browser, Network: a page on this computer or the person's network is refused, and nobody is asked first.
    all["web_only"] = json!(preferences["agentPrivateUrls"] != Value::Bool(true));
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_website_may_be_asked_about_every_time_or_only_looked_at() {
        let none = rules_of(&json!({ "appAccess": {}, "websiteUse": "job", "websiteRules": [] })).to_string();
        assert!(!none.contains("browser."), "one yes covers the job");
        assert_eq!([json!({}), json!({ "agentPrivateUrls": true })].map(|p| rules_of(&p)["web_only"] == true), [true, false]);
        let set = rules_of(&json!({ "appAccess": {}, "websiteUse": "ask", "websiteRules": [{ "site": "mybank.example", "rule": "look" }, { "site": "claims.example", "rule": "ask" }] }));
        let web: Vec<Value> = set["rules"].as_array().unwrap().iter().filter(|r| r["capability"].as_str().unwrap().starts_with("browser.")).cloned().collect();
        assert_eq!(web, [
            json!({ "capability": "browser.act", "effect": "ask" }),
            json!({ "capability": "browser.act", "resource": "site:mybank.example", "effect": "deny" }),
            json!({ "capability": "browser.commit", "resource": "site:mybank.example", "effect": "deny" }),
            json!({ "capability": "browser.act", "resource": "site:claims.example", "effect": "ask" }),
        ]);
    }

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
        let sorted = |all: &Value| { let mut all: Vec<String> = all["rules"].as_array().unwrap().iter().map(Value::to_string).collect(); all.sort(); all };
        assert_eq!(sorted(&rules(&mobius_store::preferences::app_access_default())), sorted(&json!({ "rules": [{ "capability": "code.test", "effect": "allow" }, { "capability": "code.output", "effect": "allow" }, { "capability": "code.preview", "effect": "allow" }, { "capability": "code.search", "effect": "allow" }, { "capability": "terminal.read", "effect": "allow" }, { "capability": "calendar.suggest", "effect": "allow" }, { "capability": "mail.draft", "effect": "allow" }] })));
        let r = rules(&json!({ "browser": "follow", "notes": "always", "tasks": "off" }));
        // The core counts every rule that matches, so their order says nothing.
        assert_eq!(sorted(&r), sorted(&json!({ "rules": [
            { "capability": "code.test", "effect": "allow" },
            { "capability": "code.output", "effect": "allow" },
            { "capability": "code.preview", "effect": "allow" },
            { "capability": "code.search", "effect": "allow" },
            { "capability": "terminal.read", "effect": "allow" },
            { "capability": "calendar.suggest", "effect": "allow" },
            { "capability": "mail.draft", "effect": "allow" },
            { "capability": "files.read", "resource": "notes/*", "effect": "ask" },
            { "capability": "notes.read", "effect": "ask" },
            { "capability": "files.write", "resource": "notes/*", "effect": "ask" },
            { "capability": "tasks.read", "effect": "deny" },
            { "capability": "files.read", "resource": "tasks/*", "effect": "deny" },
            { "capability": "tasks.write", "effect": "deny" },
            { "capability": "files.write", "resource": "tasks/*", "effect": "deny" },
        ] })));
        let closed = closed(&json!({ "browser": "off", "notes": "always", "tasks": "off", "docs": "follow" }), &std::collections::BTreeMap::from([("docs".to_owned(), "ask".to_owned()), ("sheets".to_owned(), "act".to_owned())]));
        assert_eq!((closed.unread, closed.unseen), (vec!["docs".to_owned(), "notes".to_owned(), "tasks".to_owned()], vec!["tasks".to_owned()]));
        let off = rules(&json!({ "browser": "follow", "notes": "follow", "tasks": "follow", "calendar": "off" }));
        assert!(off["rules"].as_array().is_some_and(|all| all.contains(&json!({ "capability": "calendar.suggest", "effect": "deny" }))));
    }
}
