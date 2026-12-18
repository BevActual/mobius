//! A stand-in for `agy acp`, for tests only. It speaks enough of the Agent Client Protocol to exercise Mobius as an
//! ACP client:
//! - a prompt containing "write" plans, asks permission to write `hello.txt` in its folder, writes it only when allowed,
//!   and says what happened;
//! - a prompt "use mobius tool <name> <json>" calls that one of Mobius's tools over the MCP server Mobius gave it, asking
//!   permission first as the real CLI does for MCP tools, and says what came back;
//! - a prompt containing "wait" streams a word and then waits until it is cancelled;
//! - any other prompt is answered in two pieces, naming how many prompts this session has had (it remembers turns).
//! With a file named `signed-out` in its folder it refuses to start a session, as the real CLI does without a sign-in.
#![allow(clippy::exit, clippy::unwrap_used, clippy::expect_used)]
use std::io::{BufRead, Read, Write};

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

/// Call one of Mobius's tools over its MCP server, as the real CLI would: the address and token are the ones Mobius gave.
fn call_mobius(server: &Value, tool: &str, arguments: Value) -> (bool, String) {
    let url = server["url"].as_str().unwrap_or("");
    let auth = server["headers"].as_array().and_then(|h| h.iter().find(|h| h["name"] == "Authorization")).and_then(|h| h["value"].as_str()).unwrap_or("");
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": tool, "arguments": arguments } });
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).build().into();
    let Ok(mut response) = agent.post(url).header("authorization", auth).header("content-type", "application/json").header("accept", "application/json, text/event-stream").send(body.to_string().as_bytes()) else { return (false, "no answer".into()) };
    let mut text = String::new();
    let _ = response.body_mut().as_reader().read_to_string(&mut text);
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let said = v["result"]["content"][0]["text"].as_str().unwrap_or(&text).to_owned();
    (v["result"]["isError"] == false, said)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    assert_eq!(args.first().map(String::as_str), Some("acp"), "started as an ACP server");
    let stdin = std::io::stdin();
    let mut lines = stdin.lock().lines();
    let mut prompts = 0;
    let mut mobius = Value::Null;
    let session = "s1";
    while let Some(Ok(line)) = lines.next() {
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        let id = msg["id"].clone();
        match msg["method"].as_str() {
            Some("initialize") => {
                let offered = &msg["params"]["clientCapabilities"];
                assert!(offered["fs"]["writeTextFile"] == false && offered["terminal"] == false, "Mobius offers no files or terminal of its own");
                print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "protocolVersion": 1, "agentCapabilities": { "loadSession": true, "mcpCapabilities": { "http": true } }, "authMethods": [{ "id": "oauth-personal", "name": "Google" }] } }));
            }
            Some("session/new") => {
                if std::path::Path::new("signed-out").exists() {
                    print(&json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32000, "message": "Authentication required" } }));
                } else {
                    mobius = msg["params"]["mcpServers"].as_array().and_then(|l| l.iter().find(|m| m["name"] == "mobius")).cloned().unwrap_or(Value::Null);
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "sessionId": session } }));
                }
            }
            Some("session/prompt") => {
                prompts += 1;
                let text = msg["params"]["prompt"][0]["text"].as_str().unwrap_or("").to_owned();
                if let Some(rest) = text.strip_prefix("use mobius tool ") {
                    let (tool, arguments) = rest.split_once(' ').map_or((rest, json!({})), |(t, a)| (t, serde_json::from_str(a).unwrap_or(json!({}))));
                    let title = format!("mcp__mobius__{tool}");
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "m1", "title": title, "kind": "other", "status": "pending", "rawInput": arguments }));
                    print(&json!({ "jsonrpc": "2.0", "id": 901, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "m1", "title": title, "rawInput": arguments }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 901 {
                            break v;
                        }
                    };
                    if answer.pointer("/result/outcome/optionId").and_then(Value::as_str) == Some("yes") {
                        let (ok, said) = call_mobius(&mobius, tool, arguments);
                        update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "m1", "status": if ok { "completed" } else { "failed" }, "content": [{ "type": "content", "content": { "type": "text", "text": said.clone() } }] }));
                        say(session, &format!("Mobius said: {said}"));
                    } else {
                        say(session, "I was not allowed to use Mobius.");
                    }
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("check git") {
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "g1", "title": "Run git status", "kind": "execute", "status": "pending", "rawInput": { "command": "git status" } }));
                    print(&json!({ "jsonrpc": "2.0", "id": 904, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "g1", "title": "Run git status", "rawInput": { "command": "git status" } }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 904 {
                            break v;
                        }
                    };
                    let allowed = answer.pointer("/result/outcome/optionId").and_then(Value::as_str) == Some("yes");
                    update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "g1", "status": if allowed { "completed" } else { "failed" } }));
                    say(session, if allowed { "Git is clean." } else { "I did not look." });
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("push it") {
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "p1", "title": "Run git push", "kind": "execute", "status": "pending", "rawInput": { "command": "npm test && git push origin main" } }));
                    print(&json!({ "jsonrpc": "2.0", "id": 905, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "p1", "title": "Run git push", "rawInput": { "command": "npm test && git push origin main" } }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 905 {
                            break v;
                        }
                    };
                    let allowed = answer.pointer("/result/outcome/optionId").and_then(Value::as_str) == Some("yes");
                    update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "p1", "status": if allowed { "completed" } else { "failed" } }));
                    say(session, if allowed { "Pushed." } else { "I did not push." });
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("run the tests") {
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "x1", "title": "Run npm test", "kind": "execute", "status": "pending", "rawInput": { "command": "npm  test" } }));
                    print(&json!({ "jsonrpc": "2.0", "id": 903, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "x1", "title": "Run npm test", "rawInput": { "command": "npm  test" } }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "always", "name": "Always allow", "kind": "allow_always" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 903 {
                            break v;
                        }
                    };
                    let allowed = matches!(answer.pointer("/result/outcome/optionId").and_then(Value::as_str), Some("yes" | "always"));
                    update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "x1", "status": if allowed { "completed" } else { "failed" } }));
                    say(session, if allowed { "The tests ran." } else { "I did not run them." });
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("look") {
                    update(session, json!({ "sessionUpdate": "tool_call", "toolCallId": "r1", "title": "Read notes.md", "kind": "read", "status": "pending", "rawInput": { "path": "notes.md" } }));
                    print(&json!({ "jsonrpc": "2.0", "id": 902, "method": "session/request_permission", "params": { "sessionId": session, "toolCall": { "toolCallId": "r1", "title": "Read notes.md", "rawInput": { "path": "notes.md" } }, "options": [{ "optionId": "yes", "name": "Allow", "kind": "allow_once" }, { "optionId": "no", "name": "Reject", "kind": "reject_once" }] } }));
                    let answer = loop {
                        let Some(Ok(line)) = lines.next() else { std::process::exit(0) };
                        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                        if v["id"] == 902 {
                            break v;
                        }
                    };
                    let allowed = answer.pointer("/result/outcome/optionId").and_then(Value::as_str) == Some("yes");
                    update(session, json!({ "sessionUpdate": "tool_call_update", "toolCallId": "r1", "status": if allowed { "completed" } else { "failed" } }));
                    say(session, if allowed { "I read notes.md." } else { "I was not allowed to read." });
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } }));
                } else if text.contains("write") {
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
