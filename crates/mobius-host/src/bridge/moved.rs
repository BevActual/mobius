//! Something in the workspace that got another name or place: told once, with both paths, whichever app or tool did it.
//! What holds a thing by its path (tabs, a space's things, a task made from a page, another way's copy) follows it.
use super::*;

/// The folder a namespace of page calls keeps its pages in.
fn pages_folder(namespace: &str) -> Option<&'static str> {
    mobius_apps::things().find(|t| (t.page || t.calls == "wiki") && t.calls == namespace).map(|t| t.folder.as_str())
}

/// What a call from the window moved: where it was and where it is, in the workspace.
fn moved_by(namespace: &str, method: &str, args: &[Value], answer: &Value) -> Option<(String, String)> {
    if answer["ok"] == false {
        return None;
    }
    let was = args.first()?.as_str()?;
    let said = |key: &str| answer[key].as_str();
    match (namespace, method) {
        ("files", "rename" | "move") => Some((was.to_owned(), said("path")?.to_owned())),
        ("photos", "rename" | "move") => Some((format!("photos/{was}"), format!("photos/{}", said("path")?))),
        ("paint", "rename") => Some((format!("canvas/{was}.ora"), format!("canvas/{}.ora", said("name")?))),
        ("databases", "rename") => Some((format!("databases/{was}.sqlite"), format!("databases/{}.sqlite", said("name")?))),
        ("code", "folderIsAt") => Some((format!("code/{was}"), format!("code/{}", said("name")?))),
        ("tasks", "renameList") => Some((format!("tasks/{was}.md"), format!("tasks/{}.md", said("name")?))),
        ("sheets", "renameWorkbook") => Some((format!("sheets/{was}"), format!("sheets/{}", said("name").or_else(|| said("workbook"))?))),
        (_, "move" | "renameNotebook") => {
            let folder = pages_folder(namespace)?;
            Some((format!("{folder}/{was}"), format!("{folder}/{}", if method == "move" { said("path")? } else { said("name")? })))
        }
        _ => None,
    }
}

/// What a call from the window moved, by its answer.
pub(super) fn told_by(namespace: &str, method: &str, args: &[Value], out: &Out) -> Vec<(String, String)> {
    let Some((from, to)) = out.as_ref().ok().and_then(|answer| moved_by(namespace, method, args, answer)) else { return Vec::new() };
    // A database kept as a list is another file; it is held by the same name either way.
    let list = |path: &str| path.strip_suffix(".sqlite").filter(|_| namespace == "databases").map(|name| format!("{name}.list.json"));
    let too = list(&from).zip(list(&to));
    [Some((from, to)), too].into_iter().flatten().collect()
}

/// What Mobius's own tool moved, by what it said.
pub(super) fn by_tool(tool: &str, said: &str) -> Vec<(String, String)> {
    if !matches!(tool, "files.move" | "files.rename") {
        return Vec::new();
    }
    let said: Value = serde_json::from_str(said).unwrap_or_default();
    said["moved"].as_array().into_iter().flatten().filter_map(|m| Some((m["from"].as_str()?.to_owned(), m["to"].as_str()?.to_owned()))).collect()
}

/// How many moves are remembered, the oldest going first.
const REMEMBERED: usize = 400;

/// The paths a call from the window may mean by the thing it names, each as the folder and the ending its name stands
/// between, and how many of its words name it. None for something new or back from the Trash: that has no path yet.
fn named_by(namespace: &str, method: &str, args: &[Value]) -> Vec<(String, &'static str, usize)> {
    if ["create", "import", "restore", "add", "new"].iter().any(|v| method.starts_with(v)) {
        return Vec::new();
    }
    let one = |folder: &str, end: &'static str| (format!("{folder}/"), end, 1);
    let second = args.get(1).is_some_and(Value::is_string);
    match namespace {
        "sheets" if second => vec![("sheets/".to_owned(), ".csv", 2), one("sheets", "")],
        "sheets" => vec![one("sheets", "")],
        "code" if second && matches!(method, "read" | "save") => vec![("code/".to_owned(), "", 2)],
        "databases" => vec![one("databases", ".sqlite"), one("databases", ".list.json")],
        "paint" => vec![one("canvas", ".ora")],
        "photos" => vec![one("photos", "")],
        // A page, by its file: what is searched for is not one.
        _ if args.first().and_then(Value::as_str).is_some_and(|a| a.contains('/') || a.ends_with(".md")) => pages_folder(namespace).map(|folder| one(folder, "")).into_iter().collect(),
        _ => Vec::new(),
    }
}

/// Where the thing at `path` went, by the moves in the order they were made. None when it did not move.
fn went(moves: &std::collections::VecDeque<(String, String)>, path: &str) -> Option<String> {
    let mut at = path.to_owned();
    for (from, to) in moves {
        if let Some(rest) = at.strip_prefix(from.as_str()).filter(|rest| rest.is_empty() || rest.starts_with('/')) {
            at = format!("{to}{rest}");
        }
    }
    (at != path).then_some(at)
}

impl Bridge {
    /// Code's projects are still known when another program renamed their folders: each is found under its new name, and
    /// what names it follows, before the call that may still use the old one is answered.
    pub(super) fn follow_code(&self, method: &str, args: &[Value]) {
        let pairs: Vec<(String, String)> = self.code.follow().into_iter().map(|(from, to)| (format!("code/{from}"), format!("code/{to}"))).collect();
        self.remember_moved(&pairs);
        self.moved(&pairs);
        if let ("tree" | "read" | "save", Some(project)) = (method, args.first().and_then(Value::as_str)) {
            self.code.note(project);
        }
    }

    /// The words of a call from the window about something that has moved since the window last heard, with its path now:
    /// a save on its way while Mobius gives the page another name would else make the old file again and leave the new one
    /// without the words. None when the thing is where the call says, or is nowhere.
    pub(super) fn follows(&self, namespace: &str, method: &str, args: &[Value]) -> Option<Vec<Value>> {
        let moves = lock(&self.went);
        if moves.is_empty() {
            return None;
        }
        let root = self.workspace.root();
        named_by(namespace, method, args).into_iter().find_map(|(folder, end, words)| {
            let name = args.iter().take(words).map(Value::as_str).collect::<Option<Vec<_>>>()?.join("/");
            let path = format!("{folder}{name}{end}");
            if root.join(&path).exists() {
                return None;
            }
            let now = went(&moves, &path).filter(|now| root.join(now).exists())?;
            let name = now.strip_prefix(&folder)?.strip_suffix(end)?;
            let mut said = args.to_vec();
            for (i, word) in name.splitn(words, '/').enumerate() {
                said[i] = json!(word);
            }
            Some(said)
        })
    }

    /// Whether a call must not cross a move of the same thing: from the look at where it is to the end of the save, and
    /// from the move to its being remembered.
    pub(super) fn takes_a_turn(method: &str) -> bool {
        matches!(method, "save" | "saveBytes" | "saveEdits" | "rename" | "move" | "renameNotebook" | "renameWorkbook")
    }

    /// These are somewhere else now, told in the order they moved. Remembered (`remember_moved`) by whoever moved them.
    pub(super) fn moved(&self, pairs: &[(String, String)]) {
        let pairs: Vec<&(String, String)> = pairs.iter().filter(|(from, to)| from != to).collect();
        if pairs.is_empty() {
            return;
        }
        for (from, to) in &pairs {
            let _ = self.ways.moved(from, to);
            self.brought.moved(from, to);
        }
        self.cards_follow(&pairs.iter().map(|&p| p.clone()).collect::<Vec<_>>());
        (self.emit)("mobius:moved", json!({ "moves": pairs.iter().map(|(from, to)| json!({ "from": from, "to": to })).collect::<Vec<_>>() }));
    }
    /// Notes where the things these moved are now, when someone renamed or moved them again: their new places are empty.
    /// `start` is the checkpoint before the first of these moves.
    pub(super) fn went_on(&self, mut moves: crate::assistant::going_back::Moves, start: &str) -> crate::assistant::going_back::Moves {
        let root = self.workspace.root();
        let gone: Vec<String> = moves.files.iter().chain(&moves.folders).map(|(_, to)| to.clone()).filter(|to| !root.join(to).exists()).collect();
        if gone.is_empty() {
            return moves;
        }
        // What is remembered since Mobius opened has the person's moves too; the log of checkpoints has Mobius's from before.
        let known = self.moves_so_far();
        let noted = self.workspace.noted_moves(start, None).unwrap_or_default();
        moves.on = gone.into_iter().filter_map(|to| [&known, &noted].into_iter().find_map(|l| after_landing(l, &to).filter(|now| root.join(now).exists())).map(|now| (to, now))).collect();
        moves
    }

    /// What moved since Mobius opened, oldest first.
    pub(super) fn moves_so_far(&self) -> Vec<(String, String)> {
        lock(&self.went).iter().cloned().collect()
    }

    /// Kept for `follows`, in the order they moved.
    pub(super) fn remember_moved(&self, pairs: &[(String, String)]) {
        let mut moves = lock(&self.went);
        moves.extend(pairs.iter().filter(|(from, to)| from != to).cloned());
        while moves.len() > REMEMBERED {
            moves.pop_front();
        }
    }
}

/// Where what came to `path` last is after the moves made since then.
fn after_landing(moves: &[(String, String)], path: &str) -> Option<String> {
    let landed = |(_, to): &(String, String)| path.strip_prefix(to.as_str()).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
    let from = moves.iter().rposition(landed).map_or(0, |i| i + 1);
    went(&moves[from..].iter().cloned().collect(), path)
}

#[cfg(test)]
mod tests {
    use super::{after_landing, went};

    #[test]
    fn what_was_there_before_is_not_followed() {
        let moves = [("R", "Old"), ("f", "R"), ("R", "RR"), ("RR", "X"), ("y", "RR")].map(|(a, b)| (a.to_owned(), b.to_owned()));
        assert_eq!(after_landing(&moves, "R").as_deref(), Some("X"));
        assert_eq!(after_landing(&moves[..2], "R"), None);
        assert_eq!(after_landing(&moves, "RR"), None);
    }

    #[test]
    fn a_thing_is_followed_through_every_move() {
        let moves = [("notes/Work/A.md", "notes/Work/B.md"), ("notes/Work", "notes/Job"), ("notes/Job/B.md", "notes/Home/B.md")].map(|(a, b)| (a.to_owned(), b.to_owned())).into();
        assert_eq!(went(&moves, "notes/Work/A.md").as_deref(), Some("notes/Home/B.md"));
        assert_eq!(went(&moves, "notes/Work/C.md").as_deref(), Some("notes/Job/C.md"));
        assert_eq!(went(&moves, "notes/Workshop/C.md"), None);
        // There and back again is not a move.
        assert_eq!(went(&[("a", "b"), ("b", "a")].map(|(a, b)| (a.to_owned(), b.to_owned())).into(), "a"), None);
    }
}
