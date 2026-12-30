//! Mobius working with projects: reading where each stands, and changing its status, days, priority, description and
//! milestones when the person asks ("mark the venue milestone done", "push the launch to the 20th"). Reading needs the
//! person's Tasks reading access and changing their Tasks writing access, as a project's work is its task list.
//! Updates (Linear's project updates) stay the person's: Mobius drafts one in Projects, where they post it.
use serde_json::{Value, json};

use crate::spaces::projects::{Details, MilestoneChange, Project, Projects, STATUSES};

pub const LIST: &str = "projects.list";
pub const UPDATE: &str = "projects.update";

pub fn is_project_tool(name: &str) -> bool {
    name == LIST || name == UPDATE
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": LIST, "capability": "tasks.read",
            "description": "Read the person's projects in the Projects app: each one's status, priority, start and target days, its task list (read its tasks with tasks.list), its milestones and its latest update. Given a project, also its description and its last updates.",
            "input_schema": { "type": "object", "properties": {
                "project": { "type": "string", "description": "A project's name, for that one in full. Leave out for all of them." } } } }),
        json!({ "name": UPDATE, "capability": "tasks.write",
            "description": "Change a project in the Projects app: its status, priority, start or target day, description, or its milestones (add one, rename it, give it a day, mark it reached or not, or remove it). Only what is given changes; an empty string clears a day or the description, and priority none clears the priority. Project updates are posted by the person, not with this tool.",
            "input_schema": { "type": "object", "properties": {
                "project": { "type": "string", "description": "The project's name, as projects.list gives it." },
                "status": { "type": "string", "enum": ["backlog", "planned", "started", "paused", "completed", "canceled"], "description": "Where it stands; started is shown as In progress." },
                "priority": { "type": "string", "enum": ["urgent", "high", "medium", "low", "none"], "description": "none clears it." },
                "start": { "type": "string", "description": "The day work starts, YYYY-MM-DD." },
                "target": { "type": "string", "description": "The day it should be done by, YYYY-MM-DD." },
                "about": { "type": "string", "description": "What the project is for, in a few lines of Markdown. Replaces the description." },
                "milestones": { "type": "array", "description": "Milestones to change, each found by its name; a name it does not have is added at the end.", "items": { "type": "object", "properties": {
                    "name": { "type": "string" },
                    "target": { "type": "string", "description": "Its day, YYYY-MM-DD; empty clears it." },
                    "done": { "type": "boolean", "description": "Reached, or not." },
                    "rename": { "type": "string", "description": "A new name for it." },
                    "remove": { "type": "boolean", "description": "Take it off the project." } }, "required": ["name"] } } },
                "required": ["project"] } }),
    ]
}

/// The status as the store keeps it, from the words people use for it ("in progress", "done", "cancelled").
fn status_of(s: &str) -> Option<&'static str> {
    let s = s.trim().to_lowercase().replace(['_', '-'], " ");
    let id = match s.as_str() {
        "" => return Some(""),
        "in progress" | "started" | "active" | "doing" => "started",
        "done" | "complete" | "completed" | "finished" => "completed",
        "cancelled" | "canceled" => "canceled",
        "todo" | "planned" => "planned",
        "on hold" | "paused" => "paused",
        other => STATUSES.iter().copied().find(|x| *x == other)?,
    };
    Some(id)
}

/// The one project with that name: exactly (any case), else the only one whose name starts with or holds it.
fn find<'a>(all: &'a [Project], name: &str) -> Result<&'a Project, String> {
    let want = name.trim().to_lowercase();
    if want.is_empty() {
        return Err("Say which project.".into());
    }
    if let Some(p) = all.iter().find(|p| p.name.to_lowercase() == want) {
        return Ok(p);
    }
    let near: Vec<&Project> = all.iter().filter(|p| p.name.to_lowercase().contains(&want)).collect();
    match near.as_slice() {
        [one] => Ok(one),
        [] => Err(format!("There is no project called \"{}\". The projects are: {}.", name.trim(), names(all))),
        _ => Err(format!("More than one project is called that: {}. Say which.", near.iter().map(|p| format!("\"{}\"", p.name)).collect::<Vec<_>>().join(", "))),
    }
}

fn names(all: &[Project]) -> String {
    if all.is_empty() { "none yet".into() } else { all.iter().map(|p| format!("\"{}\"", p.name)).collect::<Vec<_>>().join(", ") }
}

fn day_of(ms: u64) -> String {
    chrono::DateTime::from_timestamp_millis(i64::try_from(ms).unwrap_or(0)).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

/// A project as Mobius reads it: what the person sees on its page, without ids or rules.
fn shown(p: &Project, full: bool) -> Value {
    let mut v = json!({ "name": p.name, "status": p.status.as_deref().unwrap_or("none") });
    for (key, value) in [("priority", &p.priority), ("start", &p.start), ("target", &p.target), ("list", &p.list)] {
        if let Some(value) = value {
            v[key] = json!(value);
        }
    }
    if !p.milestones.is_empty() {
        v["milestones"] = json!(p.milestones.iter().map(|m| {
            let mut one = json!({ "name": m.name, "done": m.done });
            if let Some(t) = &m.target { one["target"] = json!(t); }
            one
        }).collect::<Vec<_>>());
    }
    let update = |u: &crate::spaces::projects::Update| json!({ "day": day_of(u.at), "health": u.health, "text": u.text });
    if full {
        if let Some(about) = &p.about { v["about"] = json!(about); }
        if !p.updates.is_empty() {
            v["updates"] = json!(p.updates.iter().rev().take(5).map(update).collect::<Vec<_>>());
        }
        if !p.links.is_empty() {
            v["links"] = json!(p.links.iter().map(|l| json!({ "title": l.title, "url": l.url })).collect::<Vec<_>>());
        }
    } else if let Some(last) = p.updates.last() {
        v["latestUpdate"] = update(last);
    }
    v
}

/// Runs projects.list or projects.update. Changes are saved one by one, as the person's own edits are: a milestone that
/// cannot be changed stops there, and what came before it stays.
pub fn run(projects: &Projects, tool: &str, args: &Value, here: Option<&str>) -> Result<Value, String> {
    let text = |key: &str| args.get(key).and_then(Value::as_str);
    let all = projects.list();
    if tool == LIST {
        return Ok(match text("project").filter(|p| !p.trim().is_empty()) {
            // A chat in one space hears of another only what the list says of it: what is written there is that space's own.
            Some(name) => { let p = find(&all, name)?; json!({ "project": shown(p, here.is_none_or(|id| id == p.id)) }) }
            None => json!({ "projects": all.iter().map(|p| shown(p, false)).collect::<Vec<_>>() }),
        });
    }
    let p = find(&all, text("project").unwrap_or(""))?.clone();
    let mut changed: Vec<String> = Vec::new();
    let status = text("status").map(|s| status_of(s).ok_or_else(|| format!("\"{s}\" is not a status: backlog, planned, started, paused, completed or canceled.")))
        .transpose()?;
    let details = Details {
        status: status.map(str::to_owned),
        target: text("target").map(str::to_owned),
        list: None,
        start: text("start").map(str::to_owned),
        // "none" clears it (an empty value cannot be in the list: Gemini, behind Antigravity, turns down a tool that has one).
        priority: text("priority").map(|s| s.trim().to_lowercase()).map(|s| if s == "none" { String::new() } else { s }),
        about: text("about").map(str::to_owned),
    };
    if details.status.is_some() || details.target.is_some() || details.start.is_some() || details.priority.is_some() || details.about.is_some() {
        projects.set_details(&p.id, &details)?;
        for (what, v) in [("status", &details.status), ("target", &details.target), ("start", &details.start), ("priority", &details.priority)] {
            if let Some(v) = v {
                changed.push(if v.is_empty() { format!("{what} cleared") } else { format!("{what} {v}") });
            }
        }
        if details.about.is_some() {
            changed.push("description".into());
        }
    }
    let mut now = projects.list().into_iter().find(|x| x.id == p.id).ok_or("That project is not there.")?;
    for m in args.get("milestones").and_then(Value::as_array).into_iter().flatten() {
        let name = m.get("name").and_then(Value::as_str).unwrap_or("").trim();
        if name.is_empty() {
            return Err("Each milestone is found by its name.".into());
        }
        let got = now.milestones.iter().find(|x| x.name.eq_ignore_ascii_case(name)).map(|x| x.id.clone());
        let flag = |key: &str| m.get(key).and_then(Value::as_bool);
        let field = |key: &str| m.get(key).and_then(Value::as_str);
        now = match got {
            Some(id) if flag("remove") == Some(true) => {
                changed.push(format!("milestone \"{name}\" removed"));
                projects.remove_milestone(&p.id, &id)?
            }
            Some(id) => {
                let c = MilestoneChange { name: field("rename").map(str::to_owned), target: field("target").map(str::to_owned), done: flag("done") };
                let mut said = Vec::new();
                if let Some(n) = &c.name { said.push(format!("renamed \"{n}\"")); }
                if let Some(t) = &c.target { said.push(if t.is_empty() { "day cleared".into() } else { format!("day {t}") }); }
                if let Some(d) = c.done { said.push(if d { "reached".into() } else { "not reached".into() }); }
                changed.push(format!("milestone \"{name}\": {}", if said.is_empty() { "unchanged".into() } else { said.join(", ") }));
                projects.edit_milestone(&p.id, &id, &c)?
            }
            None if flag("remove") == Some(true) => return Err(format!("\"{}\" has no milestone called \"{name}\".", p.name)),
            None => {
                let target = field("target").filter(|t| !t.is_empty());
                let mut added = projects.add_milestone(&p.id, field("rename").unwrap_or(name), target)?;
                if flag("done") == Some(true) {
                    if let Some(id) = added.milestones.last().map(|x| x.id.clone()) {
                        added = projects.edit_milestone(&p.id, &id, &MilestoneChange { done: Some(true), ..MilestoneChange::default() })?;
                    }
                }
                changed.push(format!("milestone \"{name}\" added"));
                added
            }
        };
    }
    if changed.is_empty() {
        return Err("Nothing to change was given.".into());
    }
    Ok(json!({ "changed": changed, "project": shown(&now, false) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Projects) {
        let dir = tempfile::tempdir().unwrap();
        let p = Projects::new(dir.path().join("projects.json"));
        let offsite = p.create("Team offsite").unwrap();
        p.add_milestone(&offsite.id, "Venue booked", Some("2026-12-10")).unwrap();
        p.create("Website").unwrap();
        (dir, p)
    }

    #[test]
    fn lists_where_each_project_stands_and_one_in_full() {
        let (_dir, p) = store();
        let all = run(&p, LIST, &json!({}), None).unwrap();
        assert_eq!(all["projects"][0]["name"], "Team offsite");
        assert_eq!(all["projects"][0]["status"], "none");
        assert_eq!(all["projects"][0]["milestones"][0], json!({ "name": "Venue booked", "target": "2026-12-10", "done": false }));
        assert!(all["projects"][0].get("id").is_none(), "no ids or rules");
        // A chat in another space hears what the list says of it, and nothing of what is written there.
        let from_another = run(&p, LIST, &json!({ "project": "offsite" }), Some("p-other")).unwrap();
        assert!(from_another["project"]["about"].is_null() && from_another["project"]["updates"].is_null() && from_another["project"]["name"] == "Team offsite");
        let one = run(&p, LIST, &json!({ "project": "offsite" }), None).unwrap();
        assert_eq!(one["project"]["name"], "Team offsite");
        assert!(run(&p, LIST, &json!({ "project": "Garden" }), None).unwrap_err().contains("\"Team offsite\", \"Website\""));
    }

    #[test]
    fn changes_status_days_and_milestones_by_name() {
        let (_dir, p) = store();
        let out = run(&p, UPDATE, &json!({ "project": "team offsite", "status": "in progress", "target": "2026-12-20",
            "milestones": [{ "name": "venue booked", "done": true }, { "name": "Agenda sent", "target": "2026-12-15" }] }), None).unwrap();
        assert_eq!(out["project"]["status"], "started");
        assert_eq!(out["project"]["target"], "2026-12-20");
        assert_eq!(out["project"]["milestones"][0]["done"], true);
        assert_eq!(out["project"]["milestones"][1], json!({ "name": "Agenda sent", "target": "2026-12-15", "done": false }));
        assert_eq!(out["changed"], json!(["status started", "target 2026-12-20", "milestone \"venue booked\": reached", "milestone \"Agenda sent\" added"]));
        // Renamed, then removed; a day that is not one is refused and nothing after it is done.
        run(&p, UPDATE, &json!({ "project": "Team offsite", "milestones": [{ "name": "Agenda sent", "rename": "Agenda out" }] }), None).unwrap();
        let gone = run(&p, UPDATE, &json!({ "project": "Team offsite", "milestones": [{ "name": "Agenda out", "remove": true }] }), None).unwrap();
        assert_eq!(gone["project"]["milestones"].as_array().unwrap().len(), 1);
        assert!(run(&p, UPDATE, &json!({ "project": "Team offsite", "target": "next week" }), None).is_err());
        assert!(run(&p, UPDATE, &json!({ "project": "Team offsite", "status": "someday" }), None).unwrap_err().contains("not a status"));
        assert!(run(&p, UPDATE, &json!({ "project": "Team offsite" }), None).unwrap_err().contains("Nothing to change"));
        // Cleared with an empty string.
        let cleared = run(&p, UPDATE, &json!({ "project": "Team offsite", "target": "" }), None).unwrap();
        assert!(cleared["project"].get("target").is_none());
        // A priority is cleared with "none", the choice the tool offers for it.
        let high = run(&p, UPDATE, &json!({ "project": "Team offsite", "priority": "high" }), None).unwrap();
        assert_eq!(high["project"]["priority"], "high");
        let none = run(&p, UPDATE, &json!({ "project": "Team offsite", "priority": "none" }), None).unwrap();
        assert!(none["project"].get("priority").is_none(), "{none}");
        assert_eq!(none["changed"], json!(["priority cleared"]));
    }
}
