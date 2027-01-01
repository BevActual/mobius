#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! The host: conversations, turns, and what it asks its caller to do next.
use std::sync::atomic::Ordering;

use std::sync::{Arc, Mutex};

use mobius_agent::conversations::{ConversationStore, MemoryStore, SavedConversation, SqliteStore, StoreError, Unanswered};
use mobius_agent::engine::TurnSetup;
use mobius_agent::host::{CLOSED, CLOSED_PICTURES, Activity, ConversationInfo, Host, HostError, MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS, Out, Waiting};
use mobius_agent::message::{Message, ToolCall};
use mobius_agent::provider::{ChatRequest, Completion, ProviderError, StopReason};
use mobius_core::core::{Core, ToolSpec};
use mobius_core::model::{Duration, Principal, PrincipalKind};
use mobius_core::permissions::ApprovalMode;
use serde_json::{Value, json};

fn agent() -> Principal {
    Principal::new(PrincipalKind::Agent, "mobius-agent").unwrap()
}

fn setup() -> (Core, Host) {
    let mut core = Core::open_in_memory(Box::new(|| 1)).unwrap();
    core.register_tool(ToolSpec::new("demo.echo", "Echo", "demo.echo").unwrap(), Box::new(|a| Ok(json!({ "echo": a.clone() })))).unwrap();
    core.register_external_tool(ToolSpec::new("demo.remote", "Remote", "demo.remote").unwrap()).unwrap();
    core.register_tool(ToolSpec::new("demo.other", "Other", "demo.other").unwrap(), Box::new(|_| Ok(json!("other")))).unwrap();
    let mut host = Host::new(agent());
    host.configure("test-model", "You are a test.");
    (core, host)
}

fn text(t: &str) -> Result<Completion, ProviderError> {
    Ok(Completion { text: t.into(), tool_calls: vec![], stop: StopReason::EndTurn, usage: None })
}
fn tool(id: &str, args: Value) -> Result<Completion, ProviderError> {
    Ok(Completion { text: String::new(), tool_calls: vec![ToolCall { id: id.into(), name: "demo.echo".into(), arguments: args }], stop: StopReason::ToolUse, usage: None })
}

fn other_tool(id: &str) -> Result<Completion, ProviderError> {
    Ok(Completion { text: String::new(), tool_calls: vec![ToolCall { id: id.into(), name: "demo.other".into(), arguments: json!({}) }], stop: StopReason::ToolUse, usage: None })
}

fn model_call(outs: &[Out]) -> Option<(u64, ChatRequest)> {
    outs.iter().find_map(|o| match o {
        Out::CallModel { turn_id, request, .. } => Some((*turn_id, request.clone())),
        _ => None,
    })
}
fn notices(outs: &[Out]) -> Vec<Value> {
    outs.iter().filter_map(|o| match o {
        Out::Notify(v) => Some(v.clone()),
        _ => None,
    }).collect()
}
fn kinds(outs: &[Out]) -> Vec<String> {
    notices(outs).iter().filter(|n| n["method"] == "agent.event").map(|n| n["params"]["event"]["kind"].as_str().unwrap().to_owned()).collect()
}

#[test]
fn nothing_can_be_sent_before_a_model_is_set_up() {
    let (core, _) = setup();
    let mut host = Host::new(agent());
    assert!(!host.is_configured());
    assert_eq!(host.send(&core, "c1", "hi").err(), Some(HostError::NotConfigured));
    host.configure("m", "");
    assert!(host.is_configured());
    assert!(host.send(&core, "c1", "hi").is_ok());
}

#[test]
fn a_message_starts_a_turn_and_the_answer_is_announced_and_remembered() {
    let (mut core, mut host) = setup();
    let (turn_id, outs) = host.send(&core, "c1", "hello").unwrap();
    let (called_turn, request) = model_call(&outs).expect("a model call");
    assert_eq!(called_turn, turn_id);
    assert_eq!(untimed(&request.messages), [Message::user("hello")]);
    assert!(host.is_busy("c1"));

    let outs = host.model_result(&mut core, turn_id, text("Hi!"));
    let n = notices(&outs);
    assert_eq!(n[0], json!({ "jsonrpc": "2.0", "method": "agent.event", "params": { "conversation": "c1", "turn": turn_id, "event": { "kind": "message", "text": "Hi!" } } }));
    assert_eq!(kinds(&outs), ["message", "done"]);
    assert!(!host.is_busy("c1"));
    assert_eq!(untimed(&host.history("c1")), [Message::user("hello"), Message::Assistant { text: "Hi!".into(), tool_calls: vec![] }]);

    let (_, outs) = host.send(&core, "c1", "again").unwrap();
    assert_eq!(model_call(&outs).unwrap().1.messages.len(), 3, "the next turn sees the earlier ones");
}

#[test]
fn conversations_are_independent_and_one_turn_runs_per_conversation() {
    let (core, mut host) = setup();
    host.send(&core, "a", "one").unwrap();
    assert_eq!(host.send(&core, "a", "two").err(), Some(HostError::Busy));
    let (_, outs) = host.send(&core, "b", "other").unwrap();
    assert_eq!(model_call(&outs).unwrap().1.messages.len(), 1);
    assert_eq!(untimed(&host.history("a")), [Message::user("one")], "a turn in progress is already part of the history");
}

#[test]
fn streamed_text_is_announced_with_its_turn_and_unknown_turns_are_ignored() {
    let (core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "hi").unwrap();
    let n = notices(&host.text(turn_id, "Hel"));
    assert_eq!(n[0], json!({ "jsonrpc": "2.0", "method": "agent.delta", "params": { "conversation": "c1", "turn": turn_id, "text": "Hel" } }));
    assert!(host.text(turn_id + 99, "x").is_empty());
}

#[test]
fn a_turn_that_needs_approval_waits_and_continues_when_answered() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "use the tool").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({ "text": "hi" })));
    assert!(model_call(&outs).is_none(), "nothing more to do until a person answers");
    let asked = notices(&outs).into_iter().find(|n| n["params"]["event"]["kind"] == "needs_approval").unwrap();
    assert_eq!(asked["params"]["event"]["tool"], "demo.echo");
    assert_eq!(asked["params"]["event"]["arguments"], json!({ "text": "hi" }), "the person sees what will run");
    let request_id = asked["params"]["event"]["request_id"].as_u64().unwrap();
    assert!(host.is_busy("c1"));

    assert!(host.poll(&mut core).is_empty(), "no answer yet");
    core.resolve(request_id, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    let (_, request) = model_call(&outs).expect("the turn went back to the model");
    assert!(matches!(request.messages.last(), Some(Message::Tool { is_error: false, .. })));
    assert!(host.poll(&mut core).is_empty(), "an answer is used once");

    let outs = host.model_result(&mut core, turn_id, text("done"));
    assert_eq!(kinds(&outs), ["message", "done"]);
}

#[test]
fn a_declined_question_is_reported_to_the_model() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({})));
    let request_id = notices(&outs).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    core.resolve(request_id, false, Duration::Once).unwrap();
    let (_, request) = model_call(&host.poll(&mut core)).unwrap();
    assert!(matches!(request.messages.last(), Some(Message::Tool { is_error: true, content, .. }) if content.contains("declined")));
}

#[test]
fn an_answer_for_a_different_conversation_does_not_move_this_one() {
    let (mut core, mut host) = setup();
    let (a, _) = host.send(&core, "a", "go").unwrap();
    let (b, _) = host.send(&core, "b", "go").unwrap();
    let outs_a = host.model_result(&mut core, a, tool("x", json!({})));
    host.model_result(&mut core, b, other_tool("y"));
    let id_a = notices(&outs_a).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    core.resolve(id_a, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    assert_eq!(model_call(&outs).unwrap().0, a);
    assert!(host.is_busy("b"));
    assert_eq!(core.pending().len(), 1, "b is still waiting");
}

#[test]
fn cancelling_stops_the_model_call_withdraws_questions_and_frees_the_conversation() {
    let (mut core, mut host) = setup();
    let (turn_id, outs) = host.send(&core, "c1", "go").unwrap();
    let flag = outs.iter().find_map(|o| match o { Out::CallModel { cancel, .. } => Some(cancel.clone()), _ => None }).unwrap();
    assert!(!flag.load(Ordering::SeqCst));
    let outs = host.cancel(&mut core, "c1");
    assert!(flag.load(Ordering::SeqCst), "the worker is told to stop");
    assert_eq!(kinds(&outs), ["cancelled"]);
    assert!(!host.is_busy("c1"));
    assert!(host.model_result(&mut core, turn_id, text("late")).is_empty(), "a late result is dropped");
    assert!(host.text(turn_id, "late").is_empty());
    assert!(host.send(&core, "c1", "next").is_ok());
}

#[test]
fn cancelling_while_waiting_for_a_person_withdraws_the_question() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    host.model_result(&mut core, turn_id, tool("x", json!({})));
    assert_eq!(core.pending().len(), 1);
    host.cancel(&mut core, "c1");
    assert!(core.pending().is_empty());
    assert!(host.history("c1").iter().any(|m| matches!(m, Message::Tool { is_error: true, .. })), "every call has a result, so the next turn is valid");
    assert!(host.cancel(&mut core, "c1").is_empty(), "nothing to cancel");
    assert!(host.cancel(&mut core, "never-existed").is_empty());
}

#[test]
fn a_failed_turn_is_announced_and_leaves_the_conversation_as_it_was() {
    let (mut core, mut host) = setup();
    let (t1, _) = host.send(&core, "c1", "first").unwrap();
    host.model_result(&mut core, t1, text("ok"));
    let before = host.history("c1");
    let (t2, _) = host.send(&core, "c1", "second").unwrap();
    let outs = host.model_result(&mut core, t2, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    assert_eq!(kinds(&outs), ["failed"]);
    let failed = notices(&outs).pop().unwrap();
    assert!(failed["params"]["event"]["message"].as_str().unwrap().contains("400"));
    assert_eq!(host.history("c1"), before);
    assert!(!host.is_busy("c1"));
}

#[test]
fn a_run_whose_last_turn_failed_says_so_until_the_next_turn() {
    let (mut core, mut host) = setup();
    let by_id = |host: &Host, id: &str| host.conversations().into_iter().find(|c| c.id == id).unwrap();
    // A first run that fails keeps what it was asked as its title, with nothing saved.
    let (t1, _) = host.send(&core, "run1", "Check the build queue").unwrap();
    host.model_result(&mut core, t1, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    let info = by_id(&host, "run1");
    assert_eq!(info.activity, Activity::Failed);
    assert_eq!(info.title, "Check the build queue");
    assert_eq!(info.messages, 0);
    assert_eq!(info.retry.as_deref(), Some("Check the build queue"), "Try again sends the whole message once more");
    // The next turn clears it: working while it runs, then idle once it succeeds.
    let (t2, _) = host.send(&core, "run1", "Try again").unwrap();
    assert_eq!(by_id(&host, "run1").activity, Activity::Working);
    host.model_result(&mut core, t2, text("done"));
    assert_eq!(by_id(&host, "run1").activity, Activity::Idle);
    assert_eq!(by_id(&host, "run1").retry, None);
    // A later failure marks it again, and keeps the title of what was kept.
    let (t3, _) = host.send(&core, "run1", "Once more").unwrap();
    host.model_result(&mut core, t3, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    assert_eq!(by_id(&host, "run1").activity, Activity::Failed);
    assert_eq!(by_id(&host, "run1").title, "Try again");
    // Taking the last message back takes the question that failed, and only that: Try again and Edit send it, not the
    // one before it, and what was answered stays.
    let (t4, _) = host.send(&core, "run1", "Next").unwrap();
    host.model_result(&mut core, t4, text("ok"));
    let (t5, _) = host.send(&core, "run1", "And again").unwrap();
    host.model_result(&mut core, t5, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    assert_eq!(by_id(&host, "run1").activity, Activity::Failed);
    let before = host.history("run1");
    assert_eq!(host.rewind("run1").unwrap(), "And again");
    assert_eq!(by_id(&host, "run1").activity, Activity::Idle);
    assert_eq!(host.history("run1"), before);
    // A first question that failed is taken back whole, and nothing is left of its conversation.
    let (t6, _) = host.send(&core, "run2", "Only question").unwrap();
    host.model_result(&mut core, t6, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    assert_eq!(host.rewind("run2").unwrap(), "Only question");
    assert!(host.conversations().iter().all(|c| c.id != "run2"));
}

#[test]
fn a_question_that_got_no_answer_is_still_there_after_a_restart() {
    let refused = || Err(ProviderError::Http { status: 400, message: "boom".into() });
    let dir = std::env::temp_dir().join(format!("mobius-unanswered-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("conversations.db");
    let start = |at: u64| {
        let core = Core::open_in_memory(Box::new(|| 1)).unwrap();
        let mut host = Host::with_store(agent(), Box::new(SqliteStore::open(&path).unwrap()), Box::new(move || at));
        host.configure("test-model", "You are a test.");
        (core, host)
    };
    let by_id = |host: &Host, id: &str| host.conversations().into_iter().find(|c| c.id == id);
    let (mut core, mut host) = start(10);
    for (id, first) in [("new", None), ("old", Some("Hello"))] {
        if let Some(first) = first {
            let (t, _) = host.send(&core, id, first).unwrap();
            host.model_result(&mut core, t, text("Hi."));
        }
        let (t, _) = host.send(&core, id, "Plan the trip\nto Lisbon").unwrap();
        host.model_result(&mut core, t, refused());
    }
    drop(host);

    let (mut core, mut host) = start(20);
    let new = by_id(&host, "new").unwrap();
    assert_eq!((new.title.as_str(), new.messages, new.activity, new.retry.as_deref()), ("Plan the trip", 0, Activity::Failed, Some("Plan the trip\nto Lisbon")));
    assert!(new.why.unwrap().contains("boom"));
    let old = by_id(&host, "old").unwrap();
    assert_eq!((old.title.as_str(), old.messages, old.activity), ("Hello", 2, Activity::Failed));
    // Sent again and answered, or deleted, it is dealt with for good.
    assert_eq!(host.rewind("old").unwrap(), "Plan the trip\nto Lisbon");
    let (t, _) = host.send(&core, "old", "Plan the trip\nto Lisbon").unwrap();
    host.model_result(&mut core, t, text("Here is a plan."));
    host.delete("new").unwrap();
    drop(host);
    let (_, host) = start(30);
    assert!(by_id(&host, "new").is_none());
    let old = by_id(&host, "old").unwrap();
    assert_eq!((old.messages, old.activity, old.retry), (4, Activity::Idle, None));
    drop(host);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_question_mobius_was_closed_on_is_there_at_the_next_start_and_never_goes_on_by_itself() {
    let shared = SharedStore::default();
    let start = |at: u64| {
        let core = Core::open_in_memory(Box::new(|| 1)).unwrap();
        let mut host = Host::with_store(agent(), Box::new(shared.clone()), Box::new(move || at));
        host.configure("test-model", "You are a test.");
        (core, host)
    };
    let by_id = |host: &Host, id: &str| host.conversations().into_iter().find(|c| c.id == id).unwrap();
    let (mut core, mut host) = start(10);
    let (t, _) = host.send(&core, "old", "Hello").unwrap();
    host.model_result(&mut core, t, text("Hi."));
    assert!(shared.unanswered().unwrap().is_empty(), "a finished turn leaves nothing behind");
    // Two at work at once, one of them told more while it works, one with a picture; a third is stopped.
    host.send(&core, "old", "Plan the trip").unwrap();
    host.steer("old", " By train. ").unwrap();
    host.send_with(&core, "new", "What is this?", TurnSetup { images: vec!["data:image/png;base64,iVBORw0KGgo=".into()], ..TurnSetup::default() }).unwrap();
    host.send(&core, "stopped", "Never mind").unwrap();
    host.cancel(&mut core, "stopped");
    assert_eq!((by_id(&host, "new").activity, by_id(&host, "new").retry), (Activity::Working, None), "nothing shows as failed while it works");
    // Not told: the process is simply gone, as after a crash or a quit.
    drop(host);

    let (mut core, mut host) = start(20);
    let old = by_id(&host, "old");
    assert_eq!((old.title.as_str(), old.messages, old.activity, old.retry.as_deref(), old.why.as_deref()), ("Hello", 2, Activity::Failed, Some("Plan the trip\n\nBy train."), Some(CLOSED)));
    let new = by_id(&host, "new");
    assert_eq!((new.title.as_str(), new.messages, new.activity, new.retry.as_deref()), ("What is this?", 0, Activity::Failed, Some("What is this?")));
    assert!(new.why.unwrap().ends_with(CLOSED_PICTURES));
    assert_eq!((by_id(&host, "stopped").activity, by_id(&host, "stopped").retry), (Activity::Idle, None));
    assert!(!host.is_busy("old") && !host.is_busy("new") && host.poll(&mut core).is_empty());
    // Try again: taken back and sent once more, then dealt with for good.
    assert_eq!(host.rewind("new").unwrap(), "What is this?");
    let (t, _) = host.send(&core, "new", "What is this?").unwrap();
    host.model_result(&mut core, t, text("A lamp."));
    drop(host);
    let (_, host) = start(30);
    assert_eq!((by_id(&host, "new").activity, by_id(&host, "new").messages), (Activity::Idle, 2));
    assert_eq!(by_id(&host, "old").activity, Activity::Failed, "the other still waits for the person");
}

#[test]
fn input_is_checked() {
    let (core, mut host) = setup();
    for bad in ["", " ", "has space", "../x", "a/b", &"x".repeat(65)] {
        assert_eq!(host.send(&core, bad, "hi").err(), Some(HostError::InvalidConversation), "{bad:?}");
    }
    assert_eq!(host.send(&core, "c1", &"é".repeat(MAX_MESSAGE_CHARS + 1)).err(), Some(HostError::TooLong));
    assert!(host.send(&core, "c1", "é".repeat(MAX_MESSAGE_CHARS).as_str()).is_ok(), "the limit counts characters, not bytes");
}

#[test]
fn a_blank_message_is_not_a_message() {
    let (core, mut host) = setup();
    assert_eq!(host.send(&core, "c1", "   \n\t ").err(), Some(HostError::Empty));
    assert_eq!(host.send(&core, "c1", "").err(), Some(HostError::Empty));
}

#[test]
fn only_so_long_a_history() {
    let (mut core, mut host) = setup();
    let mut turns = 0;
    while host.history("long").len() + 2 <= MAX_HISTORY_MESSAGES {
        let (t, _) = host.send(&core, "long", "hi").unwrap();
        host.model_result(&mut core, t, text("ok"));
        turns += 1;
        assert!(turns <= MAX_HISTORY_MESSAGES / 2);
    }
    assert_eq!(host.send(&core, "long", "hi").err(), Some(HostError::ConversationFull));
}

fn two_turns_waiting_on_the_same_question() -> (Core, Host, u64, u64, u64) {
    let (mut core, mut host) = setup();
    let (a, _) = host.send(&core, "a", "go").unwrap();
    let (b, _) = host.send(&core, "b", "go").unwrap();
    let outs = host.model_result(&mut core, a, tool("x", json!({})));
    host.model_result(&mut core, b, tool("y", json!({})));
    let request_id = notices(&outs).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    assert_eq!(core.pending().len(), 1, "identical questions are merged by the core");
    (core, host, a, b, request_id)
}

#[test]
fn turns_that_share_a_question_all_hear_its_answer() {
    let (mut core, mut host, a, b, request_id) = two_turns_waiting_on_the_same_question();
    core.resolve(request_id, true, Duration::Always).unwrap();
    let outs = host.poll(&mut core);
    let mut resumed: Vec<u64> = outs.iter().filter_map(|o| match o { Out::CallModel { turn_id, .. } => Some(*turn_id), _ => None }).collect();
    resumed.sort_unstable();
    assert_eq!(resumed, [a, b], "neither turn is left waiting for an answer that was already given");
}

#[test]
fn a_one_time_approval_runs_one_turn_and_the_other_asks_again_instead_of_hanging() {
    let (mut core, mut host, _a, _b, request_id) = two_turns_waiting_on_the_same_question();
    core.resolve(request_id, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    let resumed = outs.iter().filter(|o| matches!(o, Out::CallModel { .. })).count();
    assert_eq!(resumed, 1, "once means once");
    let new_question = core.pending();
    assert_eq!(new_question.len(), 1, "the other turn asks again");
    assert_ne!(new_question[0].id, request_id);
    core.resolve(new_question[0].id, true, Duration::Once).unwrap();
    assert_eq!(host.poll(&mut core).iter().filter(|o| matches!(o, Out::CallModel { .. })).count(), 1);
}

#[test]
fn cancelling_one_of_two_turns_keeps_the_shared_question_for_the_other() {
    let (mut core, mut host, _a, b, request_id) = two_turns_waiting_on_the_same_question();
    host.cancel(&mut core, "a");
    assert_eq!(core.pending().len(), 1, "b still needs the answer");
    core.resolve(request_id, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    assert_eq!(model_call(&outs).unwrap().0, b);
    host.cancel(&mut core, "b");
    assert!(core.pending().is_empty(), "the last one to leave withdraws the question");
}

#[test]
fn the_last_waiter_cancelling_withdraws_the_question() {
    let (mut core, mut host, _a, _b, _request_id) = two_turns_waiting_on_the_same_question();
    host.cancel(&mut core, "a");
    host.cancel(&mut core, "b");
    assert!(core.pending().is_empty());
}

#[test]
fn the_history_includes_the_turn_in_progress_and_the_parked_call_can_be_found() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "use it").unwrap();
    assert_eq!(untimed(&host.history("c1")), [Message::user("use it")]);
    assert!(host.waiting("c1").is_empty());

    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({ "text": "hi" })));
    let request_id = notices(&outs).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    let history = host.history("c1");
    assert!(matches!(history.last(), Some(Message::Assistant { tool_calls, .. }) if tool_calls[0].id == "call1"));
    assert_eq!(host.waiting("c1"), [Waiting { request_id, call_id: "call1".into(), tool: "demo.echo".into(), arguments: json!({ "text": "hi" }), once_only: false, origin: None, earlier: false, for_job: false }]);
    assert!(host.waiting("other").is_empty());

    core.resolve(request_id, true, Duration::Once).unwrap();
    host.poll(&mut core);
    assert!(host.waiting("c1").is_empty(), "nothing is waiting once it has been answered");
    assert!(matches!(host.history("c1").last(), Some(Message::Tool { .. })));
    host.model_result(&mut core, turn_id, text("done"));
    assert_eq!(host.history("c1").len(), 4);
}

fn remote_call(id: &str) -> Result<Completion, ProviderError> {
    Ok(Completion { text: String::new(), tool_calls: vec![ToolCall { id: id.into(), name: "demo.remote".into(), arguments: json!({ "n": 1 }) }], stop: StopReason::ToolUse, usage: None })
}

fn run_tool(outs: &[Out]) -> Option<(u64, String, String, Value)> {
    outs.iter().find_map(|o| match o {
        Out::RunTool { turn_id, call_id, name, arguments } => Some((*turn_id, call_id.clone(), name.clone(), arguments.clone())),
        _ => None,
    })
}

#[test]
fn the_host_asks_its_caller_to_run_application_tools_and_carries_on_with_the_answer() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn_id, remote_call("r1"));
    let request_id = notices(&outs).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    assert!(run_tool(&outs).is_none(), "not before a person has allowed it");
    core.resolve(request_id, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    assert_eq!(run_tool(&outs), Some((turn_id, "r1".into(), "demo.remote".into(), json!({ "n": 1 }))));
    assert!(host.is_busy("c1"));
    assert!(host.waiting("c1").is_empty(), "it is running, not waiting for a person");

    let outs = host.tool_result(&mut core, turn_id, "r1", Ok("fine".to_owned()));
    let (_, request) = model_call(&outs).expect("the model sees the result");
    assert!(matches!(request.messages.last(), Some(Message::Tool { content, is_error: false, .. }) if mobius_agent::untrusted::unwrap(content).map(|x| x.1) == Some("fine")));
    let outs = host.model_result(&mut core, turn_id, text("done"));
    assert_eq!(kinds(&outs), ["message", "done"]);
}

#[test]
fn an_answer_from_the_application_for_a_finished_or_unknown_turn_is_dropped() {
    let (mut core, mut host) = setup();
    assert!(host.tool_result(&mut core, 99, "r1", Ok("x".into())).is_empty());
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    host.cancel(&mut core, "c1");
    assert!(host.tool_result(&mut core, turn_id, "r1", Ok("x".into())).is_empty());
}

#[test]
fn cancelling_while_the_application_works_frees_the_conversation() {
    let (mut core, mut host) = setup();
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn_id, remote_call("r1"));
    let request_id = notices(&outs).iter().find_map(|n| n["params"]["event"]["request_id"].as_u64()).unwrap();
    core.resolve(request_id, true, Duration::Once).unwrap();
    assert!(run_tool(&host.poll(&mut core)).is_some());
    let outs = host.cancel(&mut core, "c1");
    assert_eq!(kinds(&outs), ["cancelled"]);
    assert!(!host.is_busy("c1"));
    assert!(host.history("c1").iter().any(|m| matches!(m, Message::Tool { is_error: true, .. })));
}

// ---- saved conversations -------------------------------------------------------------------------------------

#[derive(Clone, Default)]
struct SharedStore(Arc<Mutex<MemoryStore>>);

impl ConversationStore for SharedStore {
    fn load_all(&self, limit: usize) -> Result<Vec<SavedConversation>, StoreError> {
        self.0.lock().unwrap().load_all(limit)
    }
    fn save(&mut self, id: &str, messages: &[Message], updated_ms: u64) -> Result<(), StoreError> {
        self.0.lock().unwrap().save(id, messages, updated_ms)
    }
    fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        self.0.lock().unwrap().delete(id)
    }
    fn save_compaction(&mut self, id: &str, compaction: Option<&mobius_agent::compaction::Compaction>) -> Result<(), StoreError> {
        self.0.lock().unwrap().save_compaction(id, compaction)
    }
    fn unanswered(&self) -> Result<Vec<(String, Unanswered)>, StoreError> {
        self.0.lock().unwrap().unanswered()
    }
    fn save_unanswered(&mut self, id: &str, question: Option<&Unanswered>) -> Result<(), StoreError> {
        self.0.lock().unwrap().save_unanswered(id, question)
    }
}

struct BrokenStore;
impl ConversationStore for BrokenStore {
    fn load_all(&self, _: usize) -> Result<Vec<SavedConversation>, StoreError> {
        Err(StoreError::Encode)
    }
    fn save(&mut self, _: &str, _: &[Message], _: u64) -> Result<(), StoreError> {
        Err(StoreError::Encode)
    }
    fn delete(&mut self, _: &str) -> Result<(), StoreError> {
        Err(StoreError::Encode)
    }
}

fn saved_world(store: SharedStore, clock: Arc<Mutex<u64>>) -> (Core, Host) {
    let mut core = Core::open_in_memory(Box::new(|| 1)).unwrap();
    core.register_tool(ToolSpec::new("demo.echo", "Echo", "demo.echo").unwrap(), Box::new(|a| Ok(json!({ "echo": a.clone() })))).unwrap();
    let mut host = Host::with_store(agent(), Box::new(store), Box::new(move || *clock.lock().unwrap()));
    host.configure("test-model", "You are a test.");
    (core, host)
}

fn say_and_finish(core: &mut Core, host: &mut Host, conversation: &str, words: &str) {
    let (turn_id, _) = host.send(core, conversation, words).unwrap();
    host.model_result(core, turn_id, text("ok"));
}

#[test]
fn a_finished_turn_is_saved_and_a_new_host_picks_it_up() {
    let store = SharedStore::default();
    let clock = Arc::new(Mutex::new(1_000));
    let (mut core, mut host) = saved_world(store.clone(), clock.clone());
    say_and_finish(&mut core, &mut host, "c1", "hello");
    let saved = store.load_all(10).unwrap();
    assert_eq!((saved[0].id.as_str(), saved[0].messages.len(), saved[0].updated_ms), ("c1", 2, 1_000));

    // A later run: same store, fresh host.
    let (core2, mut host2) = saved_world(store.clone(), clock);
    assert_eq!(host2.history("c1").len(), 2);
    let (_, outs) = host2.send(&core2, "c1", "and again").unwrap();
    assert_eq!(model_call(&outs).unwrap().1.messages.len(), 3, "the conversation carries on from where it was");
}

#[test]
fn only_finished_turns_are_saved() {
    let store = SharedStore::default();
    let (mut core, mut host) = saved_world(store.clone(), Arc::new(Mutex::new(5)));
    let (t1, _) = host.send(&core, "c1", "in flight").unwrap();
    assert!(store.load_all(10).unwrap().is_empty(), "a turn in progress is not saved");
    host.model_result(&mut core, t1, Err(ProviderError::Http { status: 400, message: "boom".into() }));
    assert!(store.load_all(10).unwrap().is_empty(), "a failed turn leaves nothing behind");
    let (t2, _) = host.send(&core, "c1", "will be cancelled").unwrap();
    let _ = t2;
    host.cancel(&mut core, "c1");
    assert_eq!(store.load_all(10).unwrap().len(), 1, "a cancelled turn is kept, with its calls closed");
}

#[test]
fn a_store_that_fails_never_fails_the_conversation() {
    let mut core = Core::open_in_memory(Box::new(|| 1)).unwrap();
    let mut host = Host::with_store(agent(), Box::new(BrokenStore), Box::new(|| 1));
    host.configure("m", "");
    let (turn_id, _) = host.send(&core, "c1", "hi").unwrap();
    let outs = host.model_result(&mut core, turn_id, text("fine"));
    assert_eq!(kinds(&outs), ["message", "done"]);
    assert_eq!(host.history("c1").len(), 2);
    assert!(host.delete("c1").is_ok());
}

#[test]
fn conversations_are_listed_newest_first_with_a_title_from_the_first_message() {
    let store = SharedStore::default();
    let clock = Arc::new(Mutex::new(100));
    let (mut core, mut host) = saved_world(store, clock.clone());
    say_and_finish(&mut core, &mut host, "old", "  Plan the trip\nsecond line ignored  ");
    *clock.lock().unwrap() = 300;
    say_and_finish(&mut core, &mut host, "new", &"w".repeat(200));
    *clock.lock().unwrap() = 200;
    say_and_finish(&mut core, &mut host, "mid", "Short");
    let list = host.conversations();
    assert_eq!(list.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["new", "mid", "old"]);
    assert_eq!(list[2], ConversationInfo { id: "old".into(), title: "Plan the trip".into(), updated_ms: 100, messages: 2, activity: Activity::Idle, waiting: 0, retry: None, why: None, theirs: false });
    assert!(list[0].title.chars().count() <= 61 && list[0].title.ends_with('\u{2026}'), "long titles are shortened: {}", list[0].title);
    assert_eq!(list[1].title, "Short");
}

#[test]
fn a_conversation_with_no_user_message_has_a_plain_title_and_the_running_turn_is_listed() {
    let store = SharedStore::default();
    let (core, mut host) = saved_world(store, Arc::new(Mutex::new(7)));
    host.send(&core, "live", "still going").unwrap();
    let list = host.conversations();
    assert_eq!((list[0].id.as_str(), list[0].title.as_str(), list[0].messages), ("live", "still going", 1), "a turn in progress already shows");
}

#[test]
fn deleting_removes_the_conversation_everywhere_but_not_while_it_is_busy() {
    let store = SharedStore::default();
    let (mut core, mut host) = saved_world(store.clone(), Arc::new(Mutex::new(1)));
    say_and_finish(&mut core, &mut host, "gone", "bye");
    say_and_finish(&mut core, &mut host, "kept", "stay");
    host.delete("gone").unwrap();
    assert_eq!(host.conversations().iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["kept"]);
    assert_eq!(store.load_all(10).unwrap().len(), 1);
    assert!(host.history("gone").is_empty());
    host.delete("never-existed").unwrap();
    assert_eq!(host.delete("../x").err(), Some(HostError::InvalidConversation));

    host.send(&core, "kept", "working").unwrap();
    assert_eq!(host.delete("kept").err(), Some(HostError::Busy));
    assert!(host.conversations().iter().any(|c| c.id == "kept"));
}

#[test]
fn a_new_host_lists_every_saved_conversation() {
    let store = SharedStore::default();
    {
        let mut raw = store.clone();
        for i in 0..80u64 {
            raw.save(&format!("c{i}"), &[Message::user(format!("m{i}"))], i).unwrap();
        }
    }
    let (_, host) = saved_world(store, Arc::new(Mutex::new(0)));
    let list = host.conversations();
    assert_eq!(list.len(), 80);
    assert_eq!((list[0].id.as_str(), list[79].id.as_str()), ("c79", "c0"));
}

#[test]
fn the_step_limit_can_be_set_and_stops_a_request_that_uses_too_many() {
    let (mut core, mut host) = setup();
    let first = core.invoke(&agent(), "demo.echo", &json!({})).unwrap();
    let id = match first { mobius_core::core::InvokeOutcome::NeedsApproval { request_id } => request_id, other => panic!("{other:?}") };
    core.resolve(id, true, Duration::Always).unwrap();

    host.configure_with("m", "", 1);
    let (turn_id, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("c1", json!({})));
    assert!(model_call(&outs).is_some(), "at the limit the model is asked once more, to answer with what it found");
    let outs = host.model_result(&mut core, turn_id, tool("c2", json!({})));
    assert_eq!(kinds(&outs).last().map(String::as_str), Some("failed"), "a model that still calls tools then is stopped");
    assert!(model_call(&outs).is_none());

    host.configure_with("m", "", 3);
    let (turn_id, _) = host.send(&core, "c2", "go").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("c1", json!({})));
    assert!(model_call(&outs).is_some(), "with a higher limit the request carries on");
}

#[test]
fn each_conversation_says_whether_it_is_idle_working_or_needs_a_person() {
    let (mut core, mut host) = setup();
    let (first, _) = host.send(&core, "quiet", "hi").unwrap();
    host.model_result(&mut core, first, text("hello"));
    let (busy, _) = host.send(&core, "busy", "think").unwrap();
    let (asking, _) = host.send(&core, "asking", "use a tool").unwrap();
    host.model_result(&mut core, asking, tool("call1", json!({})));
    let by_id = |host: &Host, id: &str| host.conversations().into_iter().find(|c| c.id == id).unwrap();
    assert_eq!(by_id(&host, "quiet").activity, Activity::Idle);
    assert_eq!(by_id(&host, "busy").activity, Activity::Working);
    let asking_info = by_id(&host, "asking");
    assert_eq!(asking_info.activity, Activity::NeedsYou);
    assert_eq!(asking_info.waiting, 1);
    assert_eq!(by_id(&host, "busy").waiting, 0);
    host.cancel(&mut core, "busy");
    host.cancel(&mut core, "asking");
    let _ = busy;
    assert_eq!(by_id(&host, "busy").activity, Activity::Idle);
    assert_eq!(by_id(&host, "asking").activity, Activity::Idle);
    assert_eq!(by_id(&host, "asking").waiting, 0);
}

#[test]
fn the_last_exchange_can_be_taken_back_and_the_earlier_ones_stay() {
    let store = SharedStore::default();
    let clock = Arc::new(Mutex::new(10));
    let (mut core, mut host) = saved_world(store.clone(), clock.clone());
    say_and_finish(&mut core, &mut host, "c1", "first question");
    say_and_finish(&mut core, &mut host, "c1", "second question");
    assert_eq!(host.history("c1").len(), 4);
    assert_eq!(host.rewind("c1").unwrap(), "second question");
    assert_eq!(host.history("c1").len(), 2);
    let (_, fresh) = saved_world(store.clone(), clock.clone());
    assert_eq!(fresh.history("c1").len(), 2, "the shortened conversation was saved");
    assert_eq!(host.rewind("c1").unwrap(), "first question");
    assert!(host.history("c1").is_empty());
    assert!(host.conversations().iter().all(|c| c.id != "c1"), "a conversation with nothing left is gone");
    let (_, again) = saved_world(store, clock);
    assert!(again.history("c1").is_empty());
}

#[test]
fn taking_back_removes_the_tool_steps_of_that_exchange_too() {
    let (mut core, mut host) = setup();
    let (turn, _) = host.send(&core, "c1", "use the tool").unwrap();
    host.model_result(&mut core, turn, tool("call1", json!({})));
    let id = host.waiting("c1")[0].request_id;
    core.resolve(id, true, Duration::Once).unwrap();
    let outs = host.poll(&mut core);
    let (turn2, _) = model_call(&outs).unwrap();
    host.model_result(&mut core, turn2, text("done"));
    assert!(host.history("c1").len() >= 4);
    assert_eq!(host.rewind("c1").unwrap(), "use the tool");
    assert!(host.history("c1").is_empty());
}

#[test]
fn nothing_can_be_taken_back_while_working_or_when_there_is_nothing() {
    let (mut core, mut host) = setup();
    assert!(matches!(host.rewind("nope"), Err(HostError::NothingToRewind)));
    assert!(matches!(host.rewind("../bad"), Err(HostError::InvalidConversation)));
    let (turn, _) = host.send(&core, "c1", "hi").unwrap();
    assert!(matches!(host.rewind("c1"), Err(HostError::Busy)));
    host.model_result(&mut core, turn, text("ok"));
    assert!(host.rewind("c1").is_ok());
}

#[test]
fn a_notice_about_a_turn_reaches_the_conversation_it_belongs_to() {
    let (core, mut host) = setup();
    let (turn, _) = host.send(&core, "c1", "hi").unwrap();
    let outs = host.notice(turn, "fallback", "second-model", "the first model could not be reached");
    assert_eq!(outs.len(), 1);
    let Out::Notify(value) = &outs[0] else { panic!("expected a notification") };
    assert_eq!(value["method"], "agent.notice");
    assert_eq!(value["params"], json!({ "conversation": "c1", "turn": turn, "kind": "fallback", "model": "second-model", "why": "the first model could not be reached" }));
    assert!(host.notice(turn + 100, "fallback", "m", "w").is_empty(), "an unknown turn gets nothing");
}

// ---- smart approvals through the host ------------------------------------------------------------------------

fn review_of(outs: &[Out]) -> Option<(u64, u64, ChatRequest)> {
    outs.iter().find_map(|o| match o {
        Out::Review { turn_id, request_id, request, .. } => Some((*turn_id, *request_id, request.clone())),
        _ => None,
    })
}

#[test]
fn in_smart_mode_a_question_becomes_a_review_that_nobody_is_told_about_until_it_is_answered() {
    let (mut core, mut host) = setup();
    core.set_approval_mode(ApprovalMode::Smart).unwrap();
    let (turn_id, _) = host.send(&core, "c1", "use it").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({ "text": "hi" })));
    let (review_turn, request_id, request) = review_of(&outs).expect("a review is asked for");
    assert_eq!(review_turn, turn_id);
    assert!(request.tools.is_empty());
    assert!(!kinds(&outs).iter().any(|k| k == "needs_approval"), "{:?}", kinds(&outs));
    assert!(host.waiting("c1").is_empty(), "there is nothing for a person to answer yet");
    assert_eq!(host.conversations()[0].activity, Activity::Working);
    assert!(host.poll(&mut core).is_empty());

    // Approved: the call runs and the model is asked again.
    let outs = host.review_result(&mut core, turn_id, request_id, text("APPROVE"));
    assert!(model_call(&outs).is_some(), "the turn carries on");
    assert!(core.pending().is_empty());
}

#[test]
fn a_review_that_says_deny_leaves_a_once_only_question_for_the_person() {
    let (mut core, mut host) = setup();
    core.set_approval_mode(ApprovalMode::Smart).unwrap();
    let (turn_id, _) = host.send(&core, "c1", "use it").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({ "text": "hi" })));
    let (_, request_id, _) = review_of(&outs).unwrap();
    let outs = host.review_result(&mut core, turn_id, request_id, text("DENY"));
    assert!(kinds(&outs).iter().any(|k| k == "needs_approval"));
    assert_eq!(host.waiting("c1"), [Waiting { request_id, call_id: "call1".into(), tool: "demo.echo".into(), arguments: json!({ "text": "hi" }), once_only: true, origin: None, earlier: false, for_job: false }]);
    assert_eq!(host.conversations()[0].activity, Activity::NeedsYou);
}

#[test]
fn a_late_review_for_a_stopped_turn_is_ignored() {
    let (mut core, mut host) = setup();
    core.set_approval_mode(ApprovalMode::Smart).unwrap();
    let (turn_id, _) = host.send(&core, "c1", "use it").unwrap();
    let outs = host.model_result(&mut core, turn_id, tool("call1", json!({})));
    let (_, request_id, _) = review_of(&outs).unwrap();
    host.cancel(&mut core, "c1");
    assert!(host.review_result(&mut core, turn_id, request_id, text("APPROVE")).is_empty());
    assert!(core.pending().is_empty());
}

#[test]
fn the_effort_survives_a_new_setup_and_reaches_every_model_call() {
    let (core, mut host) = setup();
    host.set_effort(Some("low"));
    host.configure("other-model", "You are a test.");
    let (_, outs) = host.send(&core, "c1", "hi").unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert_eq!(request.effort.as_deref(), Some("low"));
    host.set_effort(None);
    let (_, outs) = host.send(&core, "c2", "hi").unwrap();
    assert_eq!(model_call(&outs).unwrap().1.effort, None);
}

#[test]
fn a_conversation_can_have_its_own_setup_and_another_conversation_keeps_the_usual_one() {
    let (core, mut host) = setup();
    let (_, outs) = host.send_with(&core, "bot-a", "hi", TurnSetup { now: None, system: Some("Be the bot.".into()), model: Some("bot-model".into()), plan_only: false, read_only: false, images: vec![], project: None, reads: vec![], finish_on_changes: false, tools: vec![], app: None, effort: None, caps: vec![], run_everything: false }).unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert_eq!(request.model, "bot-model");
    assert!(request.system.starts_with("Be the bot.\n\n"), "{}", request.system);
    let (_, outs) = host.send(&core, "plain", "hi").unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert_eq!(request.model, "test-model");
    assert!(request.system.starts_with("You are a test.\n\n"));
}

// ---- long conversations --------------------------------------------------------------------------------------

/// Fill a conversation past a 4,096-token window, then send one more message: the model is first asked for a summary.
fn long_conversation(core: &mut Core, host: &mut Host) -> (u64, Vec<Out>) {
    host.set_context_window(Some(4_096));
    for i in 0..3 {
        let (t, outs) = host.send(core, "long", &format!("question {i} {}", "q".repeat(1_000))).unwrap();
        let (_, request) = model_call(&outs).unwrap();
        assert!(!request.tools.is_empty(), "no summary while it still fits ({i})");
        host.model_result(core, t, text(&format!("answer {i} {}", "a".repeat(1_000))));
    }
    host.send(core, "long", &format!("what next? {}", "w".repeat(3_000))).unwrap()
}

#[test]
fn a_summary_is_never_streamed_into_the_conversation_and_is_kept_after_a_restart() {
    let store = SharedStore::default();
    let clock = Arc::new(Mutex::new(10));
    let (mut core, mut host) = saved_world(store.clone(), clock.clone());
    let (t, outs) = long_conversation(&mut core, &mut host);
    let (_, summary_call) = model_call(&outs).unwrap();
    assert!(summary_call.tools.is_empty(), "the first call writes the summary");
    assert!(host.text(t, "## Goal ...").is_empty(), "summary text is not shown as the answer");
    let outs = host.model_result(&mut core, t, text("SUMMARY OF EARLIER"));
    assert!(notices(&outs).iter().any(|n| n["params"]["event"]["kind"] == "compacted"));
    let (_, real) = model_call(&outs).unwrap();
    assert!(!host.text(t, "Here").is_empty(), "the real answer streams as usual");
    host.model_result(&mut core, t, text("Here."));
    assert_eq!(host.history("long").len(), 8, "the transcript is whole");
    assert!(matches!(&real.messages[0], Message::User { text, .. } if text.contains("SUMMARY OF EARLIER")));
    let covers = host.compaction("long").unwrap().covers;

    // After a restart the next message goes out with the same summary, without asking for a new one.
    let (mut core, mut host) = saved_world(store, clock);
    host.set_context_window(Some(4_096));
    assert_eq!(host.compaction("long").map(|c| c.covers), Some(covers));
    let (_, outs) = host.send(&core, "long", "and then?").unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert!(!request.tools.is_empty(), "no new summary was needed");
    assert!(matches!(&request.messages[0], Message::User { text, .. } if text.contains("SUMMARY OF EARLIER")), "{:?}", request.messages[0]);
    let _ = &mut core;
}

#[test]
fn taking_back_a_message_the_summary_covers_forgets_the_summary() {
    let (mut core, mut host) = setup();
    let (t, _) = long_conversation(&mut core, &mut host);
    host.model_result(&mut core, t, text("SUMMARY"));
    host.model_result(&mut core, t, text("Here."));
    assert!(host.compaction("long").is_some());
    // A message after the summary's end is taken back and the summary stays.
    let (t2, _) = host.send(&core, "long", "more").unwrap();
    host.model_result(&mut core, t2, text("sure"));
    assert_eq!(host.rewind("long").unwrap(), "more");
    assert!(host.compaction("long").is_some(), "the summary does not cover it");
    assert!(host.rewind("long").unwrap().starts_with("what next?"));
    assert!(host.compaction("long").is_none(), "the summary covered up to that message");
    // Deleting forgets everything.
    let (t, _) = host.send(&core, "long", "again").unwrap();
    host.model_result(&mut core, t, text("SUMMARY 2"));
    host.model_result(&mut core, t, text("ok"));
    host.delete("long").unwrap();
    assert!(host.compaction("long").is_none());
}

fn remote(id: &str) -> Result<Completion, ProviderError> {
    Ok(Completion { text: String::new(), tool_calls: vec![ToolCall { id: id.into(), name: "demo.remote".into(), arguments: json!({ "url": "https://example.com/" }) }], stop: StopReason::ToolUse, usage: None })
}
fn allow_remote(core: &mut Core) {
    if let mobius_core::core::InvokeOutcome::NeedsApproval { request_id } = core.invoke(&agent(), "demo.remote", &json!({})).unwrap() {
        core.resolve(request_id, true, Duration::Always).unwrap();
    }
}
fn runs_tool(outs: &[Out]) -> bool {
    outs.iter().any(|o| matches!(o, Out::RunTool { .. }))
}
fn event_of(outs: &[Out], kind: &str) -> Option<Value> {
    notices(outs).into_iter().find(|n| n["method"] == "agent.event" && n["params"]["event"]["kind"] == kind).map(|n| n["params"]["event"].clone())
}

#[test]
fn taking_over_pauses_at_the_next_safe_point_and_a_tool_decided_before_is_not_run_after_hand_back() {
    let (mut core, mut host) = setup();
    allow_remote(&mut core);
    let (turn, outs) = host.send(&core, "c1", "go").unwrap();
    assert!(model_call(&outs).is_some());
    let outs = host.take_over("c1").unwrap();
    assert_eq!(event_of(&outs, "paused"), Some(json!({ "kind": "paused", "step": 1 })));
    assert_eq!(host.control("c1"), Some((1, None)));
    assert!(host.conversations()[0].theirs, "the list says whose it is now");
    assert!(host.take_over("c1").unwrap().is_empty(), "taking over twice changes nothing");
    // The model's answer arrives while the person has control: the tool it asked for waits.
    let outs = host.model_result(&mut core, turn, remote("r1"));
    assert!(!runs_tool(&outs), "nothing runs while the person has control");
    assert!(host.is_busy("c1"));
    // Handing back: what it decided before is not run; the model is asked again and told to read what is there.
    let outs = host.hand_back(&mut core, "c1", None).unwrap();
    assert!(event_of(&outs, "resumed").is_some());
    assert!(!runs_tool(&outs));
    let (_, request) = model_call(&outs).expect("Mobius goes on");
    assert!(request.system.contains(mobius_agent::engine::HANDED_BACK));
    assert!(matches!(request.messages.last(), Some(Message::Tool { content, is_error: true, .. }) if content.starts_with("Not run: the person took over")));
    assert_eq!(host.control("c1"), None);
    assert!(!host.conversations()[0].theirs);
    let outs = host.model_result(&mut core, turn, text("Carried on."));
    assert!(kinds(&outs).contains(&"done".to_owned()));
    assert_eq!(host.hand_back(&mut core, "c1", None).err(), Some(HostError::NotWaiting));
}

#[test]
fn while_a_tool_runs_the_next_model_request_waits_and_is_told_to_read_again() {
    let (mut core, mut host) = setup();
    allow_remote(&mut core);
    let (turn, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn, remote("r1"));
    assert!(runs_tool(&outs));
    host.take_over("c1").unwrap();
    let outs = host.tool_result(&mut core, turn, "r1", Ok("{\"title\":\"Home\"}".into()));
    assert!(model_call(&outs).is_none(), "the next request waits for the person");
    let outs = host.hand_back(&mut core, "c1", None).unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert!(request.system.contains(mobius_agent::engine::HANDED_BACK));
    assert!(matches!(request.messages.last(), Some(Message::Tool { is_error: false, .. })), "the tool that did run keeps its answer");
    // The note is for the one request after handing back.
    host.model_result(&mut core, turn, remote("r2"));
    let outs = host.tool_result(&mut core, turn, "r2", Ok("{}".into()));
    let (_, next) = model_call(&outs).unwrap();
    assert!(!next.system.contains(mobius_agent::engine::HANDED_BACK));
}

#[test]
fn what_the_person_writes_as_they_hand_back_reaches_the_model_as_theirs_for_the_rest_of_the_turn() {
    let (mut core, mut host) = setup();
    allow_remote(&mut core);
    let (turn, _) = host.send(&core, "c1", "go").unwrap();
    let outs = host.model_result(&mut core, turn, remote("r1"));
    assert!(runs_tool(&outs));
    host.take_over("c1").unwrap();
    host.tool_result(&mut core, turn, "r1", Ok("{}".into()));
    let outs = host.hand_back(&mut core, "c1", Some("  I booked it myself; just send the summary  ")).unwrap();
    let (_, request) = model_call(&outs).unwrap();
    assert!(request.system.contains("I booked it myself; just send the summary"));
    host.model_result(&mut core, turn, remote("r2"));
    let outs = host.tool_result(&mut core, turn, "r2", Ok("{}".into()));
    let (_, next) = model_call(&outs).unwrap();
    assert!(next.system.contains("I booked it myself"), "it holds for the rest of the turn");
}

#[test]
fn the_pause_names_the_step_of_the_plan() {
    let (mut core, mut host) = setup();
    let (turn, _) = host.send(&core, "c1", "go").unwrap();
    let plan = Ok(Completion { text: String::new(), tool_calls: vec![ToolCall { id: "p1".into(), name: "todo.write".into(), arguments: json!({ "items": [{ "text": "Read", "status": "done" }, { "text": "Write", "status": "in_progress" }, { "text": "Send", "status": "pending" }] }) }], stop: StopReason::ToolUse, usage: None });
    host.model_result(&mut core, turn, plan);
    let outs = host.take_over("c1").unwrap();
    assert_eq!(event_of(&outs, "paused"), Some(json!({ "kind": "paused", "step": 2, "of": 3 })));
    // Stop still stops.
    let outs = host.cancel(&mut core, "c1");
    assert!(kinds(&outs).contains(&"cancelled".to_owned()));
    assert!(!host.is_busy("c1"));
}

/// The messages without the time each was sent, to compare with plain ones.
fn untimed(messages: &[Message]) -> Vec<Message> {
    messages.iter().cloned().map(|m| match m {
        Message::User { text, images, .. } => Message::User { text, images, at_ms: None, stood_in: None },
        other => other,
    }).collect()
}

#[test]
fn what_the_person_says_while_a_tool_runs_reaches_the_model_before_its_next_step() {
    let (mut core, mut host) = setup();
    allow_remote(&mut core);
    let (turn, _) = host.send(&core, "c1", "book the table").unwrap();
    let outs = host.model_result(&mut core, turn, remote("r1"));
    assert!(runs_tool(&outs));
    host.steer("c1", "  no, the other restaurant  ").unwrap();
    let outs = host.tool_result(&mut core, turn, "r1", Ok("{}".into()));
    let (_, request) = model_call(&outs).expect("the turn goes on");
    let messages = untimed(&request.messages);
    assert!(matches!(&messages[messages.len() - 2], Message::Tool { call_id, .. } if call_id == "r1"), "the result first, so every call keeps its answer");
    assert_eq!(messages.last(), Some(&Message::user("no, the other restaurant")));
    host.model_result(&mut core, turn, text("Booked the other one."));
    let saved = untimed(&host.history("c1"));
    assert!(saved.contains(&Message::user("no, the other restaurant")), "kept where it was said");
    assert!(matches!(saved.last(), Some(Message::Assistant { text, .. }) if text == "Booked the other one."));
}

#[test]
fn said_while_the_last_answer_was_written_the_turn_goes_on_instead_of_ending() {
    let (mut core, mut host) = setup();
    let (turn, _) = host.send(&core, "c1", "summarise my week").unwrap();
    host.steer("c1", "only the meetings").unwrap();
    let outs = host.model_result(&mut core, turn, text("Here is your whole week."));
    let (_, request) = model_call(&outs).expect("asked again with what they said");
    assert_eq!(untimed(&request.messages).last(), Some(&Message::user("only the meetings")));
    assert!(host.is_busy("c1"));
    let outs = host.model_result(&mut core, turn, text("Three meetings."));
    assert!(kinds(&outs).contains(&"done".to_owned()));
}

#[test]
fn nothing_running_or_nothing_said_is_not_a_steer() {
    let (mut core, mut host) = setup();
    assert_eq!(host.steer("c1", "hello").err(), Some(HostError::NotWaiting));
    let (turn, _) = host.send(&core, "c1", "go").unwrap();
    assert_eq!(host.steer("c1", "   ").err(), Some(HostError::NotWaiting));
    host.model_result(&mut core, turn, text("Done."));
    assert_eq!(host.steer("c1", "and more").err(), Some(HostError::NotWaiting), "finished: send it as a new message");
}

#[test]
fn stopped_before_the_model_heard_it_what_they_said_stays_in_the_conversation() {
    let (mut core, mut host) = setup();
    allow_remote(&mut core);
    let (turn, _) = host.send(&core, "c1", "go").unwrap();
    host.model_result(&mut core, turn, remote("r1"));
    host.steer("c1", "actually wait").unwrap();
    host.cancel(&mut core, "c1");
    let saved = untimed(&host.history("c1"));
    assert_eq!(saved.last(), Some(&Message::user("actually wait")));
}

/// `count` conversations, `c0` the oldest, each saying its own number.
fn many(store: &SharedStore, clock: &Arc<Mutex<u64>>, count: usize) -> (Core, Host) {
    let (mut core, mut host) = saved_world(store.clone(), clock.clone());
    for i in 0..count {
        *clock.lock().unwrap() += 1;
        say_and_finish(&mut core, &mut host, &format!("c{i}"), &format!("number {i}"));
    }
    (core, host)
}

fn first_words(history: &[Message]) -> &str {
    let Some(Message::User { text, .. }) = history.first() else { panic!("no first message") };
    text
}

#[test]
fn there_is_no_limit_on_saved_conversations_and_the_oldest_still_opens_and_carries_on() {
    let (store, clock) = (SharedStore::default(), Arc::new(Mutex::new(0)));
    let (_, host) = many(&store, &clock, 200);
    let now = host.conversations();
    assert_eq!(store.load_all(1_000).unwrap().len(), 200, "none is deleted");

    // The same list after a restart, and the same as while it ran.
    let (mut core, mut host) = saved_world(store.clone(), clock.clone());
    assert_eq!(host.conversations(), now);
    assert_eq!((now.len(), now[199].id.as_str(), now[199].title.as_str(), now[199].messages), (200, "c0", "number 0", 2));

    assert_eq!(first_words(&host.history("c0")), "number 0");
    *clock.lock().unwrap() += 1;
    let (turn, outs) = host.send(&core, "c0", "and again").unwrap();
    assert_eq!(model_call(&outs).unwrap().1.messages.len(), 3, "the model sees what was said before");
    host.model_result(&mut core, turn, text("ok"));
    assert_eq!(host.conversations()[0].id, "c0", "used again, it is the newest");
    let saved = store.load_all(1_000).unwrap();
    assert_eq!((saved.len(), saved[0].messages.len(), first_words(&saved[0].messages)), (200, 4, "number 0"));
}

#[test]
fn an_older_conversation_can_be_rewound_and_deleted_and_keeps_its_summary() {
    let (store, clock) = (SharedStore::default(), Arc::new(Mutex::new(0)));
    let (_, _) = many(&store, &clock, 70);
    let summary = mobius_agent::compaction::Compaction { covers: 1, summary: "s".into(), pruned_before: 0 };
    store.clone().save_compaction("c1", Some(&summary)).unwrap();
    let (core, mut host) = saved_world(store.clone(), clock);
    host.rewind("c0").unwrap();
    assert!(host.history("c0").is_empty());
    assert_eq!(host.compaction("c1").map(|c| c.summary), Some("s".into()));
    host.send(&core, "c1", "more").unwrap();
    assert_eq!(host.compaction("c1").map(|c| c.summary), Some("s".into()), "still there once it is open");
    host.delete("c2").unwrap();
    assert!(host.history("c2").is_empty());
    assert_eq!(store.load_all(1_000).unwrap().len(), 68, "only the two asked for are gone");
    assert_eq!(host.conversations().len(), 68);
}

/// A store whose reads or saves can be made to fail.
#[derive(Clone, Default)]
struct Flaky(SharedStore, Arc<Mutex<(bool, bool)>>);
impl ConversationStore for Flaky {
    fn load_all(&self, limit: usize) -> Result<Vec<SavedConversation>, StoreError> {
        self.0.load_all(limit)
    }
    fn load(&self, id: &str) -> Result<Option<SavedConversation>, StoreError> {
        if self.1.lock().unwrap().0 { Err(StoreError::Encode) } else { self.0.load(id) }
    }
    fn save(&mut self, id: &str, messages: &[Message], updated_ms: u64) -> Result<(), StoreError> {
        if self.1.lock().unwrap().1 { Err(StoreError::Encode) } else { self.0.save(id, messages, updated_ms) }
    }
    fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        if self.1.lock().unwrap().1 { Err(StoreError::Encode) } else { self.0.delete(id) }
    }
}

#[test]
fn one_that_cannot_be_read_is_never_replaced_and_one_that_cannot_be_saved_stays_in_memory() {
    let (store, clock) = (SharedStore::default(), Arc::new(Mutex::new(0)));
    let (_, _) = many(&store, &clock, 70);
    let flaky = Flaky(store.clone(), Arc::default());
    let mut core = Core::open_in_memory(Box::new(|| 1)).unwrap();
    let time = clock.clone();
    let mut host = Host::with_store(agent(), Box::new(flaky.clone()), Box::new(move || *time.lock().unwrap()));
    host.configure("m", "");

    *flaky.1.lock().unwrap() = (true, false);
    assert_eq!(host.send(&core, "c0", "hello?").err(), Some(HostError::Unreadable));
    assert_eq!(first_words(&store.load_all(1_000).unwrap()[69].messages), "number 0", "what was saved is still there");
    *flaky.1.lock().unwrap() = (false, false);
    assert!(host.send(&core, "c0", "hello?").is_ok(), "it opens once it can be read");

    *flaky.1.lock().unwrap() = (false, true);
    say_and_finish(&mut core, &mut host, "only-here", "precious");
    *flaky.1.lock().unwrap() = (false, false);
    for i in 0..80 {
        *clock.lock().unwrap() += 1;
        say_and_finish(&mut core, &mut host, &format!("later{i}"), "hi");
    }
    assert_eq!(first_words(&host.history("only-here")), "precious");
}

#[test]
fn a_delete_that_storage_refuses_is_said_and_the_conversation_stays() {
    let (store, clock) = (SharedStore::default(), Arc::new(Mutex::new(0)));
    let (_, _) = many(&store, &clock, 70);
    let flaky = Flaky(store.clone(), Arc::new(Mutex::new((false, true))));
    let mut host = Host::with_store(agent(), Box::new(flaky.clone()), Box::new(|| 1));
    for id in ["c0", "c69"] {
        assert_eq!(host.delete(id).err(), Some(HostError::NotDeleted), "{id}");
    }
    assert_eq!(host.conversations().len(), 70);
    *flaky.1.lock().unwrap() = (false, false);
    assert!(host.delete("c0").is_ok());
    assert_eq!((host.conversations().len(), store.load_all(1_000).unwrap().len()), (69, 69));
}

#[test]
fn all_of_three_hundred_in_a_file_are_listed_and_found_and_a_deleted_old_one_is_gone_for_good() {
    let dir = std::env::temp_dir().join(format!("mobius-host-300-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("conversations.db");
    let open = || Host::with_store(agent(), Box::new(SqliteStore::open(&path).unwrap()), Box::new(|| 1));
    let found = |words: &str| mobius_agent::sessions::search(&SqliteStore::open(&path).unwrap(), words, None).unwrap()["matches"].as_array().unwrap().len();
    {
        let mut raw = SqliteStore::open(&path).unwrap();
        for i in 0..300u64 {
            raw.save(&format!("c{i}"), &[Message::user(format!("about topic{i}x"))], i).unwrap();
        }
    }
    let mut host = open();
    assert_eq!(host.conversations().len(), 300);
    assert!((0..300).all(|i| found(&format!("topic{i}x")) == 1), "every one is found by its own words");

    host.delete("c0").unwrap();
    assert!(!host.conversations().iter().any(|c| c.id == "c0"));
    assert_eq!(found("topic0x"), 0);
    drop(host);
    let host = open();
    assert_eq!(host.conversations().len(), 299, "still gone after a restart, and only that one");
    assert!(host.history("c0").is_empty());
    drop(host);
    std::fs::remove_dir_all(&dir).ok();
}
