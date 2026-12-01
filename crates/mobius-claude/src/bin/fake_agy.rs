//! A stand-in for `agy acp`, for tests only. It speaks enough of the Agent Client Protocol to exercise Mobius as an
//! ACP client:
//! - a prompt containing "write" plans, asks permission to write `hello.txt` in its folder, writes it only when allowed,
//!   and says what happened;
//! - a prompt containing "wait" streams a word and then waits until it is cancelled;
//! - any other prompt is answered in two pieces, naming how many prompts this session has had (it remembers turns).
//! With a file named `signed-out` in its folder it refuses to start a session, as the real CLI does without a sign-in.
#![allow(clippy::exit, clippy::unwrap_used, clippy::expect_used)]
use std::io::{BufRead, Write};

use serde_json::{Value, json};

fn print(v: &Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}

fn update(session: &str, update: Value) {
    print(&json!({ "jsonrpc": "2.0", "method": "session/update", "params": { "sessionId": session, "update": update } }));
}

fn say(session: &str, text: &str) {
    update(session, json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": text } }));
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    assert_eq!(args.first().map(String::as_str), Some("acp"), "started as an ACP server");
    let stdin = std::io::stdin();
    let mut lines = stdin.lock().lines();
    let mut prompts = 0;
    let session = "s1";
    while let Some(Ok(line)) = lines.next() {
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        let id = msg["id"].clone();
        match msg["method"].as_str() {
            Some("initialize") => {
                let offered = &msg["params"]["clientCapabilities"];
                assert!(offered["fs"]["writeTextFile"] == false && offered["terminal"] == false, "Mobius offers no files or terminal of its own");
                print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true }, "authMethods": [{ "id": "oauth-personal", "name": "Google" }] } }));
            }
            Some("session/new") => {
                if std::path::Path::new("signed-out").exists() {
                    print(&json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": "Authentication required" } }));
                } else {
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "sessionId": session } }));
                }
            }
            Some("session/prompt") => {
                prompts += 1;
                let text = msg["params"]["prompt"][0]["text"].as_str().unwrap_or("").to_owned();
                if text.contains("write") {
                    update(session, json!({ "sessionUpdate": "plan", "entries": [{ "content": "Write hello.txt", "priority": "medium", "status": "in_progress" }] }));
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "w1", "title": "Write hello.txt", "kind": "edit", "status": "pending", "rawInput": { "path": "hello.txt" } }));
                    print(&json!({ "jsonrpc": "2.0", "id": 900, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "w1", "title": "Write hello.txt", "rawInput": { "path": "hello.txt" } }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "always", "name": "Always allow", "kind": "allow_always" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 900 {
                            break v;
                        }
                    };
                    let allowed = matches!(answer.pointer("/result/outcome/optionId").and_then(Value::as_str), Some("yes" | "always"));
                    if allowed {
                        std::fs::write("hello.txt", "hello from Antigravity\n").unwrap();
                        update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "w1", "status": "completed", "content": [{ "type": "content", "content": { "type": "text", "text": "Wrote hello.txt" } }] }));
                        say(session, "I wrote hello.txt.");
                    } else {
                        update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "w1", "status": "failed", "content": [{ "type": "content", "content": { "type": "text", "text": "Not allowed" } }] }));
                        say(session, "You said no, so I left it.");
                    }
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("wait") {
                    say(session, "Working");
                    loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["method"] == "session/cancel" {
                            break;
                        }
                    }
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "cancelled" } }));
                } else {
                    // Its thinking comes first and is not part of the answer.
                    update(session, json!({ "sessionUpdate": "agent_thought_chunk", "content": { "type": "text", "text": "Thinking it over" } }));
                    say(session, "Antigravity heard you");
                    say(session, &format!(" ({prompts})."));
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                }
            }
            Some(_) if !id.is_null() => print(&json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "not offered" } })),
            _ => {}
        }
    }
}
