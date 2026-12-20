//! Which of the controls whose names match a name asked for is meant: plain logic, kept apart so it can be tested
//! anywhere (the walk that finds the controls is Windows' own, in computer_act.rs).

/// The kinds of control a person clicks, picks or types into, as computer.rs names them.
const ACTED_ON: &[&str] = &["button", "split button", "link", "list item", "menu item", "tab", "tree item", "check box", "radio button", "combo box", "edit", "row", "header item"];

/// Whether a control of this kind is one a person acts on, not words on the page about it.
pub fn acted_on(role: &str) -> bool {
    ACTED_ON.contains(&role)
}

/// How well a control with `name` and `role` answers a name asked for (`wanted`, already trimmed and lowercased):
/// lower is better. Controls a person acts on come first, even one whose name only holds the words ("Copper boots ×1"),
/// as asking for a name is asking for something to act on (on the PC a game's sentence "Click Copper boots…" was
/// clicked twice instead of the item). Then the name that is exactly the words, then the shorter name. `None` where
/// the name does not hold the words at all.
pub fn rank(name: &str, role: &str, wanted: &str) -> Option<(bool, bool, usize)> {
    let its = name.trim().to_lowercase();
    let exact = its == wanted;
    if !exact && (wanted.is_empty() || !its.contains(wanted)) {
        return None;
    }
    Some((!acted_on(role), !exact, its.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_button_comes_before_the_sentence_that_names_it() {
        let wanted = "copper boots";
        let mut found = vec![("Click Copper boots to equip them", "text"), ("Copper boots ×1", "button"), ("Copper boots", "text"), ("Copper boots", "list item"), ("Iron sword", "button")];
        found.retain(|(n, r)| rank(n, r, wanted).is_some());
        found.sort_by_key(|(n, r)| rank(n, r, wanted));
        assert_eq!(found, vec![("Copper boots", "list item"), ("Copper boots ×1", "button"), ("Copper boots", "text"), ("Click Copper boots to equip them", "text")]);
    }

    #[test]
    fn nothing_matches_an_empty_name_but_itself() {
        assert_eq!(rank("", "button", ""), Some((false, false, 0)));
        assert_eq!(rank("Save", "button", ""), None);
    }
}
