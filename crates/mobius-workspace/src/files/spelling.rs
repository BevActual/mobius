//! One way to write a folder's name. What the person allowed in an app is a rule on its folder (`notes/*`), held against
//! the path as it was written, while Windows opens `Notes/Plan.md` and `notes./Plan.md` as the same file. So a path is
//! refused unless its first folder is written as it is on the disk: what was judged is what is opened.

/// The apps' folders, for one that is not on the disk yet. app-lists.test.ts holds it against the apps.
const FOLDERS: [&str; 38] = [
    "notes", "docs", "slides", "sheets", "tasks", "calendar", "contacts", "research", "reading", "code", "databases", "designs", "boards", "photos", "canvas",
    "studio", "video", "skills", "publish", "motion", "cad", "scene", "rooms", "circuits", "play", "notebooks", "money", "health", "lab", "maps", "forms", "cards", "type", "pdf", "media", "recordings", "wiki", "views",
];

/// How the first folder of `path` has to be written, when it was written another way. `real` is its name on the disk,
/// or None when it is not there yet. Names with other letters than English ones can be kept in two ways that look the
/// same, and no app has one, so they are left alone.
pub fn written_wrong<'a>(path: &str, real: Option<&'a str>) -> Option<&'a str> {
    let first = path.split('/').next().unwrap_or_default();
    match real {
        Some(real) => (real != first && real.is_ascii()).then_some(real),
        None => FOLDERS.into_iter().find(|f| *f != first && f.eq_ignore_ascii_case(first.trim_end_matches(['.', ' ']))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_has_one_way_to_be_written() {
        // As Windows would find them: one folder, `notes`.
        for path in ["Notes/Plan.md", "NOTES/Plan.md", "notes./Plan.md", "notes /Plan.md", "NOTES~1/Plan.md", "Notes"] {
            assert_eq!(written_wrong(path, Some("notes")), Some("notes"), "{path}");
        }
        for path in ["Notes/Plan.md", "notes./Plan.md", "notes. ./Plan.md", "Circuits/A/B.json"] {
            assert!(written_wrong(path, None).is_some(), "{path}");
        }
        for (path, real) in [("notes/Plan.md", Some("notes")), ("notes/PLAN.md", Some("notes")), ("Lisbon trip/a.jpg", Some("Lisbon trip")), ("Caf\u{e9}/a.md", Some("Cafe\u{301}")), ("notes/Plan.md", None), ("Notes to self/a.md", None)] {
            assert_eq!(written_wrong(path, real), None, "{path}");
        }
    }
}
