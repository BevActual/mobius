//! Calendar: calendars kept somewhere else, and planning the day.

pub mod calendar_accounts;
pub mod calendar_sign_in;
pub mod graph_calendar;

use mobius_workspace::calendar;
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &calendar::Calendar, emit: &crate::bridge::Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let result = kept.run(tool, args).map(Value::String);
    if result.is_ok() && tool != "calendar.list" {
        emit("mobius:calendar-changed", json!({ "calendar": args.get("calendar").and_then(Value::as_str).unwrap_or(calendar::DEFAULT_CALENDAR), "by": "assistant" }));
    }
    result
}
