//! A model of its own for a job beside the chat: quick jobs, and Live.
use super::*;

/// A chat with a model at another address, over pretended models on this computer.
fn with_models() -> (Arc<Bridge>, Arc<CoreProcess>, tempfile::TempDir) {
    let (b, c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let b = Arc::new(b);
    b.enable_test_hooks();
    b.start_models();
    call(&b, "agent", "configure", json!([{ "baseUrl": "http://127.0.0.1:9/v1", "model": "first" }]));
    (b, c, dir)
}

/// Live's model: chosen from the same services, sent with what is said to Live only, and one on this computer does not push
/// aside the one quick jobs use.
#[test]
fn live_can_have_a_model_of_its_own() {
    let (b, c, _dir) = with_models();
    let sent = |options: serde_json::Value| {
        call(&b, "agent", "send", json!(["c1", "hello", null, options]));
        c.call("test.last_send", json!({}), Duration::from_secs(5)).unwrap()
    };
    assert!(sent(json!({ "live": true })).get("with").is_none(), "the chat's own until one is chosen");
    assert_eq!(call(&b, "providers", "useLive", json!(["openai", "mini"]))["ok"], false, "no key yet");
    assert_eq!(call(&b, "providers", "useLive", json!(["antigravity", "x"]))["ok"], false);
    assert_eq!(call(&b, "providers", "useLive", json!(["claude-code", "haiku"]))["ok"], true);
    assert_eq!(call(&b, "preferences", "get", json!([]))["liveModel"], "claude-code|haiku");
    assert_eq!(sent(json!({ "live": true }))["with"], json!({ "base_url": "claude-code://subscription", "model": "haiku" }));
    assert!(sent(json!({ "app": "mail" })).get("with").is_none(), "what is typed is the chat's");

    assert_eq!(call(&b, "providers", "useQuick", json!(["local", "m"]))["ok"], true);
    let refused = call(&b, "providers", "useLive", json!(["local", "another"]));
    assert!(refused["error"].as_str().unwrap().contains("only one runs at a time"), "{refused}");
    assert_eq!(call(&b, "providers", "useLive", json!(["local", "m"]))["ok"], true);
    assert_eq!(sent(json!({ "live": true }))["with"]["here"], true);
    assert_eq!(call(&b, "providers", "useLive", json!(["none"]))["ok"], true);
    assert!(sent(json!({ "live": true })).get("with").is_none());
}

/// A model on this computer as the quick one: it runs without taking over the chat, and goes when it is not chosen.
#[test]
fn a_model_on_this_computer_can_be_the_quick_model_and_the_chat_keeps_its_own() {
    let (b, c, _dir) = with_models();
    let last = || c.call("test.last_configure", json!({}), Duration::from_secs(5)).unwrap();
    assert_eq!(call(&b, "providers", "useQuick", json!(["local", "m"]))["ok"], true);
    assert_eq!(call(&b, "preferences", "get", json!([]))["quickModel"], "local|m");
    assert_eq!(last()["quick"], json!({ "base_url": "http://127.0.0.1:1/v1", "model": "x", "here": true }));
    assert_eq!(last()["model"], "first", "the chat model stays");
    assert_eq!(call(&b, "providers", "useQuick", json!(["none"]))["ok"], true);
    assert!(last().get("quick").is_none(), "{}", last());

    // The chat's own model on this computer is not swapped for another one.
    call(&b, "agent", "configure", json!([{ "baseUrl": "http://127.0.0.1:1/v1", "model": "x" }]));
    let refused = call(&b, "providers", "useQuick", json!(["local", "another"]));
    assert_eq!(refused["ok"], false);
    assert!(refused["error"].as_str().unwrap().contains("only one runs at a time"), "{refused}");
    assert_eq!(call(&b, "preferences", "get", json!([]))["quickModel"], "");
}
