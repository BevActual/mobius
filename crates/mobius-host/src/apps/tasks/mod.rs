//! Tasks: the tools Mobius works in it with. What the window asks goes through a space's other ways (bridge/ways.rs).

pub mod day;

use crate::bridge::Emit;
use mobius_workspace::{calendar::Calendar, said_days::Heard, tasks};
use serde_json::{Value, json};

/// What Tasks is given of Mobius: the lists, the calendar a day is planned round, and a way to tell the window.
pub struct Tasks<'a> {
    pub tasks: &'a tasks::Tasks,
    pub calendar: &'a Calendar,
    pub emit: &'a Emit,
}

pub fn is_tool(name: &str) -> bool {
    tasks::is_task_tool(name) || day::is_day_tool(name)
}

impl Tasks<'_> {
    /// A tool Mobius uses, once the core has allowed it. `heard`: the days the person said, in their own words.
    pub fn tool(&self, tool: &str, args: &Value, heard: Option<&Heard>) -> Result<Value, String> {
        if day::is_day_tool(tool) {
            return self.plan_day(tool, args).map(|v| Value::String(v.to_string()));
        }
        let result = self.tasks.run_heard(tool, args, heard).map(Value::String);
        if result.is_ok() && tool != "tasks.list" {
            (self.emit)("mobius:tasks-changed", json!({ "list": args.get("list").and_then(Value::as_str).unwrap_or(tasks::DEFAULT_LIST), "by": "assistant" }));
        }
        result
    }

    /// Plan my day, worked out in code (day.rs): tasks.plan_day only works it out; tasks.schedule_day, given the
    /// start it gave, works out the same plan and makes it.
    fn plan_day(&self, tool: &str, args: &Value) -> Result<Value, String> {
        let local = chrono::Local::now().naive_local();
        let today = local.date();
        let now = match args.get("start").and_then(Value::as_str).and_then(|t| chrono::NaiveTime::parse_from_str(t.trim(), "%H:%M").ok()) {
            Some(start) if tool == day::MAKE => today.and_time(start),
            _ => local,
        };
        let day = today.format("%Y-%m-%d").to_string();
        let parse = |s: String| serde_json::from_str::<Value>(&s).unwrap_or(Value::Null);
        let lists = parse(self.tasks.run("tasks.list", &json!({}))?);
        let events = parse(self.calendar.run("calendar.list", &json!({ "from": day, "to": day }))?);
        let plan = day::plan(now, &lists, &events, &self.calendar.suggestions());
        let start = plan.start.map(|s| s.format("%H:%M").to_string()).unwrap_or_default();
        if tool == day::PLAN {
            return Ok(json!({ "lines": plan.lines(), "start": start, "tasks": plan.placed.len() }));
        }
        let mut lists_changed: Vec<String> = Vec::new();
        for update in plan.updates() {
            self.tasks.run("tasks.update", &update)?;
            let list = update["list"].as_str().unwrap_or_default().to_owned();
            if !lists_changed.contains(&list) {
                lists_changed.push(list);
            }
        }
        for list in lists_changed {
            (self.emit)("mobius:tasks-changed", json!({ "list": list, "by": "assistant" }));
        }
        if let Some(suggestion) = plan.suggestion() {
            self.calendar.run("calendar.suggest", &suggestion)?;
            (self.emit)("mobius:calendar-changed", json!({ "calendar": mobius_workspace::calendar::DEFAULT_CALENDAR, "by": "assistant" }));
        }
        Ok(json!({ "made": plan.placed.len(), "focus": plan.focus.is_some(), "lines": plan.lines() }))
    }
}
