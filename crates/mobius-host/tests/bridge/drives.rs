//! Drives and the accounts they sign in with, before anything is set up.
use super::*;

#[test]
fn dropbox_says_it_is_not_set_up_until_mobius_is_registered() {
    let (b, _c) = bridge();
    let status = call(&b, "drives", "dropboxStatus", json!([]));
    assert_eq!((status["setUp"].clone(), status["pending"].clone()), (json!(false), serde_json::Value::Null));
    let add = call(&b, "drives", "addDropbox", json!([{ "folder": "Notes" }]));
    assert_eq!((add["ok"].clone(), add["message"].clone()), (json!(false), json!(mobius_host::apps::files::dropbox::NOT_SET_UP)));
    assert_eq!(call(&b, "drives", "dropboxCancel", json!([]))["ok"], true);
    assert_eq!(call(&b, "drives", "list", json!([])), json!([]));
}

#[test]
fn google_drive_says_it_is_not_set_up_until_mobius_is_registered() {
    let (b, _c) = bridge();
    let status = call(&b, "googleDrive", "status", json!([]));
    assert_eq!((status["setUp"].clone(), status["signedIn"].clone()), (json!(false), json!(false)));
    let open = call(&b, "googleDrive", "open", json!([]));
    assert_eq!((open["ok"].clone(), open["message"].clone()), (json!(false), json!(mobius_host::apps::files::google_drive::NOT_SET_UP)));
    assert_eq!(call(&b, "googleDrive", "links", json!([])), json!([]));
    assert_eq!(call(&b, "googleDrive", "saveBack", json!(["a.md"]))["ok"], false);
    assert_eq!(call(&b, "googleDrive", "linkOf", json!(["a.md"])), serde_json::Value::Null);
}

#[test]
fn accounts_are_remembered_and_forgotten_and_say_when_a_provider_is_not_set_up() {
    let (b, _c) = bridge();
    assert_eq!(call(&b, "accounts", "list", json!([])), json!([]));
    assert_eq!(call(&b, "accounts", "status", json!([]))["google"]["setUp"], false);
    let ana = json!([{ "provider": "google", "email": "ana@gmail.com" }]);
    assert_eq!(call(&b, "accounts", "remember", ana.clone())["ok"], true);
    assert_eq!(call(&b, "accounts", "list", json!([])), json!([{ "provider": "google", "email": "ana@gmail.com" }]));
    assert_eq!(call(&b, "accounts", "forget", ana)["ok"], true);
    assert_eq!(call(&b, "accounts", "list", json!([])), json!([]));
    let sign_in = call(&b, "accounts", "signIn", json!([{ "provider": "google", "apps": ["calendar", "files"] }]));
    assert_eq!((sign_in["ok"].clone(), sign_in["message"].clone()), (json!(false), json!(mobius_host::apps::calendar::calendar_sign_in::NOT_SET_UP)));
    assert_eq!(call(&b, "accounts", "signIn", json!([{ "provider": "yahoo", "apps": ["calendar"] }]))["ok"], false);
}

#[test]
fn onedrive_says_it_is_not_set_up_until_mobius_is_registered() {
    let (b, _c) = bridge();
    assert_eq!(call(&b, "drives", "onedriveStatus", json!([]))["setUp"], false);
    let add = call(&b, "drives", "addOnedrive", json!([{ "link": "https://contoso.sharepoint.com/sites/Team" }]));
    assert_eq!((add["ok"].clone(), add["message"].clone()), (json!(false), json!(mobius_host::apps::files::onedrive::NOT_SET_UP)));
    assert_eq!(call(&b, "drives", "onedriveCancel", json!([]))["ok"], true);
}

#[test]
fn drives_are_listed_and_a_server_that_is_not_there_is_said_plainly() {
    let (b, _c) = bridge();
    assert_eq!(call(&b, "drives", "list", json!([])), json!([]));
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    drop(listener);
    let added = call(&b, "drives", "add", json!([{ "name": "Cloud", "server": address, "username": "ana", "password": "p" }]));
    assert_eq!(added["ok"], false);
    assert!(added["message"].as_str().unwrap().starts_with("Could not reach"), "{added}");
    let missing = call(&b, "drives", "browse", json!(["nope", ""]));
    assert_eq!((missing["ok"].clone(), missing["message"].clone(), missing["conflict"].clone()), (json!(false), json!("That drive is gone."), json!(false)));
    assert_eq!(call(&b, "drives", "browse", json!([]))["message"], "A drive is needed.");
    assert_eq!(call(&b, "drives", "list", json!([])), json!([]));
    // Sync: nothing is paired until the person pairs a folder, and only with a drive that is there.
    assert_eq!(call(&b, "drives", "syncPairs", json!([])), json!([]));
    assert_eq!(call(&b, "drives", "syncAdd", json!(["notes", "nope", "Notes"]))["message"], "That drive is gone.");
    assert_eq!(call(&b, "drives", "syncNow", json!(["nope"]))["message"], "That folder is not synced any more.");
    assert_eq!(call(&b, "drives", "signIn", json!(["nope", "p"]))["message"], "That drive is gone.");
}
