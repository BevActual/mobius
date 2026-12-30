use super::*;
use std::fs;

struct Setup {
    _root: tempfile::TempDir,
    folder: PathBuf,
    cp: Checkpoints,
}

fn setup() -> Setup {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join("notes");
    fs::create_dir_all(&folder).unwrap();
    let cp = Checkpoints::new(root.path().join("store"));
    Setup { _root: root, folder, cp }
}

fn write(folder: &Path, name: &str, text: &str) {
    let path = folder.join(name);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}
fn read(folder: &Path, name: &str) -> Option<String> {
    fs::read_to_string(folder.join(name)).ok()
}

#[test]
fn a_step_of_a_chat_starts_git_twice() {
    let s = setup();
    write(&s.folder, "a.md", "one");
    let runs = |what: &dyn Fn()| {
        let before = s.cp.runs.load(std::sync::atomic::Ordering::Relaxed);
        what();
        s.cp.runs.load(std::sync::atomic::Ordering::Relaxed) - before
    };
    let from = s.cp.snapshot(&s.folder, "before").unwrap().unwrap().id;
    // Each start of git is 0.2 to 0.5 s on Windows, whatever the size of the workspace: `add` and `write-tree` only.
    let cost = runs(&|| {
        write(&s.folder, "a.md", "two");
        let to = s.cp.snapshot(&s.folder, "after").unwrap().unwrap().id;
        assert_eq!(s.cp.versions_between(&s.folder, &from, &to).unwrap().len(), 1);
    });
    assert_eq!(cost, 2);
    let cost = runs(&|| {
        assert!(s.cp.snapshot(&s.folder, "nothing new").unwrap().is_none());
        assert!(s.cp.last(&s.folder).unwrap().is_some());
    });
    assert_eq!(cost, 2);
}

#[test]
fn what_differs_read_here_is_what_git_says() {
    let s = setup();
    for (name, text) in [("a.md", "one"), ("b/c.md", "two"), ("b/d/e.md", "three"), ("x/y.md", "four"), ("é name.md", "five"), ("same/f.md", "six"), ("b.md", "seven")] {
        write(&s.folder, name, text);
    }
    let from = s.cp.snapshot(&s.folder, "before").unwrap().unwrap().id;
    write(&s.folder, "a.md", "one more");
    write(&s.folder, "b/d/new.md", "new");
    fs::remove_file(s.folder.join("b/c.md")).unwrap();
    write(&s.folder, "é name.md", "other");
    // A folder where a file was, and a file where a folder was.
    fs::remove_file(s.folder.join("b.md")).unwrap();
    write(&s.folder, "b.md/inside.md", "in");
    fs::remove_dir_all(s.folder.join("x")).unwrap();
    write(&s.folder, "x", "a file now");
    let to = s.cp.snapshot(&s.folder, "after").unwrap().unwrap().id;
    let (folder, id) = s.cp.prepare(&s.folder).unwrap();
    for (a, b) in [(&from, &to), (&to, &from)] {
        let mut git = s.cp.versions_by_git(&folder, &id, a, b).unwrap();
        git.sort_by(|a, b| a.0.cmp(&b.0));
        let here = s.cp.trees_differ(&s.cp.tree_of(a).unwrap(), &s.cp.tree_of(b).unwrap()).unwrap();
        assert_eq!(here, git);
        assert_eq!(here.len(), 8);
    }
    // The tree of a checkpoint made before this start of Mobius is read from the commit itself.
    let (kind, body) = s.cp.object(&to).unwrap();
    assert!(kind == "commit" && String::from_utf8_lossy(&body).starts_with(&format!("tree {}", s.cp.tree_of(&to).unwrap())));
}

#[test]
fn a_checkpoint_written_without_git_is_one_git_reads_as_its_own() {
    let s = setup();
    write(&s.folder, "a.md", "one");
    let first = s.cp.snapshot(&s.folder, "first").unwrap().unwrap();
    write(&s.folder, "a.md", "two");
    let second = s.cp.snapshot(&s.folder, "second").unwrap().unwrap();
    let git = |args: &[&str]| {
        let out = Command::new("git").args(args).env("GIT_DIR", s.cp.store()).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).into_owned()
    };
    // The same commit git would make: its id is the hash of what it says, and fsck finds nothing wrong.
    let shown = git(&["cat-file", "commit", &second.id]);
    assert!(shown.contains(&format!("parent {}\n", first.id)), "{shown}");
    assert!(shown.ends_with("\n\nsecond\n"), "{shown}");
    git(&["fsck", "--strict", "--no-dangling"]);
    let (_, id) = s.cp.prepare(&s.folder).unwrap();
    assert_eq!(git(&["rev-parse", &format!("refs/mobius/{id}")]).trim(), second.id);
    assert_eq!(s.cp.list(&s.folder, 10).unwrap().iter().map(|c| c.reason.as_str()).collect::<Vec<_>>(), ["second", "first"]);
    s.cp.restore(&s.folder, &first.id).unwrap();
    assert_eq!(read(&s.folder, "a.md").as_deref(), Some("one"));
}

#[test]
fn many_asking_at_once_share_an_answer_but_never_one_from_before_they_asked() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    let start = s.cp.snapshot(&s.folder, "start").unwrap().unwrap();
    write(&s.folder, "b.md", "b");
    let answers: Vec<Vec<String>> = std::thread::scope(|scope| {
        let asks: Vec<_> = (0..6).map(|_| scope.spawn(|| s.cp.changed_since(&s.folder, &start.id).unwrap())).collect();
        asks.into_iter().map(|a| a.join().unwrap()).collect()
    });
    assert!(answers.iter().all(|a| a == &vec!["b.md".to_owned()]), "{answers:?}");
    // A change after those answers is seen by the next question, not hidden by the kept answer.
    write(&s.folder, "c.md", "c");
    let mut next = s.cp.changed_since(&s.folder, &start.id).unwrap();
    next.sort();
    assert_eq!(next, ["b.md", "c.md"]);
    // And what differs between two saved states is the same however often it is asked.
    let end = s.cp.snapshot(&s.folder, "end").unwrap().unwrap();
    assert_eq!(s.cp.changed_between(&s.folder, &start.id, &end.id).unwrap().len(), 2);
    assert_eq!(s.cp.changed_between(&s.folder, &start.id, &end.id).unwrap().len(), 2);
}

#[test]
fn a_snapshot_is_listed_newest_first_and_an_unchanged_folder_makes_none() {
    let s = setup();
    write(&s.folder, "a.md", "one");
    let first = s.cp.snapshot(&s.folder, "first").unwrap().unwrap();
    assert_eq!(s.cp.snapshot(&s.folder, "again").unwrap(), None, "nothing changed");
    write(&s.folder, "a.md", "two");
    let second = s.cp.snapshot(&s.folder, "second").unwrap().unwrap();
    let listed = s.cp.list(&s.folder, 10).unwrap();
    assert_eq!(listed.iter().map(|c| c.reason.as_str()).collect::<Vec<_>>(), vec!["second", "first"]);
    assert_eq!((listed[0].id.clone(), listed[1].id.clone()), (second.id, first.id));
    assert!(listed[0].when > 1_700_000_000);
}

#[test]
fn a_folder_with_no_checkpoints_lists_none() {
    let s = setup();
    assert_eq!(s.cp.list(&s.folder, 10).unwrap(), vec![]);
}

#[test]
fn restore_brings_back_changed_and_deleted_files_and_removes_added_ones() {
    let s = setup();
    write(&s.folder, "a.md", "original");
    write(&s.folder, "sub/b.md", "keep me");
    let start = s.cp.snapshot(&s.folder, "start").unwrap().unwrap();
    write(&s.folder, "a.md", "the agent rewrote this");
    fs::remove_file(s.folder.join("sub/b.md")).unwrap();
    write(&s.folder, "new.md", "added by the agent");
    s.cp.restore(&s.folder, &start.id).unwrap();
    assert_eq!(read(&s.folder, "a.md").as_deref(), Some("original"));
    assert_eq!(read(&s.folder, "sub/b.md").as_deref(), Some("keep me"));
    assert_eq!(read(&s.folder, "new.md"), None);
}

#[test]
fn a_restore_can_itself_be_undone() {
    let s = setup();
    write(&s.folder, "a.md", "v1");
    let v1 = s.cp.snapshot(&s.folder, "v1").unwrap().unwrap();
    write(&s.folder, "a.md", "v2 not yet saved");
    s.cp.restore(&s.folder, &v1.id).unwrap();
    assert_eq!(read(&s.folder, "a.md").as_deref(), Some("v1"));
    let listed = s.cp.list(&s.folder, 10).unwrap();
    assert_eq!(listed[0].reason, "before restoring an earlier checkpoint", "the work in progress was saved before it was replaced");
    s.cp.restore(&s.folder, &listed[0].id).unwrap();
    assert_eq!(read(&s.folder, "a.md").as_deref(), Some("v2 not yet saved"));
}

#[test]
fn one_file_can_be_restored_without_touching_the_others() {
    let s = setup();
    write(&s.folder, "a.md", "a1");
    write(&s.folder, "b.md", "b1");
    let cp1 = s.cp.snapshot(&s.folder, "one").unwrap().unwrap();
    write(&s.folder, "a.md", "a2");
    write(&s.folder, "b.md", "b2");
    s.cp.restore_file(&s.folder, &cp1.id, "a.md").unwrap();
    assert_eq!((read(&s.folder, "a.md").as_deref(), read(&s.folder, "b.md").as_deref()), (Some("a1"), Some("b2")));
    fs::remove_file(s.folder.join("b.md")).unwrap();
    s.cp.restore_file(&s.folder, &cp1.id, "b.md").unwrap();
    assert_eq!(read(&s.folder, "b.md").as_deref(), Some("b1"), "a deleted file comes back");
}

#[test]
fn a_file_put_back_is_never_seen_empty_or_half_written() {
    let s = setup();
    let long = "line of the view\n".repeat(20_000);
    write(&s.folder, "views/Today.json", &long);
    write(&s.folder, "b.md", "b1");
    let before = s.cp.snapshot(&s.folder, "before").unwrap().unwrap();
    write(&s.folder, "views/Today.json", "the agent's version");
    write(&s.folder, "b.md", "b2");
    s.cp.snapshot(&s.folder, "the agent's turn").unwrap();
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let reader = {
        let (file, stop) = (s.folder.join("views/Today.json"), stop.clone());
        std::thread::spawn(move || {
            let mut torn = 0;
            while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                if let Ok(text) = fs::read_to_string(&file) {
                    torn += usize::from(text != "the agent's version" && text.len() != 340_000);
                }
            }
            torn
        })
    };
    // The agent's writes are atomic too (as the file tools' are), so only a restore could tear a read.
    let agent_writes = |text: &str| {
        write(&s.folder, "views/.Today.tmp", text);
        fs::rename(s.folder.join("views/.Today.tmp"), s.folder.join("views/Today.json")).unwrap();
    };
    for _ in 0..10 {
        s.cp.restore_files(&s.folder, &before.id, &["views/Today.json".to_owned()], None).unwrap();
        agent_writes("the agent's version");
    }
    s.cp.restore(&s.folder, &before.id).unwrap();
    stop.store(true, std::sync::atomic::Ordering::Relaxed);
    assert_eq!(reader.join().unwrap(), 0, "every read saw a whole version");
    assert_eq!((read(&s.folder, "views/Today.json").map(|t| t.len()), read(&s.folder, "b.md").as_deref()), (Some(340_000), Some("b1")));
    let left: Vec<_> = fs::read_dir(&s.folder).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with(".merge_file")).collect();
    assert!(left.is_empty(), "no temporary files are left: {left:?}");
}

#[test]
fn what_changed_since_a_checkpoint_is_listed() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    write(&s.folder, "b.md", "b");
    let start = s.cp.snapshot(&s.folder, "start").unwrap().unwrap();
    assert_eq!(s.cp.changed_since(&s.folder, &start.id).unwrap(), Vec::<String>::new());
    write(&s.folder, "a.md", "changed");
    write(&s.folder, "c.md", "new");
    fs::remove_file(s.folder.join("b.md")).unwrap();
    let mut changed = s.cp.changed_since(&s.folder, &start.id).unwrap();
    changed.sort();
    assert_eq!(changed, vec!["a.md", "b.md", "c.md"]);
}

#[test]
fn changes_inside_a_git_repository_or_worktree_in_the_folder_are_seen_and_put_back() {
    let s = setup();
    let project = s.folder.join("code/app");
    write(&project, "src/a.js", "one\n");
    write(&project, ".gitignore", "build/\n");
    write(&project, "build/out.js", "made\n");
    let git = |dir: &Path, args: &[&str]| {
        let out = Command::new("git").args(["-c", "user.email=t@example.com", "-c", "user.name=T"]).args(args).current_dir(dir).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    };
    git(&project, &["init", "-q", "-b", "main"]);
    git(&project, &["add", "-A"]);
    git(&project, &["commit", "-q", "-m", "start"]);
    // A worktree beside it: its .git is a file.
    git(&project, &["worktree", "add", "-q", "-b", "task", "../app task"]);
    let start = s.cp.snapshot(&s.folder, "start").unwrap().unwrap();
    write(&project, "src/a.js", "two\n");
    write(&s.folder.join("code/app task"), "src/a.js", "three\n");
    write(&project, "build/out.js", "made again\n");
    let mut changed = s.cp.changed_since(&s.folder, &start.id).unwrap();
    changed.sort();
    assert_eq!(changed, vec!["code/app task/src/a.js", "code/app/src/a.js"], "the project's own ignored files stay out");
    s.cp.restore(&s.folder, &start.id).unwrap();
    assert_eq!(read(&project, "src/a.js").as_deref(), Some("one\n"));
    assert_eq!(read(&s.folder.join("code/app task"), "src/a.js").as_deref(), Some("one\n"));
    assert!(project.join(".git/HEAD").exists(), "the repository itself is left alone");
}

#[test]
fn the_folders_own_git_and_build_output_are_never_touched_or_saved() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    write(&s.folder, ".git/config", "secret repo state");
    write(&s.folder, "node_modules/x/index.js", "junk");
    write(&s.folder, "tool.exe", "binary");
    let start = s.cp.snapshot(&s.folder, "start").unwrap().unwrap();
    write(&s.folder, ".git/config", "changed repo state");
    write(&s.folder, "node_modules/x/index.js", "changed junk");
    s.cp.restore(&s.folder, &start.id).unwrap();
    assert_eq!(read(&s.folder, ".git/config").as_deref(), Some("changed repo state"), "the folder's own git is left alone");
    assert_eq!(read(&s.folder, "node_modules/x/index.js").as_deref(), Some("changed junk"));
    assert!(!s.folder.join(".git/mobius").exists());
    assert!(s.cp.changed_since(&s.folder, &start.id).unwrap().is_empty());
}

#[test]
fn two_folders_do_not_see_each_others_checkpoints() {
    let s = setup();
    let other = s.folder.parent().unwrap().join("docs");
    fs::create_dir_all(&other).unwrap();
    write(&s.folder, "a.md", "notes");
    write(&other, "d.md", "docs");
    let mine = s.cp.snapshot(&s.folder, "notes").unwrap().unwrap();
    let theirs = s.cp.snapshot(&other, "docs").unwrap().unwrap();
    assert_eq!(s.cp.list(&s.folder, 10).unwrap().len(), 1);
    assert!(matches!(s.cp.restore(&other, &mine.id), Err(Error::BadInput(_))), "a checkpoint of another folder is refused");
    assert!(matches!(s.cp.restore(&s.folder, &theirs.id), Err(Error::BadInput(_))));
    assert_eq!(read(&other, "d.md").as_deref(), Some("docs"));
}

#[test]
fn checkpoints_of_one_store_from_several_places_at_once_all_succeed() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    let store = s._root.path().join("store");
    let workers: Vec<_> = (0..8)
        .map(|n| {
            let (store, folder) = (store.clone(), s.folder.clone());
            std::thread::spawn(move || {
                // Each its own handle on the same store, as Notes, Tasks and the file tools have.
                let cp = Checkpoints::new(store);
                for i in 0..5 {
                    fs::write(folder.join(format!("{n}-{i}.md")), "x").unwrap();
                    cp.snapshot(&folder, "at once").unwrap();
                    cp.list(&folder, 1).unwrap();
                }
            })
        })
        .collect();
    for w in workers {
        w.join().expect("no snapshot failed");
    }
}

#[test]
fn bad_ids_paths_and_folders_are_refused() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    let cp1 = s.cp.snapshot(&s.folder, "one").unwrap().unwrap();
    for bad in ["", "zzzz", "--all", "HEAD", &"a".repeat(41), "abc"] {
        assert!(matches!(s.cp.restore(&s.folder, bad), Err(Error::BadInput(_))), "{bad:?}");
    }
    for bad in ["", "../x", "/etc/passwd", "C:/x", "a/../../b", "-rf", "a\nb"] {
        assert!(matches!(s.cp.restore_file(&s.folder, &cp1.id, bad), Err(Error::BadInput(_))), "{bad:?}");
    }
    assert!(matches!(s.cp.snapshot(&s.folder.join("missing"), "x"), Err(Error::BadFolder(_))));
    assert!(matches!(s.cp.snapshot(&s.folder.join("a.md"), "x"), Err(Error::BadFolder(_))));
}

#[test]
fn the_store_cannot_live_inside_the_folder_it_protects() {
    let s = setup();
    let inside = Checkpoints::new(s.folder.join(".checkpoints"));
    write(&s.folder, "a.md", "a");
    assert!(matches!(inside.snapshot(&s.folder, "x"), Err(Error::BadFolder(_))));
}

#[test]
fn the_reason_is_kept_short_and_plain_and_listing_is_bounded() {
    let s = setup();
    write(&s.folder, "a.md", "a");
    let c = s.cp.snapshot(&s.folder, &format!("line one\nline two {}", "x".repeat(500))).unwrap().unwrap();
    assert!(c.reason.chars().count() <= 200 && !c.reason.contains('\n'));
    assert_eq!(s.cp.list(&s.folder, 0).unwrap().len(), 1, "a limit of 0 still gives the newest");
}

#[test]
fn helper_rules() {
    assert!(is_checkpoint_id("abcdef12") && !is_checkpoint_id("xyz") && !is_checkpoint_id("../.."));
    assert!(is_inner_path("a/b.md") && is_inner_path("a b.md") && !is_inner_path("a/./../b") && !is_inner_path(""));
    assert_eq!(folder_id(Path::new("C:/A/b")), folder_id(Path::new("C:\\A\\b")), "slash style does not matter");
    assert_ne!(folder_id(Path::new("C:/A/b")), folder_id(Path::new("C:/A/c")));
}
