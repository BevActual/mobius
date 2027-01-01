//! A web page's right-click menu, shown as Mobius's own menu instead of Chromium's. The engine hands over the menu it
//! would show (its items, already the ones that fit what was clicked) and a way to run the one picked; the Browser
//! draws it and answers. One menu is open at a time: a new one closes the last, unpicked.
use serde_json::{Value, json};

/// How many items a menu may have, and how long a label may be: a page cannot make the menu endless.
pub const ITEM_LIMIT: usize = 60;
pub const LABEL_LIMIT: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    /// The engine's command for it, given back when it is picked.
    pub command: i32,
    pub label: String,
    pub enabled: bool,
    pub checked: bool,
    /// A line before it (where the engine's menu has a separator).
    pub separated: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Menu {
    pub tab: String,
    /// Where it was asked for, in the page's own coordinates (CSS pixels from the page's top left corner).
    pub x: f64,
    pub y: f64,
    /// Words of the page are selected where it was asked for, so the Browser adds what can be done with them.
    pub selected: bool,
    pub items: Vec<Item>,
}

/// Runs the picked command, or nothing (`None`) when the menu closed without a pick.
pub type Pick = Box<dyn FnOnce(Option<i32>) + Send>;

/// A menu label as the engine writes it ("&Back", "Save &as…", "Fish && chips"), as it is shown: no access-key marks.
#[must_use]
pub fn plain_label(label: &str) -> String {
    let mut out = String::new();
    let mut chars = label.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '&' {
            if chars.peek() == Some(&'&') {
                chars.next();
                out.push('&');
            }
            continue;
        }
        out.push(c);
    }
    out.trim().chars().take(LABEL_LIMIT).collect()
}

/// The items worth showing: no empty labels, no separator first or twice, at most `ITEM_LIMIT`.
#[must_use]
pub fn tidy(items: Vec<Item>) -> Vec<Item> {
    let mut out: Vec<Item> = Vec::new();
    let mut line = false;
    for mut item in items {
        if item.label.is_empty() {
            continue;
        }
        item.separated = (item.separated || line) && !out.is_empty();
        line = false;
        out.push(item);
        if out.len() == ITEM_LIMIT {
            break;
        }
    }
    out
}

#[derive(Default)]
pub struct PageMenus {
    open: Option<(u64, Menu, Pick)>,
    next: u64,
}

impl PageMenus {
    #[must_use]
    pub fn new() -> PageMenus {
        PageMenus::default()
    }

    /// Opens a menu; one still open closes, unpicked. Returns its id.
    pub fn open(&mut self, menu: Menu, pick: Pick) -> u64 {
        if let Some((_, _, old)) = self.open.take() {
            old(None);
        }
        self.next += 1;
        self.open = Some((self.next, menu, pick));
        self.next
    }

    /// The person picked `command` (or closed the menu, `None`). A command the menu does not offer, or one that is
    /// greyed out, runs nothing. False when that menu is no longer open.
    pub fn answer(&mut self, id: u64, command: Option<i32>) -> bool {
        let Some((open, menu, pick)) = self.open.take() else { return false };
        if open != id {
            self.open = Some((open, menu, pick));
            return false;
        }
        let offered = command.filter(|c| menu.items.iter().any(|i| i.command == *c && i.enabled));
        pick(offered);
        true
    }

    /// The page in `tab` went away or moved on: its menu closes, unpicked. True when one was open.
    pub fn cancel_tab(&mut self, tab: &str) -> bool {
        if self.open.as_ref().is_some_and(|(_, m, _)| m.tab == tab) {
            if let Some((_, _, pick)) = self.open.take() {
                pick(None);
            }
            return true;
        }
        false
    }

    /// The open menu, for the Browser, or null.
    #[must_use]
    pub fn to_json(&self) -> Value {
        match &self.open {
            None => Value::Null,
            Some((id, m, _)) => json!({
                "id": id, "tabId": m.tab, "x": m.x, "y": m.y, "selected": m.selected,
                "items": m.items.iter().map(|i| json!({ "command": i.command, "label": i.label, "enabled": i.enabled, "checked": i.checked, "separated": i.separated })).collect::<Vec<_>>(),
            }),
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn item(command: i32, label: &str, enabled: bool) -> Item {
        Item { command, label: label.into(), enabled, checked: false, separated: false }
    }

    fn menu(tab: &str) -> Menu {
        Menu { tab: tab.into(), x: 10.0, y: 20.0, selected: false, items: vec![item(1, "Back", true), item(2, "Forward", false)] }
    }

    fn recorder() -> (Arc<Mutex<Vec<Option<i32>>>>, impl Fn() -> Pick) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        (got, move || {
            let g = g.clone();
            Box::new(move |c| g.lock().unwrap().push(c)) as Pick
        })
    }

    #[test]
    fn labels_lose_their_access_key_marks() {
        assert_eq!(plain_label("&Back"), "Back");
        assert_eq!(plain_label("Save &as…"), "Save as…");
        assert_eq!(plain_label("Fish && chips"), "Fish & chips");
        assert_eq!(plain_label(&"x".repeat(500)).len(), LABEL_LIMIT);
    }

    #[test]
    fn separators_never_lead_or_double_and_empty_labels_go() {
        let mut a = item(1, "A", true);
        a.separated = true;
        let mut b = item(2, "B", true);
        b.separated = true;
        let tidied = tidy(vec![a, item(0, "", true), b, item(3, "C", true)]);
        assert_eq!(tidied.iter().map(|i| (i.label.as_str(), i.separated)).collect::<Vec<_>>(), [("A", false), ("B", true), ("C", false)]);
        assert_eq!(tidy((0..100).map(|i| item(i, "x", true)).collect()).len(), ITEM_LIMIT);
    }

    #[test]
    fn a_pick_runs_only_an_offered_enabled_command_and_every_menu_is_answered_once() {
        let (got, pick) = recorder();
        let mut menus = PageMenus::new();
        let first = menus.open(menu("tab-1"), pick());
        assert_eq!(menus.to_json()["items"][1], json!({ "command": 2, "label": "Forward", "enabled": false, "checked": false, "separated": false }));
        let second = menus.open(menu("tab-1"), pick());
        assert!(!menus.answer(first, Some(1)), "the first closed when the second opened");
        assert!(menus.answer(second, Some(2)));
        let third = menus.open(menu("tab-1"), pick());
        assert!(menus.answer(third, Some(99)));
        let fourth = menus.open(menu("tab-1"), pick());
        assert!(menus.answer(fourth, Some(1)));
        menus.open(menu("tab-2"), pick());
        assert!(!menus.cancel_tab("tab-1"));
        assert!(menus.cancel_tab("tab-2"));
        assert_eq!(menus.to_json(), Value::Null);
        assert_eq!(*got.lock().unwrap(), [None, None, None, Some(1), None], "closed, greyed out, not offered, picked, tab gone");
    }
}
