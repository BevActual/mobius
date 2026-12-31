//! How the app looks. The ranges here are the same as `AppearanceSettings` in the shared TypeScript package.
use std::path::PathBuf;

use serde_json::{Value, json};

use crate::settings::{Field, Settings, in_range, is_flag, one_of};

pub const RIGHT_WIDTH: (f64, f64, f64) = (300.0, 640.0, 340.0);

/// The person's row of apps, before they change it. Its `sidebarApps` setting says which and in what order, and takes any app.
pub const SIDEBAR_APPS: [&str; 10] = ["agent", "search", "browser", "mail", "notes", "docs", "sheets", "slides", "tasks", "calendar"];

const MAX_ROW_APPS: usize = 60;

fn is_app_list(v: &Value) -> bool {
    let Some(items) = v.as_array() else { return false };
    let mut seen = Vec::new();
    !items.is_empty()
        && items.len() <= MAX_ROW_APPS
        && items.iter().all(|item| match item.as_str() {
            // By its shape: the window knows which apps there are, and leaves out one it doesn't have.
            Some(id) if (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && !seen.contains(&id) => {
                seen.push(id);
                true
            }
            _ => false,
        })
}

/// A note, task list or web page kept one click away in the sidebar.
pub const MAX_FAVOURITES: usize = 8;

fn is_favourites(v: &Value) -> bool {
    let Some(items) = v.as_array() else { return false };
    items.len() <= MAX_FAVOURITES
        && items.iter().all(|item| {
            let text = |key: &str, max: usize| item.get(key).and_then(Value::as_str).is_some_and(|s| !s.is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control));
            item.as_object().is_some_and(|o| o.len() == 3) && matches!(item.get("kind").and_then(Value::as_str), Some("note" | "list" | "page")) && text("id", 2000) && text("title", 120)
        })
}

/// The note page web clippings go to: a page path ending in .md, or empty for the Clippings page.
fn is_clippings_page(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.is_empty() || (s.ends_with(".md") && s.chars().count() <= 500 && !s.chars().any(char::is_control)))
}

static FIELDS: [Field; 16] = [
    Field { name: "theme", default: || json!("system"), check: |v| one_of(v, &["system", "light", "mid", "dark", "cool"]) },
    Field { name: "zoom", default: || json!(1), check: |v| in_range(v, 0.75, 2.0) },
    Field { name: "chatTextScale", default: || json!(1), check: |v| in_range(v, 0.85, 1.4) },
    Field { name: "chatFont", default: || json!("system"), check: |v| one_of(v, &["system", "serif", "mono"]) },
    Field { name: "textDirection", default: || json!("auto"), check: |v| one_of(v, &["auto", "ltr", "rtl"]) },
    Field { name: "density", default: || json!("comfortable"), check: |v| one_of(v, &["comfortable", "compact"]) },
    Field { name: "toolSteps", default: || json!("show"), check: |v| one_of(v, &["show", "hide-finished"]) },
    // Whether list views show their key-hint bar.
    Field { name: "keyHints", default: || json!(true), check: is_flag },
    // Whether the panels sit apart on the frame (rounded, with gaps) or flush.
    Field { name: "panelGaps", default: || json!(true), check: is_flag },
    Field { name: "resumeLast", default: || json!(true), check: is_flag },
    Field { name: "rightSidebar", default: || json!("attached"), check: |v| one_of(v, &["attached", "floating"]) },
    // Kept for older saved files; Mobius now always sits in the right panel, beside the work.
    Field { name: "agentPlace", default: || json!("beside"), check: |v| one_of(v, &["sidebar", "beside"]) },
    Field { name: "rightWidth", default: || json!(RIGHT_WIDTH.2), check: |v| in_range(v, RIGHT_WIDTH.0, RIGHT_WIDTH.1) },
    // Which apps the sidebar lists, in order. At least one; each once.
    // Search folded into Ctrl+K: still allowed in a saved list, but no longer in a new one.
    Field { name: "sidebarApps", default: || json!(SIDEBAR_APPS.iter().filter(|a| **a != "search").collect::<Vec<_>>()), check: is_app_list },
    // Notes, task lists and web pages pinned under the apps, in order.
    Field { name: "favourites", default: || json!([]), check: is_favourites },
    // Where text saved from a web page goes. Empty: a page called Clippings, made when first needed.
    Field { name: "clippingsPage", default: || json!(""), check: is_clippings_page },
];

pub fn open(file: PathBuf) -> Settings {
    Settings::open(file, &FIELDS)
}

pub fn defaults() -> Value {
    Value::Object(FIELDS.iter().map(|f| (f.name.to_owned(), (f.default)())).collect())
}
