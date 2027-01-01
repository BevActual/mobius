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
