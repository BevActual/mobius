//! Email sorted as it arrives: turned on, each email in its place, one put elsewhere by the person, turned off again.
use super::*;

/// Run by the test below in a program of its own, with the pretend model named to it.
#[test]
#[ignore = "run by the next one, with the pretend model"]
fn with_the_pretend_model() {
    let dir = tempfile::tempdir().unwrap();
    let seed = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(seed.path().join("inbox")).unwrap();
    std::fs::write(seed.path().join("account.json"), r#"{"name":"Ana Ruiz","email":"ana@northway.example"}"#).unwrap();
    let email = |n: u8, from: &str, subject: &str, more: &str, text: &str| std::fs::write(seed.path().join(format!("inbox/0{n}.eml")), format!("From: {from}\r\nTo: Ana <ana@northway.example>\r\nSubject: {subject}\r\nDate: Mon, 28 Dec 2026 10:0{n}:00 +0000\r\nMessage-ID: <m{n}@x>\r\n{more}\r\n{text}\r\n")).unwrap();
    email(1, "Sam Okafor <sam@example.com>", "Tuesday", "", "Who drives?");
    email(2, "Bench <news@bench.example>", "Issue 212", "List-Id: <bench>\r\n", "This week.");
    email(3, "Northwind <hello@northwind.example>", "Your payment did not go through", "", "Could you look?");
    mobius_host::apps::mail::store::Mail::import_local(dir.path(), seed.path()).unwrap();
    let (b, _core, events, _dir) = bridge_in(dir);
    let inbox = || call(&b, "mail", "list", json!(["inbox", "all", ""])).as_array().unwrap().clone();
    let about = |subject: &str| inbox().into_iter().find(|m| m["subject"] == subject).unwrap();

    b.sort_mail_now();
    assert!(inbox().iter().all(|m| m.get("sorted").is_none()), "nothing is sorted until it is turned on");
    assert_eq!(call(&b, "helpers", "state", json!([]))["mail"]["on"], "");
    assert_eq!(call(&b, "helpers", "turn", json!(["mail", true]))["ok"], true);
    b.sort_mail_now();
    assert_eq!(about("Tuesday")["needsReply"], true);
    assert_eq!(about("Issue 212")["sorted"]["group"], "archive");
    assert_eq!(about("Issue 212")["archived"], false, "only shown elsewhere");
    // About money, and no model to read it: it stays where it was, and that is said.
    assert!(about("Your payment did not go through").get("sorted").is_none());
    assert!(call(&b, "helpers", "state", json!([]))["mail"]["problem"].is_string());
    assert!(events.lock().unwrap().iter().any(|(n, _)| n == "mobius:mail-changed"));

    let id = about("Tuesday")["id"].clone();
    assert_eq!(call(&b, "helpers", "place", json!([id, "later"]))["ok"], true);
    assert_eq!(about("Tuesday")["sorted"], json!({ "group": "later", "by": "you" }));
    assert_eq!(call(&b, "helpers", "state", json!([]))["mail"]["learned"], 0, "nothing is learned without a yes");
    assert_eq!(call(&b, "helpers", "turn", json!(["learn", true]))["ok"], true);
    call(&b, "helpers", "place", json!([id, "archive"]));
    let start = Instant::now();
    while call(&b, "helpers", "state", json!([]))["mail"]["learned"] != 1 {
        assert!(start.elapsed() < Duration::from_secs(10), "one move is learned");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(call(&b, "helpers", "forget", json!([]))["ok"], true);
    assert_eq!(call(&b, "helpers", "state", json!([]))["mail"]["learned"], 0);

    assert_eq!(call(&b, "helpers", "turn", json!(["mail", false]))["ok"], true);
    assert!(about("Issue 212").get("sorted").is_none());
}

#[test]
fn email_is_sorted_as_it_arrives_once_it_is_turned_on() {
    let model = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../mobius-meaning/tests/pretend-words");
    let ran = std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", "sorts_mail::with_the_pretend_model", "--ignored"]).env("MOBIUS_HELPERS_WORDS", model).output().unwrap();
    let said = String::from_utf8_lossy(&ran.stdout);
    assert!(ran.status.success() && said.contains("1 passed"), "{said}");
}

/// Run by the test below, with both pretend models named to it.
#[test]
#[ignore = "run by the next one, with the pretend models"]
fn finds_with_the_pretend_models() {
    let dir = tempfile::tempdir().unwrap();
    let write = |rel: &str, bytes: &[u8]| { let at = dir.path().join("workspace").join(rel); std::fs::create_dir_all(at.parent().unwrap()).unwrap(); std::fs::write(at, bytes).unwrap(); };
    write("docs/Home/Lease.md", b"# Lease\n\nOne cat is fine.\n\nThe boiler is looked after by the owner.");
    write("docs/Home/Plan.md", b"# Plan\n\nPaint the hall.");
    for (name, colour) in [("red", [220u8, 30, 30, 255]), ("blue", [30, 30, 220, 255])] {
        let mut map = tiny_skia::Pixmap::new(32, 32).unwrap();
        map.data_mut().chunks_exact_mut(4).for_each(|p| p.copy_from_slice(&colour));
        write(&format!("photos/Trip/{name}.png"), &map.encode_png().unwrap());
    }
    let (b, _core, events, _dir) = bridge_in(dir);
    let b = Arc::new(b);
    let find = |words: &str| call(&b, "helpers", "find", json!([words]));
    let state = || call(&b, "helpers", "state", json!([]))["find"].clone();
    b.read_for_finding_now();
    assert_eq!(find("pet"), json!({ "documents": [], "photos": [] }), "nothing is read until it is turned on");
    assert_eq!(state()["documents"], json!({ "on": "", "done": 0, "of": 0, "problem": null }));

    assert_eq!(call(&b, "helpers", "turn", json!(["documents", true]))["ok"], true);
    b.read_for_finding_now();
    assert_eq!(state()["documents"], json!({ "on": "on", "done": 2, "of": 2, "problem": null }));
    assert!(events.lock().unwrap().iter().any(|(n, _)| n == "mobius:helpers"));
    let found = find("pet");
    assert_eq!(found["documents"], json!([{ "path": "docs/Home/Lease.md", "title": "Lease", "line": 3, "text": "One cat is fine." }]), "{found}");
    assert_eq!(found["photos"], json!([]));

    assert_eq!(call(&b, "helpers", "turn", json!(["photos", true]))["ok"], true);
    b.read_for_finding_now();
    assert_eq!(find("red")["photos"], json!([{ "path": "photos/Trip/red.png", "title": "red.png" }]));

    assert_eq!(call(&b, "helpers", "turn", json!(["documents", false]))["ok"], true);
    b.read_for_finding_now();
    assert_eq!(find("pet")["documents"], json!([]));
    assert_eq!(find("red")["photos"].as_array().unwrap().len(), 1, "the photos stay");
}

#[test]
fn documents_and_photos_are_found_by_meaning_once_that_is_turned_on() {
    let models = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../mobius-meaning/tests");
    let ran = std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", "sorts_mail::finds_with_the_pretend_models", "--ignored"]).env("MOBIUS_HELPERS_WORDS", models.join("pretend-words")).env("MOBIUS_HELPERS_PHOTOS", models.join("pretend-photos")).output().unwrap();
    let said = String::from_utf8_lossy(&ran.stdout);
    assert!(ran.status.success() && said.contains("1 passed"), "{said}");
}
