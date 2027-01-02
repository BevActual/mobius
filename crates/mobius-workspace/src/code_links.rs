//! Folders elsewhere on the computer opened as Code projects. A linked project is listed as `code/<name>` like the
//! projects kept in the workspace, but its files stay where they are: Code edits them in place, and the agent's file
//! tools reach them through the same `code/<name>/…` paths, with checkpoints of their own (see `files::Workspace`).
//!
//! The list is kept outside the workspace (`<data>/code-links.json`), so nothing written inside the workspace, the
//! agent's tools included, can add a folder to it: only the person, choosing a folder in Code.
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};

type Res<T> = Result<T, String>;

pub const FILE: &str = "code-links.json";

/// The list beside a workspace folder: `<data>/workspace` keeps its list in `<data>/code-links.json`.
pub fn file_for(workspace: &Path) -> Option<PathBuf> {
    workspace.parent().map(|p| p.join(FILE))
}

fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text).to_owned())
}

fn real(path: &Path) -> Option<PathBuf> {
    fs::canonicalize(path).ok().map(|p| plain(&p))
}

fn read(file: &Path) -> Map<String, Value> {
    mobius_save::read_json::<Value>(&file).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

/// The linked projects, by name: each one's folder, when it is still there.
pub fn list(file: &Path) -> Vec<(String, PathBuf)> {
    let mut out: Vec<(String, PathBuf)> = read(file)
        .into_iter()
        .filter(|(name, _)| crate::code::project_ok(name))
        .filter_map(|(name, path)| path.as_str().map(PathBuf::from).filter(|p| p.is_absolute() && p.is_dir()).map(|p| (name, p)))
        .collect();
    out.sort_by_key(|(n, _)| n.to_lowercase());
    out
}

/// The folder of one linked project.
pub fn folder(file: &Path, name: &str) -> Option<PathBuf> {
    list(file).into_iter().find(|(n, _)| n == name).map(|(_, p)| p)
}

/// The folder as it really is, when it may be a linked project.
fn allowed(file: &Path, code_root: &Path, folder: &Path) -> Res<PathBuf> {
    let at = real(folder).filter(|p| p.is_dir()).ok_or("That folder isn't there.")?;
    let data = file.parent().and_then(real).ok_or("Mobius's folder isn't there.")?;
    let workspace = code_root.parent().and_then(real).unwrap_or_else(|| data.clone());
    if at.starts_with(&workspace) {
        return Err("That folder is in your workspace already: open it from the list.".into());
    }
    if workspace.starts_with(&at) || data.starts_with(&at) {
        return Err("That folder holds Mobius's own files. Choose the project's folder itself.".into());
    }
    Ok(at)
}

/// Links `folder` as a project and gives its name: the folder's own name, made unique against the projects in
/// `code_root` and the other links. A folder already linked keeps its name. Refused: a folder inside the workspace (it
/// is reachable already), or one that holds the workspace or Mobius's data (the agent would reach all of it).
pub fn link(file: &Path, code_root: &Path, folder: &Path) -> Res<String> {
    let at = allowed(file, code_root, folder)?;
    let mut links = read(file);
    let path = at.to_string_lossy().into_owned();
    if let Some((name, _)) = links.iter().find(|(_, p)| p.as_str() == Some(path.as_str())) {
        return Ok(name.clone());
    }
    let base = crate::notes::file_name_for(&at.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "Project".into()));
    let base = base.trim_start_matches('.').to_owned();
    let base = if base.is_empty() { "Project".to_owned() } else { base };
    let taken = |n: &str| links.contains_key(n) || code_root.join(n).exists();
    let mut name = base.clone();
    let mut n = 2;
    while taken(&name) {
        name = format!("{base} {n}");
        n += 1;
    }
    links.insert(name.clone(), Value::String(path));
    write(file, &links)?;
    Ok(name)
}

/// A project's folder is at `folder` now, by the same rules as [`link`]; gives the project's name, which stays unless
/// that folder is linked under another one already.
pub fn relink(file: &Path, code_root: &Path, name: &str, folder: &Path) -> Res<String> {
    let path = allowed(file, code_root, folder)?.to_string_lossy().into_owned();
    let mut links = read(file);
    let other = links.iter().find(|(n, p)| n.as_str() != name && p.as_str() == Some(path.as_str())).map(|(n, _)| n.clone());
    if other.is_some() {
        links.remove(name);
    } else {
        links.insert(name.to_owned(), Value::String(path));
    }
    write(file, &links)?;
    Ok(other.unwrap_or_else(|| name.to_owned()))
}

/// Takes a project off the list. Its folder and files stay as they are.
pub fn unlink(file: &Path, name: &str) -> Res<()> {
    let mut links = read(file);
    if links.remove(name).is_none() {
        return Err("That project isn't a linked folder.".into());
    }
    write(file, &links)
}

fn write(file: &Path, links: &Map<String, Value>) -> Res<()> {
    let text = serde_json::to_string_pretty(&Value::Object(links.clone())).map_err(|e| e.to_string())?;
    mobius_save::whole(file, text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_names_and_refusals() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("data");
        let code_root = data.join("workspace").join("code");
        fs::create_dir_all(code_root.join("app")).unwrap();
        let file = data.join(FILE);
        let outside = dir.path().join("elsewhere");
        fs::create_dir_all(outside.join("app")).unwrap();
        fs::create_dir_all(outside.join("other").join("app")).unwrap();

        // "app" is taken by a workspace project, so the link is "app 2"; linking it again gives the same name.
        assert_eq!(link(&file, &code_root, &outside.join("app")).unwrap(), "app 2");
        assert_eq!(link(&file, &code_root, &outside.join("app")).unwrap(), "app 2");
        assert_eq!(link(&file, &code_root, &outside.join("other/app")).unwrap(), "app 3");
        assert_eq!(list(&file).len(), 2);
        assert_eq!(folder(&file, "app 2").unwrap(), real(&outside.join("app")).unwrap());

        assert!(link(&file, &code_root, &code_root.join("app")).is_err(), "inside the workspace");
        assert!(link(&file, &code_root, dir.path()).is_err(), "holds Mobius's data");
        assert!(link(&file, &code_root, &outside.join("missing")).is_err());

        unlink(&file, "app 2").unwrap();
        assert!(folder(&file, "app 2").is_none());
        assert!(outside.join("app").is_dir(), "the folder stays");
        assert!(unlink(&file, "app 2").is_err());
    }
}
