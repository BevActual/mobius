//! A Code project's folder that another program (Explorer, git, a script) renamed while the project is open: known again
//! by what the file system calls it, which a new name does not change. Only a folder beside the old place, with the very
//! same identity, is taken for it; a copy is another folder. Anywhere else, the person says where it is.
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde_json::{Value, json};

use crate::code::{Code, path_ok, project_ok};

type Res<T> = Result<T, String>;

/// What the file system calls a folder whatever its name: its volume, its number there, and when it was made (a number
/// is used again once its folder is deleted).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Identity(u64, u64, u128);

#[cfg(unix)]
fn identity(folder: &Path) -> Option<Identity> {
    use std::os::unix::fs::MetadataExt;
    let meta = fs::metadata(folder).ok()?;
    let made = meta.created().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    Some(Identity(meta.dev(), meta.ino(), made))
}

#[cfg(windows)]
fn identity(folder: &Path) -> Option<Identity> {
    // Opened only for the look: a folder held open could not be renamed.
    let info = winapi_util::file::information(winapi_util::Handle::from_path_any(folder).ok()?).ok()?;
    Some(Identity(info.volume_serial_number(), info.file_index(), u128::from(info.creation_time().unwrap_or(0))))
}

/// The project folders used since Mobius opened: where each was, and what it is known by.
#[derive(Default)]
pub struct Seen(Mutex<HashMap<String, (PathBuf, Identity)>>);

impl Seen {
    fn held(&self) -> MutexGuard<'_, HashMap<String, (PathBuf, Identity)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn forget(&self, project: &str) {
        self.held().remove(project);
    }
}

/// The folder beside `old` that is the one known by `id`.
fn beside(old: &Path, id: Identity) -> Option<PathBuf> {
    fs::read_dir(old.parent()?).ok()?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()).find(|p| identity(p) == Some(id))
}

/// `name`, or `name 2` and so on, when something in `folder` has it: nothing there is written over.
fn free(folder: &Path, name: &str) -> PathBuf {
    let (stem, end) = name.rsplit_once('.').filter(|(stem, _)| !stem.is_empty()).map_or((name, String::new()), |(s, e)| (s, format!(".{e}")));
    (1..).map(|n| folder.join(if n == 1 { name.to_owned() } else { format!("{stem} {n}{end}") })).find(|p| fs::symlink_metadata(p).is_err()).unwrap_or_else(|| folder.join(name))
}

impl Code {
    /// Remembers what a project's folder is known by, while it is where its name says.
    pub fn note(&self, project: &str) {
        if let Ok(dir) = self.project_dir(project)
            && let Some(id) = identity(&dir)
        {
            self.seen.held().insert(project.to_owned(), (dir, id));
        }
    }

    /// Finds the projects used here whose folders got another name, and gives the ones now called something else, old name
    /// and new. A linked project keeps its name in Code, whatever its folder is called.
    pub fn follow(&self) -> Vec<(String, String)> {
        let lost: Vec<(String, PathBuf, Identity)> = self.seen.held().iter().filter(|(_, (dir, _))| !dir.is_dir()).map(|(name, (dir, id))| (name.clone(), dir.clone(), *id)).collect();
        let mut renamed = Vec::new();
        for (name, old, id) in lost {
            // Linked anew or made again under the same name: that is the project now.
            if self.project_dir(&name).is_ok() {
                self.note(&name);
                continue;
            }
            let Some(now) = beside(&old, id) else { continue };
            if old.parent() == Some(self.root()) {
                let Some(new) = now.file_name().and_then(|n| n.to_str()).filter(|n| project_ok(n)).map(str::to_owned) else { continue };
                self.seen.held().remove(&name);
                self.note(&new);
                renamed.push((name, new));
            } else if self.links.as_deref().is_some_and(|links| crate::code_links::relink(links, self.root(), &name, &now).is_ok()) {
                self.note(&name);
            }
        }
        renamed
    }

    /// The person says where a project's folder is now. `path`, the file open from it, must be there. Gives the
    /// project's name from here on.
    pub fn is_at(&self, project: &str, folder: &Path, path: Option<&str>) -> Res<String> {
        if !project_ok(project) {
            return Err("that is not a project name".into());
        }
        if let Some(path) = path
            && !(path_ok(path) && folder.join(path).is_file())
        {
            return Err(format!("{path} isn't in that folder. Choose the folder that holds the project now, or save a copy."));
        }
        let same = |a: Option<&Path>, b: &Path| a.and_then(|a| a.canonicalize().ok()).is_some_and(|a| b.canonicalize().is_ok_and(|b| a == b));
        let name = if same(folder.parent(), self.root()) {
            folder.file_name().and_then(|n| n.to_str()).filter(|n| project_ok(n)).map(str::to_owned).ok_or("Code can't open a folder with that name. Give it a plainer one first.")?
        } else {
            crate::code_links::relink(self.links.as_deref().ok_or("Folders can't be opened here.")?, self.root(), project, folder)?
        };
        self.seen.held().remove(project);
        self.note(&name);
        Ok(name)
    }
}

/// Writes what was typed in `files` (path in the project, text) to `folder`: one file under its own name, several as they
/// lie in the project, in a folder of their own. Nothing already there is written over. Gives where the copy is.
pub fn save_copies(project: &str, folder: &Path, files: &[(String, String)]) -> Res<PathBuf> {
    if files.is_empty() || !project_ok(project) || !files.iter().all(|(path, _)| path_ok(path)) {
        return Err("that cannot be saved".into());
    }
    if let [(path, text)] = files {
        let to = free(folder, path.rsplit('/').next().unwrap_or(path));
        return mobius_save::whole(&to, text).map(|()| to).map_err(|e| e.to_string());
    }
    let into = free(folder, project);
    for (path, text) in files {
        let to = into.join(path);
        fs::create_dir_all(to.parent().unwrap_or(&into)).map_err(|e| e.to_string())?;
        mobius_save::whole(&to, text).map_err(|e| e.to_string())?;
    }
    Ok(into)
}

/// What the window is told of a copy.
pub fn copied(at: &Path, files: usize) -> Value {
    json!({ "ok": true, "at": at.to_string_lossy(), "files": files })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(dir: &Path) -> Code {
        fs::create_dir_all(dir.join("workspace/code")).unwrap();
        Code::new(dir.join("workspace"))
    }

    #[test]
    fn a_renamed_project_is_followed_and_a_copy_is_not_taken_for_it() {
        let dir = tempfile::tempdir().unwrap();
        let code = code(dir.path());
        let root = code.root().to_path_buf();
        fs::create_dir(root.join("Old")).unwrap();
        fs::write(root.join("Old/a.py"), "1").unwrap();
        code.note("Old");
        assert!(code.follow().is_empty(), "it is where it was");

        // The same files in another folder are not the project.
        fs::create_dir(root.join("Copy")).unwrap();
        fs::write(root.join("Copy/a.py"), "1").unwrap();
        fs::rename(root.join("Old"), dir.path().join("away")).unwrap();
        assert!(code.follow().is_empty());

        fs::rename(dir.path().join("away"), root.join("New")).unwrap();
        assert_eq!(code.follow(), [("Old".to_owned(), "New".to_owned())]);
        assert!(code.follow().is_empty(), "told once");
        fs::rename(root.join("New"), root.join("Newer")).unwrap();
        assert_eq!(code.follow(), [("New".to_owned(), "Newer".to_owned())]);

        // A name Code can't use is not followed, and a deleted folder's number used again is another folder.
        fs::rename(root.join("Newer"), root.join(".hidden")).unwrap();
        assert!(code.follow().is_empty());
        fs::remove_dir_all(root.join(".hidden")).unwrap();
        fs::create_dir(root.join("Another")).unwrap();
        assert!(code.follow().is_empty());
    }

    #[test]
    fn a_linked_folder_is_followed_under_its_own_name() {
        let dir = tempfile::tempdir().unwrap();
        let code = code(&dir.path().join("data"));
        let site = dir.path().join("site");
        fs::create_dir(&site).unwrap();
        assert_eq!(code.link_folder(&site).unwrap()["name"], "site");
        code.note("site");
        fs::rename(&site, dir.path().join("site-v2")).unwrap();
        assert!(code.project_dir("site").is_err());
        assert!(code.follow().is_empty(), "its name in Code stays");
        assert!(code.project_dir("site").unwrap().ends_with("site-v2"));
    }

    #[test]
    fn the_person_says_where_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let code = code(&dir.path().join("data"));
        let root = code.root().to_path_buf();
        for at in [root.join("There"), dir.path().join("moved")] {
            fs::create_dir(&at).unwrap();
            fs::write(at.join("a.py"), "1").unwrap();
        }
        assert!(code.is_at("Old", &dir.path().join("moved"), Some("b.py")).unwrap_err().contains("b.py"));
        assert!(code.is_at("Old", dir.path(), None).is_err(), "it holds Mobius's own files");
        assert_eq!(code.is_at("Old", &root.join("There"), Some("a.py")).unwrap(), "There");
        // Elsewhere on the computer it is a linked folder, under the name it had.
        assert_eq!(code.is_at("Old", &dir.path().join("moved"), Some("a.py")).unwrap(), "Old");
        assert!(code.project_dir("Old").unwrap().ends_with("moved"));
    }

    #[test]
    fn copies_write_over_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let one = [("src/a.py".to_owned(), "typed".to_owned())];
        fs::write(dir.path().join("a.py"), "theirs").unwrap();
        let at = save_copies("app", dir.path(), &one).unwrap();
        assert_eq!(at, dir.path().join("a 2.py"));
        assert_eq!(fs::read_to_string(at).unwrap(), "typed");
        assert_eq!(fs::read_to_string(dir.path().join("a.py")).unwrap(), "theirs");

        let two = [one[0].clone(), ("b.py".to_owned(), "too".to_owned())];
        fs::create_dir(dir.path().join("app")).unwrap();
        let at = save_copies("app", dir.path(), &two).unwrap();
        assert_eq!(at, dir.path().join("app 2"));
        assert_eq!(fs::read_to_string(at.join("src/a.py")).unwrap(), "typed");
        assert!(save_copies("app", dir.path(), &[("../x".to_owned(), String::new())]).is_err());
    }
}
