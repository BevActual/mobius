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
        ("tasks", "renameList") => Some((format!("tasks/{was}.md"), format!("tasks/{}.md", said("name")?))),
        ("sheets", "renameWorkbook") => Some((format!("sheets/{was}"), format!("sheets/{}", said("name").or_else(|| said("workbook"))?))),
        (_, "move" | "renameNotebook") => {
            let folder = pages_folder(namespace)?;
            Some((format!("{folder}/{was}"), format!("{folder}/{}", if method == "move" { said("path")? } else { said("name")? })))
        }
        _ => None,
    }
}

impl Bridge {
    /// After a call from the window: what it moved is told.
    pub(super) fn tell_moved(&self, namespace: &str, method: &str, args: &[Value], out: &Out) {
        if let Ok(answer) = out && let Some((from, to)) = moved_by(namespace, method, args, answer) {
            // A database kept as a list is another file; it is held by the same name either way.
            let list = |path: &str| path.strip_suffix(".sqlite").filter(|_| namespace == "databases").map(|name| format!("{name}.list.json"));
            let too = list(&from).zip(list(&to));
            self.moved(&[Some((from, to)), too].into_iter().flatten().collect::<Vec<_>>());
        }
    }

    /// These are somewhere else now, told in the order they moved.
    pub(super) fn moved(&self, pairs: &[(String, String)]) {
        let pairs: Vec<&(String, String)> = pairs.iter().filter(|(from, to)| from != to).collect();
        if pairs.is_empty() {
            return;
        }
        for (from, to) in &pairs {
            let _ = self.ways.moved(from, to);
            self.brought.moved(from, to);
        }
        (self.emit)("mobius:moved", json!({ "moves": pairs.iter().map(|(from, to)| json!({ "from": from, "to": to })).collect::<Vec<_>>() }));
    }
}
