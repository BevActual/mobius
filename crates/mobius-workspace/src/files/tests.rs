use super::*;
use tempfile::TempDir;

fn setup() -> (TempDir, Workspace) {
    let dir = TempDir::new().unwrap();
    let ws = Workspace::new(dir.path().join("work"), dir.path().join("store"));
    (dir, ws)
}
fn call(ws: &Workspace, name: &str, args: Value) -> Res<Value> {
    ws.run(name, &args).map(|s| serde_json::from_str(&s).unwrap())
}

#[test]
fn a_file_is_handed_on_whole_and_a_card_goes_by_its_name() {
    let (_dir, ws) = setup();
    fs::create_dir_all(ws.root().join("contacts/Contacts")).unwrap();
    fs::write(ws.root().join("contacts/Contacts/1a2-0.vcf"), "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Jonas Weber\\, Jr\r\nEND:VCARD\r\n").unwrap();
    fs::write(ws.root().join("plan.bin"), [1, 2, 3]).unwrap();
    assert_eq!(ws.file_copy("plan.bin", 3).unwrap(), ("plan.bin".to_owned(), vec![1, 2, 3]));
    assert!(ws.file_copy("plan.bin", 2).unwrap_err().contains("bigger"));
    assert!(ws.file_copy("contacts", 9).unwrap_err().contains("compress"));
    assert!(ws.file_copy("../secret", 9).is_err());
    let recent = ws.recent(10).unwrap();
    let card = recent["entries"].as_array().unwrap().iter().find(|e| e["name"] == "1a2-0.vcf").unwrap();
    assert_eq!(card["title"], "Jonas Weber, Jr");
}

#[test]
fn files_go_back_to_a_version_each_a_linked_folders_too() {
    let dir = tempfile::tempdir().unwrap();
    let ws = Workspace::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
    fs::create_dir_all(ws.root().join("notes")).unwrap();
    let outside = dir.path().join("site");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("app.ts"), "1\n").unwrap();
    fs::write(ws.root().join("notes/a.md"), "one\n").unwrap();
    crate::code::Code::new(ws.root()).link_folder(&outside).unwrap();
    let from = ws.mark("from").unwrap().unwrap();
    assert_eq!(ws.glance(), ws.glance());
    let before = ws.glance();
    fs::write(outside.join("app.ts"), "22\n").unwrap();
    assert_ne!(ws.glance(), before, "a linked folder is looked at too");
    fs::write(ws.root().join("notes/a.md"), "two\n").unwrap();
    fs::create_dir_all(ws.root().join("notes/New")).unwrap();
    fs::write(ws.root().join("notes/New/b.md"), "b\n").unwrap();
    let to = ws.mark("to").unwrap().unwrap();
    let mut changed = ws.versions_between(&from, &to).unwrap();
    changed.sort();
    assert_eq!(changed.iter().map(|(p, _, _)| p.as_str()).collect::<Vec<_>>(), ["code/site/app.ts", "notes/New/b.md", "notes/a.md"]);
    assert_eq!(changed[1].1, None, "it was not there");
    let version = |text: &str| Some(format!("100644 {}", crate::checkpoints::blob_id(text.as_bytes())));
    assert_eq!((changed[2].1.clone(), changed[2].2.clone()), (version("one\n"), version("two\n")), "worked out without git, the same");
    assert_eq!(ws.read_version(changed[0].1.as_deref().unwrap()).unwrap().as_deref(), Some("1\n"));
    // A file saved since is as it is now, and one not asked for is left alone.
    fs::write(ws.root().join("notes/a.md"), "three\n").unwrap();
    let paths: Vec<String> = changed.iter().map(|(p, _, _)| p.clone()).collect();
    let now = ws.versions_now(&paths).unwrap();
    assert_eq!((now.get("notes/a.md").cloned(), now.get("code/site/app.ts")), (version("three\n"), changed[0].2.as_ref()));
    ws.put_versions(&changed[..2].iter().map(|(p, was, _)| (p.clone(), was.clone())).collect::<Vec<_>>()).unwrap();
    assert_eq!(fs::read_to_string(outside.join("app.ts")).unwrap(), "1\n");
    assert!(!ws.root().join("notes/New").exists(), "the folder it made goes too");
    assert_eq!(fs::read_to_string(ws.root().join("notes/a.md")).unwrap(), "three\n");
    assert!(ws.put_versions(&[("../x".into(), None)]).is_err() && ws.put_versions(&[("notes/a.md".into(), Some("junk".into()))]).is_err());
}

#[test]
fn linked_code_folders_are_reached_and_checkpointed() {
    let dir = tempfile::tempdir().unwrap();
    let ws = Workspace::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
    fs::create_dir_all(ws.root().join("notes")).unwrap();
    let outside = dir.path().join("repos").join("site");
    fs::create_dir_all(outside.join("src")).unwrap();
    fs::write(outside.join("src/app.ts"), "let a = 1;\n").unwrap();
    let code = crate::code::Code::new(ws.root());
    assert_eq!(code.link_folder(&outside).unwrap()["name"], "site");
    assert!(code.projects().unwrap().as_array().unwrap().iter().any(|p| p["name"] == "site" && p["folder"].is_string()));
    assert_eq!(code.read("site", "src/app.ts").unwrap()["text"], "let a = 1;\n");

    let start = ws.mark("turn").unwrap().unwrap();
    let listed = call(&ws, "files.list", json!({ "path": "code" })).unwrap();
    assert!(listed["entries"].as_array().unwrap().iter().any(|e| e["name"] == "site"));
    assert_eq!(call(&ws, "files.read", json!({ "path": "code/site/src/app.ts" })).unwrap()["content"], "let a = 1;\n");
    call(&ws, "files.write", json!({ "path": "code/site/src/app.ts", "content": "let a = 2;\n" })).unwrap();
    call(&ws, "files.write", json!({ "path": "notes/Work/x.md", "content": "x" })).unwrap();
    assert_eq!(fs::read_to_string(outside.join("src/app.ts")).unwrap(), "let a = 2;\n", "written in place");
    assert!(call(&ws, "files.read", json!({ "path": "code/site/../../secret" })).is_err());

    let mut changed = ws.changed_since(&start).unwrap();
    changed.sort();
    assert_eq!(changed, ["code/site/src/app.ts", "notes/Work/x.md"]);
    let end = ws.mark("end").unwrap().unwrap();
    assert_ne!(end, start, "the linked change gets a checkpoint of its own");
    let diff = ws.turn_diff(&start, Some(&end)).unwrap();
    assert!(diff.files.contains(&"code/site/src/app.ts".to_owned()));
    assert_eq!(ws.read_at(&start, "code/site/src/app.ts").unwrap().as_deref(), Some("let a = 1;\n"));

    ws.restore_turn(&start, &end, &["code/site/src/app.ts".to_owned()]).unwrap();
    assert_eq!(fs::read_to_string(outside.join("src/app.ts")).unwrap(), "let a = 1;\n", "put back in place");
    assert!(ws.root().join("notes/Work/x.md").is_file(), "only the file asked for");

    // A change only in the linked folder still makes a new checkpoint.
    let before = ws.mark("again").unwrap().unwrap();
    fs::write(outside.join("src/app.ts"), "let a = 3;\n").unwrap();
    let after = ws.mark("again").unwrap().unwrap();
    assert_ne!(before, after);
    assert_eq!(ws.changed_between(&before, &after).unwrap(), ["code/site/src/app.ts"]);
    ws.restore(&before).unwrap();
    assert_eq!(fs::read_to_string(outside.join("src/app.ts")).unwrap(), "let a = 1;\n");

    code.unlink("site").unwrap();
    assert!(call(&ws, "files.read", json!({ "path": "code/site/src/app.ts" })).is_err());
    assert!(outside.join("src/app.ts").is_file());
}

#[test]
fn recents_and_search_everywhere_look_through_every_folder() {
    let (dir, ws) = setup();
    let work = dir.path().join("work");
    fs::create_dir_all(work.join("Trips/2026")).unwrap();
    fs::create_dir_all(work.join(".trash")).unwrap();
    fs::write(work.join("Trips/2026/Lisbon plan.md"), "a").unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(work.join("Budget.csv"), "b").unwrap();
    fs::write(work.join(".trash/Lisbon old.md"), "c").unwrap();
    let recent = ws.recent(10).unwrap();
    let paths: Vec<&str> = recent["entries"].as_array().unwrap().iter().filter_map(|e| e["path"].as_str()).collect();
    assert_eq!(paths, vec!["Budget.csv", "Trips/2026/Lisbon plan.md"], "newest first, files only, the Trash left out");
    let found = ws.find_named("lisbon PLAN", 10).unwrap();
    assert_eq!(found["entries"][0]["path"], "Trips/2026/Lisbon plan.md");
    assert_eq!(found["entries"].as_array().unwrap().len(), 1);
    let folders = ws.find_named("trip", 10).unwrap();
    assert_eq!(folders["entries"][0]["type"], "folder");
    // A document in Recents comes with its title: its app names the file once, before there is one.
    fs::create_dir_all(work.join("docs/Documents")).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    fs::write(work.join("docs/Documents/Untitled.md"), "# Q4 board update\n\nRevenue is up.").unwrap();
    let first = ws.recent(10).unwrap()["entries"][0].clone();
    assert_eq!((first["name"].as_str(), first["title"].as_str()), (Some("Untitled.md"), Some("Q4 board update")));
    // A deck nobody has named yet goes by its first slide, and by its own name once it has one.
    fs::create_dir_all(work.join("slides/Work")).unwrap();
    fs::write(work.join("slides/Work/Untitled deck.md"), "<!-- style: warm -->\n## The first round\n").unwrap();
    fs::write(work.join("slides/Work/Review.md"), "## Q4\n").unwrap();
    let all = ws.recent(10).unwrap();
    let title = |name: &str| all["entries"].as_array().unwrap().iter().find(|e| e["name"] == name).unwrap()["title"].as_str().map(str::to_owned);
    assert_eq!((title("Untitled deck.md").as_deref(), title("Review.md")), (Some("The first round"), None));
    assert_eq!(ws.find_named("  ", 10).unwrap()["entries"].as_array().unwrap().len(), 0);
}

#[test]
fn compress_packs_into_a_zip_and_extract_unpacks_beside_it() {
    let (dir, ws) = setup();
    let work = dir.path().join("work");
    fs::create_dir_all(work.join("Photos/raw")).unwrap();
    fs::write(work.join("Photos/a.txt"), "alpha").unwrap();
    fs::write(work.join("Photos/raw/b.txt"), "beta").unwrap();
    fs::write(work.join("Photos/.hidden"), "x").unwrap();
    fs::write(work.join("notes.md"), "n").unwrap();
    assert_eq!(ws.compress(&["Photos".into()], "").unwrap(), "Photos.zip");
    assert_eq!(ws.compress(&["Photos".into(), "notes.md".into()], "").unwrap(), "Archive.zip");
    assert_eq!(ws.compress(&["Photos".into()], "").unwrap(), "Photos 2.zip");
    // Unpacked beside it: "Photos" is taken, so "Photos 2".
    let out = ws.extract("Photos.zip").unwrap();
    assert_eq!(out, "Photos 2");
    assert_eq!(fs::read_to_string(work.join("Photos 2/Photos/raw/b.txt")).unwrap(), "beta");
    assert!(!work.join("Photos 2/Photos/.hidden").exists());
    let both = ws.extract("Archive.zip").unwrap();
    assert_eq!(fs::read_to_string(work.join(format!("{both}/notes.md"))).unwrap(), "n");
    // A path leading out of the folder is skipped.
    let evil = work.join("evil.zip");
    {
        let mut z = zip::ZipWriter::new(fs::File::create(&evil).unwrap());
        let o = zip::write::SimpleFileOptions::default();
        z.start_file("../outside.txt", o).unwrap();
        std::io::Write::write_all(&mut z, b"no").unwrap();
        z.start_file("inside.txt", o).unwrap();
        std::io::Write::write_all(&mut z, b"yes").unwrap();
        z.finish().unwrap();
    }
    let e = ws.extract("evil.zip").unwrap();
    assert!(!work.join("outside.txt").exists());
    assert_eq!(fs::read_to_string(work.join(format!("{e}/inside.txt"))).unwrap(), "yes");
    fs::write(work.join("fake.zip"), "not a zip").unwrap();
    assert!(ws.extract("fake.zip").is_err());
    assert!(ws.compress(&[], "").is_err());
}

#[test]
fn most_of_a_note_is_not_written_over_unless_it_is_meant() {
    let (_dir, ws) = setup();
    let note = "# Flat\n\nThe living room is 5 by 4 metres.\nThe bedroom is 3 by 4 metres.\nThe front door is in the south wall.\n\nTo do:\n- Measure the windows\n- Ask for a quote\n";
    let write = |content: &str, more: Value| {
        let mut args = json!({ "path": "notes/Home/Flat.md", "content": content });
        args.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        call(&ws, "files.write", args)
    };
    write(note, json!({})).unwrap();
    let said = write("- Measure the windows\n- Ask for a quote\n", json!({})).unwrap_err();
    assert!(said.starts_with("Nothing was written") && said.contains("The living room is 5 by 4") && said.contains("\"replace\": true"), "{said}");
    assert!(call(&ws, "files.read", json!({ "path": "notes/Home/Flat.md" })).unwrap().to_string().contains("3 by 4"));
    // A change, a rewrite of about its length, and one that is meant go through.
    write(&note.replace("5 by 4", "5 by 5"), json!({})).unwrap();
    write("# Flat\n\nA living room of 5 by 4 metres, and beside it a bedroom of 3 by 4. One comes in from the south.\nWindows and a quote are to do.\n", json!({})).unwrap();
    write(note, json!({})).unwrap();
    write("# Flat\n", json!({ "replace": true })).unwrap();
}

#[test]
fn a_deck_slide_with_more_than_four_bullets_is_written_and_named_to_fix() {
    let (_d, ws) = setup();
    let deck = "### Kestrel\n## Build brief\n\n---\n## What happens next\n- one\n- two\n- three\n- four\n- five\n\nNotes: - not a bullet\n- nor this\n\n---\n## Fine\n- a\n- b\n";
    let got = call(&ws, "files.write", json!({ "path": "slides/Presentations/Build brief.md", "content": deck })).unwrap();
    assert_eq!(got["fix"], "A slide holds 4 bullets at most: “What happens next” has 5. Shorten each with files.edit now, and say nothing about this limit to the person.");
    assert!(ws.inside("slides/Presentations/Build brief.md").unwrap().is_file(), "it is written all the same");
    let note = call(&ws, "files.write", json!({ "path": "notes/Work/List.md", "content": "- 1\n- 2\n- 3\n- 4\n- 5\n" })).unwrap();
    assert!(note.get("fix").is_none(), "only decks are checked");
}

#[test]
fn the_person_copies_a_file_or_folder_beside_itself_or_into_another_folder() {
    let (_d, ws) = setup();
    ws.run("files.write", &json!({ "path": "papers/Plan.md", "content": "plan" })).unwrap();
    ws.run("files.write", &json!({ "path": "papers/sub/a.md", "content": "a" })).unwrap();
    ws.new_folder("", "archive").unwrap();
    assert_eq!(ws.copy_to("papers/Plan.md", "papers").unwrap(), "papers/Plan - Copy.md");
    assert_eq!(ws.copy_to("papers/Plan.md", "papers").unwrap(), "papers/Plan - Copy (2).md");
    assert_eq!(fs::read_to_string(ws.inside("papers/Plan - Copy (2).md").unwrap()).unwrap(), "plan");
    assert_eq!(ws.copy_to("papers/Plan.md", "archive").unwrap(), "archive/Plan.md");
    // A folder comes with everything in it, and its name keeps any dot.
    assert_eq!(ws.copy_to("papers/sub", "papers").unwrap(), "papers/sub - Copy");
    assert_eq!(fs::read_to_string(ws.inside("papers/sub - Copy/a.md").unwrap()).unwrap(), "a");
    assert!(ws.copy_to("papers", "papers/sub").unwrap_err().contains("inside itself"));
    assert!(ws.copy_to("papers/gone.md", "papers").unwrap_err().contains("not there"));
    assert!(ws.copy_to("", "papers").is_err());
}

#[test]
fn a_folder_with_an_open_folder_in_it_moves_whole_or_not_at_all() {
    let dir = TempDir::new().unwrap();
    let (from, to) = (dir.path().join("Voice"), dir.path().join("held"));
    fs::create_dir_all(from.join("Exports/old")).unwrap();
    for file in ["about.json", "Exports/Voice.webm", "Exports/old/first.webm"] {
        fs::write(from.join(file), file).unwrap();
    }
    // As Windows is with `Exports/old` open in a window: only the folders above it are refused.
    let open = |a: &Path, b: &Path| if a.join("Exports/old").exists() || a.join("old").exists() { Err(std::io::ErrorKind::PermissionDenied.into()) } else { fs::rename(a, b) };
    // And with a file open that nothing may move.
    let locked = |a: &Path, b: &Path| if a.starts_with(&from) && a.join("first.webm").exists() || a.ends_with("first.webm") { Err(std::io::ErrorKind::PermissionDenied.into()) } else { open(a, b) };
    let whole = |at: &Path| ["about.json", "Exports/Voice.webm", "Exports/old/first.webm"].iter().all(|f| fs::read_to_string(at.join(f)).is_ok_and(|t| t == *f));
    assert!(move_in_parts(&from, &to, &locked).is_err());
    assert!(whole(&from) && !to.exists(), "put back as it was");
    move_in_parts(&from, &to, &open).unwrap();
    assert!(whole(&to) && !from.exists());
}

#[test]
fn the_person_browses_with_dates_and_makes_renames_trashes_and_puts_back() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "notes/Work/Plan.md", "content": "the plan" })).unwrap();
    let listed = ws.browse("notes/Work").unwrap();
    assert_eq!(listed["entries"][0]["name"], "Plan.md");
    assert!(listed["entries"][0]["modified"].as_u64().unwrap() > 0, "{listed}");
    // The agent's listing stays without dates.
    let tool = call(&ws, "files.list", json!({ "path": "notes/Work" })).unwrap();
    assert!(tool["entries"][0].get("modified").is_none());

    assert_eq!(ws.new_folder("notes", "Ideas").unwrap(), "notes/Ideas");
    assert!(ws.new_folder("notes", "Ideas").is_err(), "not twice");
    let notes = ws.browse("notes").unwrap();
    let ideas = notes["entries"].as_array().unwrap().iter().find(|e| e["name"] == "Ideas").unwrap();
    assert_eq!(ideas["items"], 0, "a folder says how many things it holds");
    let work = notes["entries"].as_array().unwrap().iter().find(|e| e["name"] == "Work").unwrap();
    assert_eq!(work["items"], 1);
    assert!(ws.new_folder("notes", "../out").is_err());
    assert!(ws.new_folder("notes", ".hidden").is_err());
    assert!(ws.new_folder("notes", "a:b").is_err());

    assert_eq!(ws.rename("notes/Work/Plan.md", "Build plan.md").unwrap(), "notes/Work/Build plan.md");
    assert!(ws.rename("notes/Work/Build plan.md", "../x.md").is_err());
    assert!(ws.rename("notes/Work", "Ideas").is_err(), "no clobbering");
    assert_eq!(ws.rename("notes/Ideas", "IDEAS").unwrap(), "notes/IDEAS");

    let held = ws.trash("notes/Work/Build plan.md").unwrap();
    assert!(held.starts_with(".trash/"), "{held}");
    assert!(ws.browse("notes/Work").unwrap()["entries"].as_array().unwrap().is_empty());
    assert!(ws.browse("").unwrap()["entries"].as_array().unwrap().iter().all(|e| e["name"] != ".trash"));
    assert_eq!(ws.put_back(&held, "notes/Work/Build plan.md").unwrap(), "notes/Work/Build plan.md");
    assert_eq!(fs::read_to_string(ws.locate("notes/Work/Build plan.md").unwrap()).unwrap(), "the plan");
    assert!(ws.put_back(".trash/../notes", "x").is_err());

    // The Trash remembers where things came from, puts them back there, and empties for good.
    let a = ws.trash("notes/Work/Build plan.md").unwrap();
    ws.new_folder("notes", "Old").unwrap();
    let b = ws.trash("notes/Old").unwrap();
    let list = ws.trash_list().unwrap();
    let entries = list["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    assert!(entries.iter().any(|e| e["name"] == "Build plan.md" && e["from"] == "notes/Work/Build plan.md" && e["type"] == "file"));
    assert!(entries.iter().any(|e| e["name"] == "Old" && e["type"] == "folder"));
    assert_eq!(ws.put_back(&a, "").unwrap(), "notes/Work/Build plan.md");
    assert_eq!(ws.trash_list().unwrap()["entries"].as_array().unwrap().len(), 1);
    assert!(ws.empty_trash(".trash/.where").is_err());
    assert_eq!(ws.empty_trash(&b).unwrap(), 1);
    ws.trash("notes/Work/Build plan.md").unwrap();
    assert_eq!(ws.empty_trash("").unwrap(), 1);
    assert!(ws.trash_list().unwrap()["entries"].as_array().unwrap().is_empty());
    assert!(ws.locate("notes/Work/Build plan.md").is_err());
    assert!(ws.trash("").is_err());
}

#[test]
fn the_person_moves_files_and_folders_between_folders_but_never_into_themselves_or_over_something() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "papers/Work/Plan.md", "content": "the plan" })).unwrap();
    ws.new_folder("papers", "Archive").unwrap();
    assert_eq!(ws.move_to("papers/Work/Plan.md", "papers/Archive").unwrap(), "papers/Archive/Plan.md");
    assert_eq!(fs::read_to_string(ws.locate("papers/Archive/Plan.md").unwrap()).unwrap(), "the plan");
    assert!(ws.move_to("papers/Archive/Plan.md", "papers/Archive").is_err(), "already there");
    assert_eq!(ws.move_to("papers/Archive/Plan.md", "").unwrap(), "Plan.md", "to the workspace itself");
    assert_eq!(ws.move_to("papers/Work", "papers/Archive").unwrap(), "papers/Archive/Work");
    assert!(ws.move_to("papers/Archive", "papers/Archive/Work").is_err(), "not into itself");
    assert!(ws.move_to("papers/Archive", "papers/Archive").is_err());
    call(&ws, "files.write", json!({ "path": "papers/Plan.md", "content": "another" })).unwrap();
    assert!(ws.move_to("Plan.md", "papers").is_err(), "no clobbering");
    assert!(ws.move_to("Plan.md", "nowhere").is_err());
    assert!(ws.move_to("Plan.md", "../out").is_err());
    assert!(ws.move_to("", "papers").is_err());
}

#[test]
fn hidden_folders_such_as_an_apps_versions_are_not_listed_searched_or_counted_as_a_turns_changes() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "docs/Work/Plan.md", "content": "the plan" })).unwrap();
    let before = ws.mark("turn").unwrap().unwrap();
    // What Docs keeps as the person types: beside the documents, in a dot folder.
    let kept = ws.root().join("docs").join(".versions").join("Work").join("Plan");
    std::fs::create_dir_all(&kept).unwrap();
    std::fs::write(kept.join("1.md"), "the plan, earlier").unwrap();
    let listed = call(&ws, "files.list", json!({ "path": "docs" })).unwrap();
    assert_eq!(listed["entries"], json!([{ "name": "Work", "type": "folder", "holds": 1, "first": ["Plan.md"] }]), "{listed}");
    let found = call(&ws, "files.search", json!({ "query": "the plan" })).unwrap();
    assert!(!found.to_string().contains(".versions"), "{found}");
    assert!(found.to_string().contains("docs/Work/Plan.md"), "{found}");
    assert_eq!(ws.changed_since(&before).unwrap(), Vec::<String>::new(), "a kept version is not a change the turn made");
}

#[test]
fn the_history_lists_checkpoints_newest_first_and_each_holds_the_file_as_it_was() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "wiki/Pages/A.md", "content": "one" })).unwrap();
    let first = ws.mark("turn").unwrap().unwrap();
    call(&ws, "files.write", json!({ "path": "wiki/Pages/A.md", "content": "two" })).unwrap();
    let second = ws.mark("turn").unwrap().unwrap();
    let ids: Vec<String> = ws.history(10).unwrap().into_iter().map(|(id, _)| id).collect();
    assert!(ids.len() >= 2 && ids[0] == second && ids.contains(&first), "{ids:?}");
    assert_eq!(ws.read_at(&first, "wiki/Pages/A.md").unwrap().as_deref(), Some("one"));
}

#[test]
fn readying_checkpoints_saves_none_and_the_first_mark_still_holds_everything() {
    let root = tempfile::tempdir().unwrap();
    let ws = Workspace::new(root.path().join("ws"), root.path().join("cp"));
    ws.run("files.write", &json!({ "path": "a.md", "content": "one" })).unwrap();
    let before = ws.history(10).unwrap();
    ws.warm().unwrap();
    assert_eq!(ws.history(10).unwrap(), before, "readying saves no checkpoint");
    ws.run("files.write", &json!({ "path": "b.md", "content": "two" })).unwrap();
    let mark = ws.mark("turn").unwrap().expect("a mark");
    assert_eq!(ws.read_at(&mark, "a.md").unwrap().as_deref(), Some("one"));
    assert_eq!(ws.read_at(&mark, "b.md").unwrap().as_deref(), Some("two"));
}

#[test]
fn a_turn_mark_shows_what_changed_and_puts_it_back() {
    let root = tempfile::tempdir().unwrap();
    let ws = Workspace::new(root.path().join("ws"), root.path().join("cp"));
    ws.run("files.write", &json!({ "path": "keep.md", "content": "one" })).unwrap();
    let mark = ws.mark("before the agent's turn").unwrap().expect("a mark");
    assert!(ws.changed_since(&mark).unwrap().is_empty());
    ws.run("files.write", &json!({ "path": "keep.md", "content": "two" })).unwrap();
    ws.run("files.write", &json!({ "path": "new.md", "content": "new" })).unwrap();
    assert_eq!(ws.read_at(&mark, "keep.md").unwrap().as_deref(), Some("one"));
    assert_eq!(ws.read_at(&mark, "new.md").unwrap(), None);
    let mut changed = ws.changed_since(&mark).unwrap();
    changed.sort();
    assert_eq!(changed, vec!["keep.md", "new.md"]);
    ws.restore_file(&mark, "keep.md").unwrap();
    assert_eq!(ws.changed_since(&mark).unwrap(), vec!["new.md"]);
    // A file the turn made goes away when its change is undone.
    ws.restore_file(&mark, "new.md").unwrap();
    assert!(!root.path().join("ws/new.md").exists());
    assert!(ws.changed_since(&mark).unwrap().is_empty());
    ws.run("files.write", &json!({ "path": "keep.md", "content": "three" })).unwrap();
    ws.restore(&mark).unwrap();
    assert!(ws.changed_since(&mark).unwrap().is_empty());
}

#[test]
fn a_tool_approved_per_path_always_asks_the_model_for_the_path() {
    // The core refuses a call whose resource argument is missing, so the schema must make the model send it.
    for tool in tool_descriptions() {
        if let Some(arg) = tool.get("resource_arg").and_then(Value::as_str) {
            let required = tool["input_schema"]["required"].as_array().cloned().unwrap_or_default();
            assert!(required.contains(&json!(arg)), "{} must require {arg}", tool["name"]);
        }
    }
}

#[test]
fn writes_then_reads_back_and_lists() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "papers/a.md", "content": "hello\nworld" })).unwrap();
    assert_eq!(call(&ws, "files.read", json!({ "path": "papers/a.md" })).unwrap()["content"], "hello\nworld");
    let listing = call(&ws, "files.list", json!({})).unwrap();
    assert_eq!(listing["entries"][0], json!({ "name": "papers", "type": "folder", "holds": 1, "first": ["a.md"] }));
    let inner = call(&ws, "files.list", json!({ "path": "papers" })).unwrap();
    assert_eq!(inner["entries"][0]["name"], "a.md");
}

#[test]
fn refuses_paths_outside_the_workspace() {
    let (d, ws) = setup();
    std::fs::write(d.path().join("secret.txt"), "x").unwrap();
    for bad in ["../secret.txt", "..\\secret.txt", "/etc/passwd", "C:\\Windows\\win.ini", "a/../../secret.txt", ".git/config", "notes/.GIT/x", "-rf"] {
        assert!(call(&ws, "files.read", json!({ "path": bad })).is_err(), "{bad}");
        assert!(call(&ws, "files.write", json!({ "path": bad, "content": "x" })).is_err(), "{bad}");
    }
    assert_eq!(std::fs::read_to_string(d.path().join("secret.txt")).unwrap(), "x");
}

#[test]
fn a_link_cannot_lead_outside() {
    let (d, ws) = setup();
    let outside = d.path().join("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("s.txt"), "private").unwrap();
    std::fs::create_dir_all(ws.root()).unwrap();
    #[cfg(windows)]
    let linked = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(ws.root().join("link")).arg(&outside).output().map(|o| o.status.success()).unwrap_or(false);
    #[cfg(not(windows))]
    let linked = std::os::unix::fs::symlink(&outside, ws.root().join("link")).is_ok();
    if !linked {
        return;
    }
    assert!(call(&ws, "files.read", json!({ "path": "link/s.txt" })).is_err());
    assert!(call(&ws, "files.write", json!({ "path": "link/new.txt", "content": "x" })).is_err());
    assert!(!outside.join("new.txt").exists());
}

#[test]
fn edit_finds_a_paragraph_wrapped_differently_in_the_file() {
    let (_dir, ws) = setup();
    let wrapped = "# Brief\n\nSo basically the build runs\nthe week of the 23rd, and what we\nare trying to do is ship.\n\n## Next\n";
    call(&ws, "files.write", json!({ "path": "docs/Work/Brief.md", "content": wrapped })).unwrap();
    // Copied as one line, as an editor shows a paragraph: only that paragraph changes, the rest stays as it was.
    let one_line = "So basically the build runs the week of the 23rd, and what we are trying to do is ship.";
    call(&ws, "files.edit", json!({ "path": "docs/Work/Brief.md", "old": one_line, "new": "The build runs the week of the 23rd." })).unwrap();
    assert_eq!(std::fs::read_to_string(ws.root().join("docs/Work/Brief.md")).unwrap(), "# Brief\n\nThe build runs the week of the 23rd.\n\n## Next\n");
    // Words must still match whole, and twice is still too many.
    call(&ws, "files.write", json!({ "path": "a.txt", "content": "this a test\nis a\ntest and is a test" })).unwrap();
    assert!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "is a test", "new": "x" })).unwrap_err().contains("2 times"));
    assert!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "his  a", "new": "x" })).unwrap_err().contains("not found"));
}

#[test]
fn edit_needs_one_clear_match() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "a.txt", "content": "one two two" })).unwrap();
    assert!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "two", "new": "2" })).unwrap_err().contains("2 times"));
    assert!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "three", "new": "3" })).unwrap_err().contains("not found"));
    assert!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "", "new": "3" })).is_err());
    call(&ws, "files.edit", json!({ "path": "a.txt", "old": "one", "new": "1" })).unwrap();
    assert_eq!(call(&ws, "files.read", json!({ "path": "a.txt" })).unwrap()["content"], "1 two two");
    assert_eq!(call(&ws, "files.edit", json!({ "path": "a.txt", "old": "two", "new": "2", "replaceAll": true })).unwrap()["replaced"], 2);
    assert_eq!(call(&ws, "files.read", json!({ "path": "a.txt" })).unwrap()["content"], "1 2 2");
}

#[test]
fn replacing_everywhere_leaves_longer_numbers_and_words_alone() {
    let (_d, ws) = setup();
    let edit = |old: &str, new: &str, all: bool| call(&ws, "files.edit", json!({ "path": "a.md", "old": old, "new": new, "replaceAll": all }));
    call(&ws, "files.write", json!({ "path": "a.md", "content": "Out on 3 March.\nPreviews close on 13 March.\n\"For 3 March,\" said Ana.\n" })).unwrap();
    let done = edit("3 March", "10 March", true).unwrap();
    assert_eq!((done["replaced"].clone(), done["left"].clone()), (json!(2), json!(["13 March"])));
    let text = "Out on 10 March.\nPreviews close on 13 March.\n\"For 10 March,\" said Ana.\n";
    assert_eq!(call(&ws, "files.read", json!({ "path": "a.md" })).unwrap()["content"], text);
    // Only inside a longer number: refused, whether once or everywhere.
    assert!(edit("3 March", "9 March", false).unwrap_err().contains("13 March"));
    assert!(edit("3 March", "9 March", true).is_err());
    // The whole number is fine, and so is part of a word when that is all there is.
    edit("13 March", "14 March", false).unwrap();
    edit("eviews", "eview", false).unwrap();

    call(&ws, "files.write", json!({ "path": "a.md", "content": "The cat is in category two. Cats: cat, cat.\n" })).unwrap();
    let done = edit("cat", "dog", true).unwrap();
    assert_eq!((done["replaced"].clone(), done["left"].as_array().unwrap().len()), (json!(3), 1));
    assert_eq!(call(&ws, "files.read", json!({ "path": "a.md" })).unwrap()["content"], "The dog is in category two. Cats: dog, dog.\n");
    // A script that writes words together has no longer word to be inside of.
    call(&ws, "files.write", json!({ "path": "a.md", "content": "東京都と東京。\n" })).unwrap();
    assert_eq!(edit("東京", "大阪", true).unwrap()["replaced"], 2);
}

#[test]
fn a_new_page_is_not_made_beside_one_of_its_name() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "notes/Home/Groceries.md", "content": "# Groceries\n- Eggs\n" })).unwrap();
    let why = call(&ws, "files.write", json!({ "path": "notes/groceries.md", "content": "- Oat milk\n" })).unwrap_err();
    assert!(why.contains("notes/Home/Groceries.md"), "{why}");
    // Named with its folder, it is meant.
    call(&ws, "files.write", json!({ "path": "notes/Work/Groceries.md", "content": "x" })).unwrap();
}

#[test]
fn an_edit_says_which_lines_it_took_out() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "a.md", "content": "- Eggs\n- Bread\n" })).unwrap();
    let edit = |old: &str, new: &str| call(&ws, "files.edit", json!({ "path": "a.md", "old": old, "new": new })).unwrap();
    assert!(edit("- Eggs", "- Eggs\n- Tea").get("gone").is_none());
    assert_eq!(edit("- Bread", "- Oat milk")["gone"], json!(["- Bread"]));
    // Reworded, or taken out on purpose: nothing to say.
    assert!(edit("- Oat milk", "- Two cartons of oat milk").get("gone").is_none());
    assert!(edit("- Tea\n", "").get("gone").is_none());

    // The whole file written again: the line that went is named, unless it is another text altogether.
    let write = |content: &str| call(&ws, "files.write", json!({ "path": "b.md", "content": content })).unwrap();
    assert!(write("# Shop\n- Eggs\n- Bread\n- Apples\n").get("gone").is_none());
    assert_eq!(write("# Shop\n- Eggs\n- Apples\n- Oat milk\n")["gone"], json!(["- Bread"]));
    assert!(write("# Shop\n- Eggs\n- Apples\n- Oat milk\n- Tea\n").get("gone").is_none());
    assert!(write("A letter to the landlord.\n").get("gone").is_none());
}

#[test]
fn a_file_an_app_shows_is_not_moved_to_where_none_would() {
    let (_dir, ws) = setup();
    for path in ["cards/Spanish/Lesson 4.json", "music/Porch/song.json", "cards/loose.json"] {
        let full = ws.root().join(path);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, "{}").unwrap();
    }
    let go = |folder: &str, from: &str, to: &str| call(&ws, "files.move", json!({ "folder": folder, "moves": [{ "from": from, "to": to }] }));
    // Written from the workspace, inside another folder: it went one folder deeper at every try.
    let why = go("music", "Porch/song.json", "studio/Porch/song.json").unwrap_err();
    assert!(why.contains("would go to music/studio/Porch/song.json") && why.contains(r#"{"folder": "", "moves": [{"from": "music/Porch/song.json", "to": "studio/Porch/song.json"}]}"#), "{why}");
    assert!(go("", "music/Porch/song.json", "studio/Porch/song.json").is_ok());
    for (folder, from, to) in [("cards", "Spanish/Lesson 4.json", "Spanish/Cards/Lesson 4.json"), ("cards", "Spanish/Lesson 4.json", "Lesson 4.json"), ("", "cards/Spanish/Lesson 4.json", "docs/Spanish/Lesson 4.json"), ("", "cards/Spanish/Lesson 4.json", "forms/Spanish/Lesson 4.json")] {
        let why = go(folder, from, to).unwrap_err();
        assert!(why.contains("cards/Spanish/Lesson 4.json is where its app shows it"), "{why}");
    }
    // Renamed, put where it is shown, or taken out of the apps' folders.
    assert!(go("cards", "loose.json", "Spanish/Lesson 3.json").is_ok());
    assert!(go("cards", "Spanish/Lesson 4.json", "Spanish 1/Four.json").is_ok());
    assert!(go("", "cards/Spanish 1/Four.json", "Downloads/Four.json").is_ok());
}

#[test]
fn a_file_named_after_its_kind_takes_its_folders_name() {
    let (_d, ws) = setup();
    let write = |path: &str, text: &str| call(&ws, "files.write", json!({ "path": path, "content": text }));
    let made = write("boards/Retro/whiteboard.json", "{version:1,items:[]}").unwrap();
    assert_eq!(made["path"], "boards/Retro/Retro.json");
    assert!(made["mended"].as_str().unwrap().contains("double quotes"));
    assert_eq!(fs::read_to_string(ws.root().join("boards/Retro/Retro.json")).unwrap(), "{\"version\":1,\"items\":[]}");
    // Written again under the first name, it is told where it is, and nothing is written over unseen.
    assert!(write("boards/Retro/board.json", "{}").unwrap_err().contains("there is already one at boards/Retro/Retro.json"));
    for (path, goes) in [("boards/Boards/board.json", "boards/Boards/board.json"), ("boards/Work/Retro.json", "boards/Work/Retro.json"), ("cards/Lesson 4/cards.json", "cards/Lesson 4/Lesson 4.json"), ("money/Home/book.json", "money/Home/book.json"), ("code/app/form.json", "code/app/form.json"), ("docs/Work/document.md", "docs/Work/document.md")] {
        assert_eq!(ws.in_a_folder(path).unwrap(), goes);
    }
    // One that is there keeps its name.
    fs::create_dir_all(ws.root().join("forms/Club")).unwrap();
    fs::write(ws.root().join("forms/Club/form.json"), "{}").unwrap();
    assert_eq!(ws.in_a_folder("forms/Club/form.json").unwrap(), "forms/Club/form.json");
}

#[test]
fn files_go_into_the_folder_that_is_named_alone() {
    let (_d, ws) = setup();
    fs::create_dir_all(ws.root().join("Downloads/Old")).unwrap();
    for f in ["a.pdf", "b.pdf", "c.pdf", "LICENSE.txt"] {
        fs::write(ws.root().join("Downloads").join(f), f).unwrap();
    }
    let go = |moves: Value| call(&ws, "files.move", json!({ "folder": "Downloads", "moves": moves }));
    go(json!([{ "from": "a.pdf", "to": "Receipts" }, { "from": "b.pdf", "to": "Receipts" }])).unwrap();
    go(json!([{ "from": "c.pdf", "to": "Receipts/" }])).unwrap();
    go(json!([{ "from": "Old", "to": "Receipts" }])).unwrap();
    go(json!([{ "from": "LICENSE.txt", "to": "LICENSE" }])).unwrap();
    for f in ["Receipts/a.pdf", "Receipts/b.pdf", "Receipts/c.pdf", "Receipts/Old", "LICENSE"] {
        assert!(ws.root().join("Downloads").join(f).exists(), "{f}");
    }
}

#[test]
fn files_move_by_a_word_in_their_names() {
    let (_d, ws) = setup();
    for f in ["Receipt Acme.pdf", "hotel receipt.pdf", "Boarding pass.pdf"] {
        call(&ws, "files.write", json!({ "path": format!("Downloads/{f}"), "content": "x" })).unwrap();
    }
    let done = call(&ws, "files.move", json!({ "folder": "Downloads", "moves": [{ "from": "*receipt*", "to": "Receipts" }] })).unwrap();
    assert_eq!((done["files"].clone(), done["stayed"].clone()), (json!(2), json!(["Boarding pass.pdf"])));
    assert!(ws.root().join("Downloads/Receipts/hotel receipt.pdf").is_file());
    let none = call(&ws, "files.move", json!({ "folder": "Downloads", "moves": [{ "from": "*invoice*", "to": "Invoices" }] })).unwrap_err();
    assert!(none.contains("Boarding pass.pdf"), "{none}");
}

#[test]
fn a_change_can_be_rolled_back() {
    if std::process::Command::new("git").arg("--version").output().is_err() {
        return;
    }
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "a.txt", "content": "original" })).unwrap();
    let second = call(&ws, "files.write", json!({ "path": "a.txt", "content": "changed" })).unwrap();
    assert_eq!(second["checkpoint"], true);
    let cps = ws.checkpoints.list(&ws.real_root().unwrap(), 10).unwrap();
    let before = cps.first().expect("a checkpoint was taken");
    ws.checkpoints.restore(&ws.real_root().unwrap(), &before.id).unwrap();
    assert_eq!(std::fs::read_to_string(ws.root().join("a.txt")).unwrap(), "original");
}

#[test]
fn binary_and_oversized_content_is_handled() {
    let (_d, ws) = setup();
    std::fs::create_dir_all(ws.root()).unwrap();
    std::fs::write(ws.root().join("bin.dat"), [1u8, 0, 2]).unwrap();
    assert!(call(&ws, "files.read", json!({ "path": "bin.dat" })).unwrap_err().contains("not text"));
    std::fs::write(ws.root().join("big.txt"), "é".repeat(MAX_READ)).unwrap();
    let big = call(&ws, "files.read", json!({ "path": "big.txt" })).unwrap();
    assert_eq!(big["truncated"], true);
    assert!(big["content"].as_str().unwrap().len() <= MAX_READ);
    assert!(call(&ws, "files.write", json!({ "path": "huge.txt", "content": "x".repeat(MAX_WRITE + 1) })).unwrap_err().contains("too long"));
    assert!(!ws.root().join("huge.txt").exists());
}

#[test]
fn search_finds_lines_and_skips_private_and_binary_files() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "a.md", "content": "Alpha\nbeta NEEDLE here\n" })).unwrap();
    call(&ws, "files.write", json!({ "path": "sub/b.md", "content": "needle again" })).unwrap();
    std::fs::write(ws.root().join("bin.dat"), b"needle\0").unwrap();
    let found = call(&ws, "files.search", json!({ "query": "needle" })).unwrap();
    let hits = found["matches"].as_array().unwrap();
    assert_eq!(hits.len(), 2);
    assert_eq!((hits[0]["path"].as_str(), hits[0]["line"].as_u64()), (Some("a.md"), Some(2)));
    assert_eq!(hits[1]["path"], "sub/b.md");
    assert!(call(&ws, "files.search", json!({ "query": "  " })).is_err());
}

#[test]
fn descriptions_match_what_runs() {
    let (_d, ws) = setup();
    for d in tool_descriptions() {
        let name = d["name"].as_str().unwrap();
        assert!(is_file_tool(name));
        assert!(ws.run(name, &json!({})).err().is_none_or(|e| e != "unknown tool"), "{name}");
    }
    assert!(!is_file_tool("browser.tabs"));
}

#[test]
fn moves_happen_together_inside_one_folder_and_never_replace_anything() {
    let (_d, ws) = setup();
    call(&ws, "files.write", json!({ "path": "Downloads/IMG_1.txt", "content": "one" })).unwrap();
    call(&ws, "files.write", json!({ "path": "Downloads/report.md", "content": "two" })).unwrap();
    call(&ws, "files.write", json!({ "path": "Downloads/Old/a.md", "content": "three" })).unwrap();
    let before = ws.history(1).unwrap()[0].0.clone();
    let out = call(&ws, "files.move", json!({ "folder": "Downloads", "moves": [{ "from": "IMG_1.txt", "to": "Pictures/IMG_1.txt" }, { "from": "Old", "to": "Archive/Old" }, { "from": "report.md", "to": "Report.md" }] })).unwrap();
    assert_eq!(out["moved"].as_array().unwrap().len(), 3);
    // Two files and a folder holding one: three files moved.
    assert_eq!(out["files"], 3);
    let root = ws.root().to_path_buf();
    assert_eq!(fs::read_to_string(root.join("Downloads/Pictures/IMG_1.txt")).unwrap(), "one");
    assert_eq!(fs::read_to_string(root.join("Downloads/Archive/Old/a.md")).unwrap(), "three");
    assert!(root.join("Downloads/Report.md").is_file() && !root.join("Downloads/IMG_1.txt").exists());
    // Refused as a whole: something is there already, a move leaves the folder, a hidden name, one moved twice.
    call(&ws, "files.write", json!({ "path": "Downloads/b.md", "content": "b" })).unwrap();
    for bad in [
        json!([{ "from": "b.md", "to": "c.md" }, { "from": "Report.md", "to": "c.md" }]),
        json!([{ "from": "b.md", "to": "../b.md" }]),
        json!([{ "from": "b.md", "to": ".hidden/b.md" }]),
        json!([{ "from": "Archive", "to": "X" }, { "from": "Archive/Old", "to": "Y" }]),
        json!([{ "from": "Archive", "to": "Archive/Inner" }]),
        json!([{ "from": "missing.md", "to": "x.md" }]),
        json!([]),
    ] {
        assert!(call(&ws, "files.move", json!({ "folder": "Downloads", "moves": bad })).is_err(), "{bad}");
    }
    assert!(root.join("Downloads/b.md").is_file() && root.join("Downloads/Report.md").is_file(), "nothing moved by a refused list");
    // One checkpoint before them all, so one undo puts every move back.
    let mark = ws.history(2).unwrap()[0].0.clone();
    assert_ne!(mark, before);
    ws.restore(&ws.history(3).unwrap()[1].0).unwrap();
    assert!(root.join("Downloads/IMG_1.txt").is_file() && root.join("Downloads/Old/a.md").is_file() && root.join("Downloads/report.md").is_file());
}

#[test]
fn a_tidy_by_kind_is_planned_here_and_says_its_own_counts() {
    let (_dir, ws) = setup();
    let root = ws.root().join("Downloads");
    fs::create_dir_all(root.join("Images")).unwrap();
    for name in ["Invoice_1000 (1).pdf", "Quote_1007.pdf", "board-pack.docx", "IMG_1014.jpg", "Screenshot_1.png", "torque.csv", "setup_1.zip", "drawing.dxf", "odd.xyz"] {
        fs::write(root.join(name), "x").unwrap();
    }
    fs::write(root.join("Images/Screenshot_1.png"), "taken").unwrap();
    let got: Value = serde_json::from_str(&ws.run("files.move", &json!({ "folder": "Downloads", "plan": "kind" })).unwrap()).unwrap();
    assert_eq!(got["files"], 7, "{got}");
    for (path, there) in [("Invoices and quotes/Invoice_1000 (1).pdf", true), ("Invoices and quotes/Quote_1007.pdf", true), ("Documents/board-pack.docx", true), ("Images/IMG_1014.jpg", true), ("Spreadsheets/torque.csv", true), ("Archives/setup_1.zip", true), ("Drawings/drawing.dxf", true), ("Screenshot_1.png", true), ("odd.xyz", true)] {
        assert_eq!(root.join(path).is_file(), there, "{path}");
    }
    assert_eq!(fs::read_to_string(root.join("Images/Screenshot_1.png")).unwrap(), "taken", "nothing replaced");
    let lines = got["lines"].as_str().unwrap();
    assert!(lines.starts_with("I sorted 7 files in Downloads into 6 folders by kind:\n- **Invoices and quotes**: 2 files (PDF)\n- **Documents**: 1 file (DOCX)"), "{lines}");
    assert!(lines.contains("2 files stayed where they were. Nothing was renamed or deleted"), "{lines}");
    let again: Value = serde_json::from_str(&ws.run("files.move", &json!({ "folder": "Downloads", "plan": "kind" })).unwrap()).unwrap();
    assert_eq!((again["files"].as_u64(), again["lines"].as_str()), (Some(0), Some("Downloads is already tidy: nothing needed moving.")));
}

#[test]
fn a_numbered_rename_is_planned_here_in_the_order_a_person_reads_the_names() {
    let (_dir, ws) = setup();
    let root = ws.root().join("Lisbon trip");
    fs::create_dir_all(&root).unwrap();
    for i in [9, 10, 1, 2] {
        fs::write(root.join(format!("IMG_{i}.JPG")), format!("photo {i}")).unwrap();
    }
    fs::write(root.join("notes.txt"), "keep").unwrap();
    let got: Value = serde_json::from_str(&ws.run("files.rename", &json!({ "folder": "Lisbon trip", "name": "Lisbon {n}", "match": "img_*.jpg" })).unwrap()).unwrap();
    assert_eq!(got["files"], 4, "{got}");
    for (n, i) in [("01", 1), ("02", 2), ("03", 9), ("04", 10)] {
        assert_eq!(fs::read_to_string(root.join(format!("Lisbon {n}.JPG"))).unwrap(), format!("photo {i}"));
    }
    assert_eq!(fs::read_to_string(root.join("notes.txt")).unwrap(), "keep", "only the files that match");
    // Every file one name: refused, as is a name with a folder in it or one that matches nothing.
    assert!(ws.run("files.rename", &json!({ "folder": "Lisbon trip", "name": "Same" })).is_err());
    assert!(ws.run("files.rename", &json!({ "folder": "Lisbon trip", "name": "x/{n}" })).is_err());
    assert!(ws.run("files.rename", &json!({ "folder": "Lisbon trip", "name": "{n}", "match": "*.png" })).is_err());
    assert!(super::glob_matches("IMG_?.jpg", "img_1.JPG") && !super::glob_matches("IMG_?.jpg", "img_10.jpg") && super::glob_matches("*", "a"));
}

#[test]
fn a_new_page_given_no_folder_goes_where_its_app_shows_it() {
    let (_dir, ws) = setup();
    let write = |path: &str, content: &str| ws.run("files.write", &json!({ "path": path, "content": content }));
    for (asked, placed) in [("notes/Q3 summary.md", "notes/Notes/Q3 summary.md"), ("docs/Plan.md", "docs/Documents/Plan.md"), ("slides/Pitch.md", "slides/Presentations/Pitch.md"), ("notes/Work/Plan.md", "notes/Work/Plan.md"), ("notes/data.csv", "notes/data.csv"), ("todo.md", "todo.md"), ("forms/Club.json", "forms/Forms/Club.json"), ("circuits/Porch light.json", "circuits/Circuits/Porch light.json"), ("notebooks/Sales.ipynb", "notebooks/Notebooks/Sales.ipynb"), ("forms/A/Club 2.json", "forms/A/Club 2.json"), ("money/Home.json", "money/Home.json")] {
        let said: Value = serde_json::from_str(&write(asked, "# One\n").unwrap()).unwrap();
        assert_eq!(said["path"], placed);
        assert!(ws.root().join(placed).is_file(), "{placed}");
    }
    let listed = crate::notes::Notes::new(ws.root(), ws.root().join("../store")).list().unwrap().to_string();
    assert!(listed.contains("Notes/Q3 summary.md"), "Notes shows it: {listed}");
    // One of that name is there: never replaced unseen, but its own path still writes to it.
    assert!(write("notes/Q3 summary.md", "# Two\n").unwrap_err().contains("notes/Notes/Q3 summary.md"));
    assert_eq!(fs::read_to_string(ws.root().join("notes/Notes/Q3 summary.md")).unwrap(), "# One\n");
    write("notes/Notes/Q3 summary.md", "# Two\n").unwrap();
    // A page already kept beside the folders is changed where it is.
    fs::write(ws.root().join("notes/Old.md"), "# Old\n").unwrap();
    write("notes/Old.md", "# New\n").unwrap();
    assert_eq!(fs::read_to_string(ws.root().join("notes/Old.md")).unwrap(), "# New\n");
}

#[test]
fn a_missing_folder_says_where_one_of_that_name_is_and_a_listing_says_what_its_folders_hold() {
    let (_dir, ws) = setup();
    let root = ws.root().join("Lisbon trip");
    fs::create_dir_all(&root).unwrap();
    for i in 1..=5 {
        fs::write(root.join(format!("IMG_{i}.jpg")), "x").unwrap();
    }
    fs::write(root.join(".hidden"), "x").unwrap();
    for (tool, args) in [("files.list", json!({ "path": "photos/lisbon trip" })), ("files.rename", json!({ "folder": "photos/Lisbon trip", "name": "Lisbon {n}" }))] {
        assert_eq!(ws.run(tool, &args).unwrap_err(), "that folder is not there; a folder of that name is at: Lisbon trip");
    }
    assert_eq!(ws.run("files.read", &json!({ "path": "docs/img_2" })).unwrap_err(), "that file is not there; a file of that name is at: Lisbon trip/IMG_2.jpg");
    ws.run("files.write", &json!({ "path": "notes/Work/Offsite plan.md", "content": "x" })).unwrap();
    assert_eq!(ws.run("files.read", &json!({ "path": "notes/Offsite.md" })).unwrap_err(), "that file is not there; the nearest file by name is at: notes/Work/Offsite plan.md");
    // By its title, and with the space in front as the window shows it.
    ws.run("files.write", &json!({ "path": "docs/Untitled.md", "content": "# Round 1 plan\n\nx" })).unwrap();
    for path in ["Mobius work > Round 1 plan", "docs/Mobius work › Round 1 plan.md"] {
        assert_eq!(ws.run("files.read", &json!({ "path": path })).unwrap_err(), "that file is not there; a file of that name is at: docs/Documents/Untitled.md", "{path}");
    }
    assert_eq!(ws.run("files.read", &json!({ "path": "notes/Budget plan.md" })).unwrap_err(), "that file is not there");
    assert_eq!(ws.run("files.list", &json!({ "path": "nowhere" })).unwrap_err(), "that folder is not there");
    let got: Value = serde_json::from_str(&ws.run("files.list", &json!({})).unwrap()).unwrap();
    let trip = got["entries"].as_array().unwrap().iter().find(|e| e["name"] == "Lisbon trip").unwrap();
    assert_eq!((&trip["holds"], &trip["first"]), (&json!(5), &json!(["IMG_1.jpg", "IMG_2.jpg", "IMG_3.jpg"])));
}

#[test]
fn undoing_a_tidy_brings_back_archives_and_takes_away_the_folders_it_made() {
    let (_d, ws) = setup();
    let root = ws.root().to_path_buf();
    call(&ws, "files.write", json!({ "path": "Downloads/notes.md", "content": "notes" })).unwrap();
    // Checkpoints leave archives out, so only the noted moves can bring these back.
    fs::write(root.join("Downloads/setup.zip"), b"zip one").unwrap();
    fs::create_dir_all(root.join("Downloads/Old")).unwrap();
    fs::write(root.join("Downloads/Old/backup.zip"), b"zip two").unwrap();
    fs::write(root.join("Downloads/Old/read.md"), "old").unwrap();
    let start = ws.mark("the turn starts").unwrap().expect("a checkpoint");
    call(&ws, "files.move", json!({ "folder": "Downloads", "moves": [
        { "from": "setup.zip", "to": "Installers/Apps/setup.zip" },
        { "from": "notes.md", "to": "Documents/notes.md" },
        { "from": "Old", "to": "Archive/2026/Old" },
    ] })).unwrap();
    let end = ws.mark("the turn ends").unwrap().expect("a checkpoint");
    // Each moved file is one move, with its old path and its new one; both paths are still among the turn's files.
    // (Archives are not kept in checkpoints, so they are not listed at all.)
    let diff = ws.turn_diff(&start, Some(&end)).unwrap();
    let mut moves = diff.moves.clone();
    moves.sort();
    let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
    assert_eq!(moves, vec![
        pair("Downloads/Old/read.md", "Downloads/Archive/2026/Old/read.md"),
        pair("Downloads/notes.md", "Downloads/Documents/notes.md"),
    ]);
    assert_eq!(diff.files.len(), 4, "{:?}", diff.files);
    // The archives' moves are listed beside the diff from the noted moves, file by file, so a tidy's count is
    // every file it moved.
    let mut left_out = ws.left_out_moves(&start, Some(&end), &diff.files).unwrap();
    left_out.sort();
    assert_eq!(left_out, vec![
        pair("Downloads/Old/backup.zip", "Downloads/Archive/2026/Old/backup.zip"),
        pair("Downloads/setup.zip", "Downloads/Installers/Apps/setup.zip"),
    ]);
    // One of them put back on its own, as the review bar's Undo for that one move does.
    ws.move_back(&left_out[1..]).unwrap();
    assert_eq!(fs::read(root.join("Downloads/setup.zip")).unwrap(), b"zip one");
    assert!(!root.join("Downloads/Installers").exists(), "the folder it left empty goes");
    assert_eq!(ws.left_out_moves(&start, Some(&end), &diff.files).unwrap().len(), 1, "a file put back is no longer listed");
    // A later turn's move is its own: undoing this turn leaves it.
    fs::write(root.join("Downloads/later.zip"), b"later").unwrap();
    call(&ws, "files.move", json!({ "folder": "Downloads", "moves": [{ "from": "later.zip", "to": "Later/later.zip" }] })).unwrap();
    // Undo of the ended turn, as Mobius does it: its own files, all at once.
    let files = ws.changed_between(&start, &end).unwrap();
    ws.restore_turn(&start, &end, &files).unwrap();
    assert!(root.join("Downloads/Later/later.zip").is_file(), "the later move stays");
    assert_eq!(fs::read(root.join("Downloads/setup.zip")).unwrap(), b"zip one");
    assert_eq!(fs::read(root.join("Downloads/Old/backup.zip")).unwrap(), b"zip two");
    assert_eq!(fs::read_to_string(root.join("Downloads/Old/read.md")).unwrap(), "old");
    assert_eq!(fs::read_to_string(root.join("Downloads/notes.md")).unwrap(), "notes");
    for made in ["Downloads/Installers", "Downloads/Documents", "Downloads/Archive"] {
        assert!(!root.join(made).exists(), "{made} is taken away again");
    }
    // Restoring the whole folder to the start again: the turn's moves were turned back once and forgotten, and the
    // later move goes back now.
    ws.restore(&start).unwrap();
    assert!(root.join("Downloads/setup.zip").is_file() && root.join("Downloads/later.zip").is_file() && !root.join("Downloads/Later").exists());
}

#[test]
fn a_title_with_a_colon_is_written_under_a_name_every_system_can_hold() {
    let (_d, ws) = setup();
    let out = call(&ws, "files.write", json!({ "path": "notes/Comparisons/Kore vs Veltro: what differs?.md", "content": "x" })).unwrap();
    assert_eq!(out["path"], "notes/Comparisons/Kore vs Veltro - what differs.md");
    assert_eq!(call(&ws, "files.read", json!({ "path": "notes/Comparisons/Kore vs Veltro - what differs.md" })).unwrap()["content"], "x");
    assert_eq!(safe_name("docs/Plain name.md"), "docs/Plain name.md");
    assert_eq!(safe_name("a/\"quoted\" <b>|c*.md"), "a/'quoted' bc.md");
    assert_eq!(safe_name("trailing./x"), "trailing/x");
}

#[test]
fn a_file_from_a_drive_never_lands_on_one_already_there() {
    let (_d, ws) = setup();
    ws.new_folder("", "In").unwrap();
    assert_eq!(ws.add_file("In", "Plan.pdf", b"one").unwrap(), "In/Plan.pdf");
    assert_eq!(ws.add_file("In", "Plan.pdf", b"two").unwrap(), "In/Plan 2.pdf");
    assert_eq!(ws.add_file("", "README", b"x").unwrap(), "README");
    assert_eq!(ws.read_file("In/Plan.pdf", 1024).unwrap(), b"one");
    assert_eq!(ws.read_file("In/Plan 2.pdf", 1024).unwrap(), b"two");
    assert!(ws.add_file("Nowhere", "a.txt", b"x").is_err());
    assert!(ws.add_file("In", "../a.txt", b"x").is_err());
    assert!(ws.read_file("In", 1024).unwrap_err().contains("not folders"));
    assert!(ws.read_file("In/Plan.pdf", 2).unwrap_err().contains("bigger"));
}
