//! "Only this computer" through the bridge: kept, told to the core, and checked by everything that asks a model.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use mobius_host::{Bridge, CoreProcess, Options, Status};
use serde_json::json;

type Events = Arc<std::sync::Mutex<Vec<(String, serde_json::Value)>>>;

fn bridge_in(dir: tempfile::TempDir) -> (Bridge, Arc<CoreProcess>, Events, tempfile::TempDir) {
    let events: Events = Arc::default();
    let sink = events.clone();
    let core = Arc::new(CoreProcess::start(Options {
        binary: PathBuf::from(env!("CARGO_BIN_EXE_fake-core")),
        args: vec![],
        on_status: Arc::new(|_| {}),
        on_notification: Arc::new(|_, _| {}),
        on_request: None,
        log: Arc::new(|_| {}),
    }));
    let start = Instant::now();
    while core.status() != Status::Ready {
        assert!(start.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(20));
    }
    let emit: mobius_host::bridge::Emit = Arc::new(move |name, v| sink.lock().unwrap().push((name.to_owned(), v)));
    (Bridge::new(core.clone(), dir.path().to_path_buf(), emit, Arc::new(mobius_host::sign_in::secrets::MemorySecrets::new(true))), core, events, dir)
}

fn call(b: &Bridge, ns: &str, m: &str, args: serde_json::Value) -> serde_json::Value {
    b.call(ns, m, args.as_array().unwrap()).unwrap()
}

#[test]
fn only_this_computer_lasts_and_nothing_goes_to_a_model_elsewhere() {
    let (b, core, events, dir) = bridge_in(tempfile::tempdir().unwrap());
    // Real services' own addresses: were anything asked, the answer would be about the key or the connection.
    for id in ["openai", "openrouter", "elevenlabs", "gemini"] {
        assert_eq!(call(&b, "providers", "setKey", json!([id, "sk-test-12345678"]))["ok"], true, "{id}");
    }
    call(&b, "agent", "configure", json!([{ "baseUrl": "https://api.openai.com/v1", "model": "big" }]));
    assert_eq!(call(&b, "agent", "getSettings", json!([]))["onlyHere"], false);
    call(&b, "preferences", "set", json!([{ "imageModel": "openai|gpt-image-1", "videoModel": "openrouter|google/veo-3.1", "hearingModel": "openai|gpt-audio", "listenWith": "elevenlabs", "listenFallback": "chat", "speakWith": "elevenlabs", "speakFallback": "off" }]));
    assert_eq!(call(&b, "agent", "setOnlyHere", json!(["yes"]))["ok"], false);
    assert_eq!(call(&b, "agent", "setOnlyHere", json!([true]))["ok"], true);
    assert_eq!(call(&b, "agent", "getSettings", json!([]))["onlyHere"], true);
    assert_eq!(events.lock().unwrap().iter().rfind(|(n, _)| n == "mobius:agent-settings").unwrap().1["onlyHere"], true, "the window is told");
    let told = |method: &str| core.call("test.log", json!([]), Duration::from_secs(5)).unwrap().as_array().unwrap().iter().rfind(|c| c["method"] == method).cloned().unwrap()["params"].clone();
    assert_eq!(told("agent.only_here"), json!({ "on": true }));
    assert_eq!(told("agent.configure")["only_here"], true);

    let refused = |what: &str, got: &serde_json::Value| {
        let said = got.to_string();
        assert!(said.contains("Only this computer is on"), "{what}: {said}");
    };
    refused("a picture", &call(&b, "photos", "make", json!(["a lamp", "square", []])));
    let png = "data:image/png;base64,iVBORw0KGgo=";
    refused("a fill", &call(&b, "photos", "fill", json!([png, png, png, "a lamp"])));
    refused("the hearing model", &call(&b, "providers", "tryHearing", json!([])));
    refused("speaking", &call(&b, "voice", "speak", json!(["hello"])));
    refused("trying the voice", &call(&b, "voice", "test", json!(["speak"])));
    refused("listening", &call(&b, "agent", "transcribe", json!(["UklGRg==", "audio/wav"])));
    refused("the chat server's list", &call(&b, "agent", "models", json!([])));
    let catalog = call(&b, "providers", "catalog", json!([]));
    let openrouter = catalog["groups"].as_array().unwrap().iter().find(|g| g["id"] == "openrouter").unwrap();
    refused("the picker", openrouter);

    // It is there when Mobius opens again, and only the person's own words turn it off.
    let again = Bridge::new(core.clone(), dir.path().to_path_buf(), Arc::new(|_, _| {}), Arc::new(mobius_host::sign_in::secrets::MemorySecrets::new(true)));
    assert_eq!(call(&again, "agent", "getSettings", json!([]))["onlyHere"], true);
    assert_eq!(call(&b, "agent", "setOnlyHere", json!([false]))["ok"], true);
    assert_eq!(told("agent.configure")["only_here"], false);
}

#[test]
fn at_the_months_limit_what_is_paid_for_is_not_asked_until_it_is_raised() {
    let (b, core, events, _dir) = bridge_in(tempfile::tempdir().unwrap());
    let told = |on: bool| {
        let start = Instant::now();
        while core.call("test.log", json!([]), Duration::from_secs(5)).unwrap().as_array().unwrap().iter().rfind(|c| c["method"] == "agent.month_used").is_none_or(|c| c["params"]["on"] != on) {
            assert!(start.elapsed() < Duration::from_secs(10), "the core is told {on}");
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    assert_eq!(call(&b, "providers", "setKey", json!(["openai", "sk-test-12345678"]))["ok"], true);
    call(&b, "agent", "configure", json!([{ "baseUrl": "https://api.openai.com/v1", "model": "big" }]));
    call(&b, "preferences", "set", json!([{ "imageModel": "openai|gpt-image-1", "monthLimit": 10 }]));
    let used = |tokens: u64| b.on_core_notification("agent.usage", &json!({ "kind": "chat", "conversation": "c1", "endpoint": "https://api.openai.com/v1", "model": "nobody-knows-it", "input": tokens, "output": 0, "cached": 0 }));
    // A price nobody knows is counted at $10 a million.
    used(850_000);
    let month = call(&b, "usage", "month", json!([]));
    assert_eq!((&month["near"], &month["used"], &month["guessed"]), (&json!(true), &json!(false), &json!(true)), "{month}");
    assert_eq!(call(&b, "agent", "getSettings", json!([]))["monthUsed"], false);
    used(200_000);
    told(true);
    assert_eq!(call(&b, "usage", "month", json!([]))["used"], true);
    assert_eq!(events.lock().unwrap().iter().rfind(|(n, _)| n == "mobius:agent-settings").unwrap().1["monthUsed"], true, "the window is told");
    let picture = call(&b, "photos", "make", json!(["a lamp", "square", []])).to_string();
    assert!(picture.contains("spending limit is reached"), "{picture}");
    call(&b, "preferences", "set", json!([{ "monthLimit": 20 }]));
    told(false);
    assert_eq!(call(&b, "usage", "month", json!([]))["used"], false);
    // What a plan or this computer answers never counts.
    call(&b, "preferences", "set", json!([{ "monthLimit": 11 }]));
    for endpoint in ["claude-code://subscription", "http://127.0.0.1:8080/v1", "http://192.168.1.20:11434/v1"] {
        b.on_core_notification("agent.usage", &json!({ "kind": "chat", "conversation": "c1", "endpoint": endpoint, "model": "nobody-knows-it", "input": 9_000_000, "output": 0, "cached": 0 }));
    }
    assert_eq!(call(&b, "usage", "month", json!([]))["used"], false);
}
