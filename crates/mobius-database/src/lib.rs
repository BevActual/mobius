//! Database and its lists.

#[allow(clippy::module_inception)]
pub mod database;
mod db_changed;
pub(crate) mod db_links;
pub mod db_lists;
pub(crate) mod db_works;

use mobius_apps::Emit;
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &database::Databases, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let result = kept.run(tool, args);
    if result.is_ok() && matches!(tool, "db.execute" | "db.column") {
        emit("mobius:databases-changed", json!({ "name": args.get("database"), "by": "assistant" }));
    }
    result.map(Value::String)
}
