//! Contacts: address books kept somewhere else.

pub mod contact_accounts;

use crate::bridge::Emit;
use mobius_workspace::contacts::{Contacts, DEFAULT_BOOK};
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &Contacts, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let result = kept.run(tool, args).map(Value::String);
    if result.is_ok() && tool == "contacts.save" {
        emit("mobius:contacts-changed", json!({ "book": args.get("book").and_then(Value::as_str).unwrap_or(DEFAULT_BOOK), "by": "assistant" }));
    }
    result
}
