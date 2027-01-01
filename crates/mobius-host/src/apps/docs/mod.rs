//! Docs, with PDFs, page layout and the papers it cites.

pub mod comments;
pub mod papers;
pub mod papers_web;
pub mod pdf_tools;
pub mod publish_tools;
pub mod repeat;

use crate::bridge::Emit;
use mobius_workspace::notes::Notes;
use serde_json::{Map, Value, json};
use std::{collections::HashMap, sync::{Mutex, PoisonError}};

/// The answers Mobius proposes for a PDF's fields, by its path, until the window takes them.
pub type Fills = Mutex<HashMap<String, Map<String, Value>>>;

/// A tool Mobius uses in Page layout, once the core has allowed it: what is wrong with one, and what is in it.
pub fn publish_tool(kept: &Notes, args: &Value) -> Result<Value, String> {
    let path = publish_tools::path_in(args, "publish", "publication")?;
    let text = kept.read(&path)?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
    publish_tools::report(&text, &|src: &str| kept.asset_file(&path, src).is_some()).map(|v| Value::String(v.to_string()))
}

/// The answers Mobius proposes for a PDF's fields: they wait for the person.
pub fn pdf_tool(kept: &Notes, fills: &Fills, emit: &Emit, args: &Value) -> Result<Value, String> {
    let (path, values) = pdf_tools::fill_of(args)?;
    if kept.read_bytes(&path).is_err() {
        return Err(format!("There is no PDF at pdf/{path}."));
    }
    let n = values.len();
    fills.lock().unwrap_or_else(PoisonError::into_inner).insert(path.clone(), values);
    emit("mobius:pdf-fill", json!({ "path": path }));
    Ok(Value::String(format!("The answers for {n} field{} wait in the PDF app, dashed, for the person to keep or discard.", if n == 1 { "" } else { "s" })))
}
