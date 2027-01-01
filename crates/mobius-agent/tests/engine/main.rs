#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
//! The turn engine against a real core and a scripted provider: the behaviour a conversation depends on.
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use mobius_agent::engine::{AgentEvent, Engine, EngineConfig, Step, Turn, TurnSetup};
use mobius_agent::message::{Message, ToolCall};
use mobius_agent::provider::{ChatRequest, Completion, Provider, ProviderError, ScriptedProvider, StopReason};
use mobius_agent::untrusted;
use mobius_core::core::{Core, ToolSpec};
use mobius_core::model::{Duration, Principal, PrincipalKind};
use mobius_core::permissions::ApprovalMode;
use serde_json::{Value, json};

mod answers;
mod reviews;

fn agent() -> Principal {
    Principal::new(PrincipalKind::Agent, "mobius-agent").unwrap()
}

struct World {
    core: Core,
    engine: Engine,
    runs: Arc<AtomicUsize>,
}

fn world(max_steps: u32) -> World {
    let mut core = Core::open_in_memory(Box::new(|| 1_000)).unwrap();
    let runs = Arc::new(AtomicUsize::new(0));
    let counter = runs.clone();
    core.register_tool(
        ToolSpec::new("demo.echo", "Returns its arguments.", "demo.echo").unwrap().with_input_schema(json!({ "type": "object", "properties": { "text": { "type": "string" } } })),
        Box::new(move |args| {
            counter.fetch_add(1, Ordering::SeqCst);
            Ok(json!({ "echo": args.clone() }))
        }),
    )
    .unwrap();
    core.register_tool(ToolSpec::new("demo.fail", "Always fails.", "demo.fail").unwrap(), Box::new(|_| Err("it broke".to_owned()))).unwrap();
    core.register_tool(ToolSpec::new("demo.panic", "Always panics.", "demo.panic").unwrap(), Box::new(|_| panic!("handler bug"))).unwrap();
    core.register_external_tool(ToolSpec::new("demo.remote", "Run by the application.", "demo.remote").unwrap()).unwrap();
    core.register_tool(ToolSpec::new("demo.big", "Returns a huge result.", "demo.big").unwrap(), Box::new(|_| Ok(json!({ "blob": "x".repeat(100_000) })))).unwrap();
    let engine = Engine::new(EngineConfig { model: "test-model".into(), system: "You are a test.".into(), max_steps, principal: agent() });
    World { core, engine, runs }
}

fn allow_always(w: &mut World, tool: &str) {
    let outcome = w.core.invoke(&agent(), tool, &json!({})).unwrap();
    let id = match outcome {
        mobius_core::core::InvokeOutcome::NeedsApproval { request_id } => request_id,
        other => panic!("{other:?}"),
    };
    w.core.resolve(id, true, Duration::Always).unwrap();
}

fn call(id: &str, name: &str, arguments: Value) -> ToolCall {
    ToolCall { id: id.into(), name: name.into(), arguments }
}
fn text(t: &str) -> Result<Completion, ProviderError> {
    Ok(Completion { text: t.into(), tool_calls: vec![], stop: StopReason::EndTurn, usage: None })
}
fn calls(t: &str, calls: Vec<ToolCall>) -> Result<Completion, ProviderError> {
    Ok(Completion { text: t.into(), tool_calls: calls, stop: StopReason::ToolUse, usage: None })
}

/// Play model calls until the turn needs something other than a model.
fn drive(w: &mut World, turn: &mut Turn, provider: &ScriptedProvider, mut step: Step) -> Step {
    loop {
        match step {
            Step::CallModel(request) => {
                let result = provider.complete(&request, &mut |_| true);
                step = w.engine.on_model(turn, &mut w.core, result);
            }
            other => return other,
        }
    }
}

fn tool_messages(turn: &Turn) -> Vec<(String, String, bool)> {
    turn.messages().iter().filter_map(|m| match m { Message::Tool { call_id, content, is_error, .. } => Some((call_id.clone(), content.clone(), *is_error)), _ => None }).collect()
}

#[test]
fn a_plain_answer_ends_the_turn_and_the_first_request_describes_the_conversation() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![text("Hello there.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![Message::user("earlier"), Message::Assistant { text: "ok".into(), tool_calls: vec![] }], "hi", 7);
    assert_eq!(turn.id, 7);
    let request: ChatRequest = match &step { Step::CallModel(r) => r.clone(), other => panic!("{other:?}") };
    assert_eq!(request.model, "test-model");
    assert_eq!(request.system, with_rule("You are a test."));
    assert_eq!(request.messages.len(), 3);
    assert!(matches!(&request.messages[2], Message::User { text, at_ms: Some(_), .. } if text == "hi"), "the new message carries the time it was sent");
    let names: Vec<&str> = request.tools.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names, ["demo.big", "demo.echo", "demo.fail", "demo.panic", "demo.remote", "todo.write", "ask.person"], "every registered tool is offered, in a stable order, then the engine's own");
    assert_eq!(request.tools[1].input_schema["properties"]["text"]["type"], "string");

    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert!(turn.is_finished());
    assert_eq!(turn.messages().last(), Some(&Message::Assistant { text: "Hello there.".into(), tool_calls: vec![] }));
    let events = turn.drain_events();
    assert!(matches!(events[0], AgentEvent::Context { used, limit } if used > 0 && limit > used), "each model call says how full the window is: {:?}", events[0]);
    assert_eq!(events[1..], [AgentEvent::Message { text: "Hello there.".into() }, AgentEvent::Done]);
    assert!(turn.drain_events().is_empty(), "events are handed over once");
}

#[test]
fn an_allowed_tool_call_runs_and_its_result_goes_back_to_the_model() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("Let me check.", vec![call("c1", "demo.echo", json!({ "text": "ping" }))]), text("It said ping.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "echo ping", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    let results = tool_messages(&turn);
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].0, "c1");
    assert!(results[0].1.contains("ping") && !results[0].2);
    let second = &provider.requests()[1];
    assert!(matches!(second.messages.last(), Some(Message::Tool { .. })), "the tool result is the newest message the model sees");
    assert!(second.messages.iter().any(|m| matches!(m, Message::Tool { call_id, .. } if call_id == "c1")));
    let kinds: Vec<AgentEvent> = turn.drain_events().into_iter().filter(|e| !matches!(e, AgentEvent::Context { .. })).collect();
    assert_eq!(kinds[0], AgentEvent::Message { text: "Let me check.".into() });
    // With what it was called with, so the conversation can name it.
    assert_eq!(kinds[1], AgentEvent::ToolCall { call_id: "c1".into(), name: "demo.echo".into(), arguments: json!({ "text": "ping" }) });
    assert_eq!(kinds[2], AgentEvent::ToolResult { call_id: "c1".into(), name: "demo.echo".into(), is_error: false });
}

#[test]
fn a_turn_that_ends_without_a_word_asks_the_model_once_more_without_reasoning() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    // A small local model: one call, then an empty answer (all of it spent thinking), then the line it was asked for.
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({ "text": "ping" }))]), text(""), text("I echoed ping.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "echo ping", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 3);
    assert_eq!((checks(&requests[1]), requests[1].effort.as_deref()), (vec![], None), "the first answer after the call is asked for as usual");
    assert_eq!(checks(&requests[2]), [requests[2].messages.len() - 1], "told at the end");
    assert_eq!(requests[2].effort.as_deref(), Some("none"));
    assert_eq!(requests[1].system, requests[2].system, "so a local model does not read everything again");
    let empty = |m: &Message| matches!(m, Message::Assistant { text, tool_calls } if text.is_empty() && tool_calls.is_empty());
    assert!(!requests[2].messages.iter().any(empty), "llama.cpp would carry on with an empty answer at the end, and end it again");
    assert!(!turn.messages().iter().any(empty));
    assert!(!turn.messages().iter().any(|m| matches!(m, Message::User { text, .. } if text.contains("A check by Mobius"))), "the conversation does not keep it");
    assert_eq!(said(&mut turn), ["I echoed ping."]);

    // A turn that wrote its line beside its change is not asked again.
    let provider = ScriptedProvider::new(vec![calls("Echoing.", vec![call("c3", "demo.echo", json!({}))]), text("")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "echo", 3);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2);
}

#[test]
fn a_model_that_stopped_halfway_without_a_word_goes_on_when_asked_again() {
    let mut w = reading_world();
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.list");
    // It read, wrote "Let me look." and stopped: that is no answer. Asked again it does the rest, and says so.
    let provider = ScriptedProvider::new(vec![calls("Let me look.", vec![call("c1", "demo.list", json!({}))]), text(""), calls("", vec![call("c2", "demo.echo", json!({ "text": "x" }))]), text("Wrote the note.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Summarise it into a new note", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 4);
    assert_eq!(checks(&requests[2]), checks(&requests[3]), "what it was told stays where it was");
    assert_eq!(requests[3].effort.as_deref(), Some("none"));
    assert_eq!(said(&mut turn), ["Let me look.", "Wrote the note."]);
}

#[test]
fn a_model_that_says_nothing_twice_never_leaves_the_person_with_nothing() {
    let mut w = reading_world();
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.list");
    // Nothing was changed: the turn failed, and says why, so the question can be asked again.
    for first in [vec![], vec![calls("", vec![call("c1", "demo.list", json!({}))])]] {
        let asked = first.len() + 2;
        let provider = ScriptedProvider::new(first.into_iter().chain([text(""), text(" \n")]).collect());
        let (mut turn, step) = w.engine.start(&w.core, vec![], "How many?", 1);
        assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::Failed { message } if message.contains("without writing an answer")));
        assert_eq!(provider.requests().len(), asked, "asked once more only");
    }
    // Something was changed: that is not to be done twice, so the turn is over, with a line that says so.
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c2", "demo.echo", json!({}))]), text(""), text("")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "echo", 2);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 3);
    assert!(matches!(turn.messages().last(), Some(Message::Assistant { text, .. }) if text.contains("without writing an answer")));
    assert_eq!(said(&mut turn).len(), 1);
}

fn said(turn: &mut Turn) -> Vec<String> {
    turn.drain_events().into_iter().filter_map(|e| if let AgentEvent::Message { text } = e { Some(text).filter(|t| !t.trim().is_empty()) } else { None }).collect()
}

fn checks(request: &mobius_agent::provider::ChatRequest) -> Vec<usize> {
    request.messages.iter().enumerate().filter(|(_, m)| matches!(m, Message::User { text, .. } if text.contains("A check by Mobius"))).map(|(i, _)| i).collect()
}

#[test]
fn a_total_that_is_not_the_sum_of_its_list_is_sent_back_once() {
    let mut w = world(10);
    let asked = "How much do I still owe on my invoices?";
    let list = "- Birch: 385.50\n- City Power: 212.75";
    let provider = ScriptedProvider::new(vec![text(&format!("You owe 698.25 in total:\n{list}")), text(&format!("You owe 598.25 in total:\n{list}"))]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], asked, 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 2);
    let at = checks(&requests[1])[0];
    assert!(matches!(&requests[1].messages[at], Message::User { text, .. } if text.contains("come to 598.25, but you said 698.25")));

    let provider = ScriptedProvider::new(vec![text(&format!("You owe 598.25 in total:\n{list}"))]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], asked, 2);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 1, "a right one is left alone");

    // A call written into the answer ran nothing.
    let provider = ScriptedProvider::new(vec![text("In total: [sum](demo-echo(text=\"x\"))"), text("598.25 in total.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], asked, 3);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    let at = checks(&requests[1])[0];
    assert!(matches!(&requests[1].messages[at], Message::User { text, .. } if text.contains("a call of demo-echo written in it")));
}

#[test]
fn a_done_after_a_step_that_may_not_have_worked_is_looked_at_once_before_the_turn_ends() {
    let mut w = world(10);
    for (name, capability, gives) in [
        ("computer.click", "computer.act", "Clicked button \"Save\" in excel. Nothing in the window changed within 0.7 seconds."),
        ("computer.read", "computer.read", "text \"Not saved\""),
        ("computer.keys", "computer.act", "Pressed ctrl+s in excel.\nNow shown: text \"Saved\""),
    ] {
        w.core.register_tool(ToolSpec::new(name, "", capability).unwrap(), Box::new(move |_| Ok(json!(gives)))).unwrap();
    }
    allow_always(&mut w, "computer.click");
    allow_always(&mut w, "computer.read");
    let click = || calls("", vec![call("c1", "computer.click", json!({ "app": "excel", "window": 1, "control": "Save" }))]);
    let provider = ScriptedProvider::new(vec![click(), text("Saved."), calls("", vec![call("c2", "computer.read", json!({}))]), calls("", vec![call("c3", "computer.keys", json!({}))]), text("It is saved now.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "save it", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 5);
    assert!(checks(&requests[1]).is_empty());
    let last = requests[2].messages.len() - 1;
    assert!(matches!(&requests[2].messages[last], Message::User { text, .. } if text.contains("you have not looked since")));
    assert_eq!(checks(&requests[4]), [last]);
    assert!(!turn.messages().iter().any(|m| matches!(m, Message::User { text, .. } if text.contains("A check by Mobius"))), "the conversation does not keep it");

    // Once a turn, and never when the program answered the step.
    let provider = ScriptedProvider::new(vec![click(), text("Saved."), text("Saved.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "save it", 2);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 3);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c4", "computer.keys", json!({}))]), text("Saved.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "save it", 3);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2);
}

#[test]
fn a_tool_that_needs_approval_parks_the_turn_and_resumes_when_approved() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({ "text": "hi" }))]), text("Done.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    assert_eq!(turn.parked_request(), Some(request_id));
    assert_eq!(w.core.pending().len(), 1);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "nothing ran before approval");
    assert!(turn.drain_events().contains(&AgentEvent::NeedsApproval { request_id, call_id: "c1".into(), tool: "demo.echo".into(), arguments: json!({ "text": "hi" }), once_only: false, origin: None, earlier: false, for_job: false, countdown_ms: None }));

    w.core.resolve(request_id, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, request_id, true);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    assert_eq!(turn.parked_request(), None);
    assert!(!tool_messages(&turn)[0].2);
}

#[test]
fn a_declined_tool_is_reported_to_the_model_and_never_runs() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({}))]), text("Understood, I will not.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    w.core.resolve(request_id, false, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, request_id, false);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
    let results = tool_messages(&turn);
    assert!(results[0].2 && results[0].1.contains("declined"), "{results:?}");
    assert!(w.core.pending().is_empty(), "declining must not loop back into asking again");
}

#[test]
fn every_call_in_one_reply_gets_exactly_one_result_in_order_even_across_a_pause() {
    let mut w = world(10);
    allow_always(&mut w, "demo.fail");
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("a", "demo.fail", json!({})), call("b", "demo.echo", json!({ "text": "second" })), call("c", "demo.fail", json!({}))]),
        text("ok"),
    ]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    assert_eq!(tool_messages(&turn).len(), 1, "the first call already finished");
    w.core.resolve(request_id, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, request_id, true);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let ids: Vec<String> = tool_messages(&turn).into_iter().map(|r| r.0).collect();
    assert_eq!(ids, ["a", "b", "c"]);
    assert_eq!(provider.requests().len(), 2, "the model is called again only after every call has a result");
}

#[test]
fn bad_tool_calls_become_errors_the_model_can_recover_from() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.fail");
    allow_always(&mut w, "demo.panic");
    let provider = ScriptedProvider::new(vec![
        calls("", vec![
            call("unknown", "no.such_tool", json!({})),
            call("notobject", "demo.echo", json!("a string, not an object")),
            call("fail", "demo.fail", json!({})),
            call("panic", "demo.panic", json!({})),
        ]),
        text("recovered"),
    ]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let results = tool_messages(&turn);
    assert_eq!(results.len(), 4);
    assert!(results.iter().all(|r| r.2), "all four are errors: {results:?}");
    assert!(results[0].1.contains("unknown tool"));
    assert!(results[1].1.contains("object"));
    assert!(results[2].1.contains("it broke"));
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

#[test]
fn a_standing_rule_against_a_tool_is_reported_not_retried() {
    let mut w = world(10);
    let first = match w.core.invoke(&agent(), "demo.echo", &json!({})).unwrap() { mobius_core::core::InvokeOutcome::NeedsApproval { request_id } => request_id, other => panic!("{other:?}") };
    w.core.resolve(first, false, Duration::Always).unwrap();
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let results = tool_messages(&turn);
    assert!(results[0].2 && results[0].1.contains("denied"), "{results:?}");
}

#[test]
fn a_huge_tool_result_is_cut_down_before_it_reaches_the_model() {
    let mut w = world(10);
    allow_always(&mut w, "demo.big");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.big", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    drive(&mut w, &mut turn, &provider, step);
    let content = &tool_messages(&turn)[0].1;
    let content = untrusted::unwrap(content).unwrap().1;
    assert!(content.len() < 40_000, "{}", content.len());
    assert!(content.ends_with("[truncated]"));
}

#[test]
fn a_model_that_never_stops_calling_tools_is_stopped() {
    let mut w = world(3);
    allow_always(&mut w, "demo.echo");
    let forever: Vec<_> = (0..10).map(|i| calls("", vec![call(&format!("c{i}"), "demo.echo", json!({ "n": i }))])).collect();
    let provider = ScriptedProvider::new(forever);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    match drive(&mut w, &mut turn, &provider, step) {
        Step::Failed { message } => assert!(message.contains("too many steps"), "{message}"),
        other => panic!("{other:?}"),
    }
    assert!(turn.is_finished());
    assert_eq!(provider.requests().len(), 4, "three steps, then one last ask to answer with what it found");
}

#[test]
fn a_model_going_in_circles_is_asked_to_say_so_and_then_stopped() {
    let mut w = world(500);
    allow_always(&mut w, "demo.echo");
    // The same call giving the same result, again and again.
    let same: Vec<_> = (0..10).map(|i| calls("", vec![call(&format!("c{i}"), "demo.echo", json!({}))])).collect();
    let provider = ScriptedProvider::new(same);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    match drive(&mut w, &mut turn, &provider, step) {
        Step::Failed { message } => assert!(message.contains("repeating"), "{message}"),
        other => panic!("{other:?}"),
    }
    assert_eq!(provider.requests().len(), 4, "three times, then one ask to say what keeps going wrong");
    assert!(provider.requests().last().unwrap().system.contains("going in circles"));
    // What it did stays in the conversation, with why it stopped, so the next message goes on from there.
    assert!(turn.kept());
    assert_eq!(tool_messages(&turn).len(), 4);
    assert!(matches!(turn.messages().last(), Some(Message::Assistant { text, .. }) if text.contains("repeating")));
    // Ten rounds in a row of nothing but failures, each a little different.
    allow_always(&mut w, "demo.fail");
    let failing: Vec<_> = (0..20).map(|i| calls("", vec![call(&format!("f{i}"), "demo.fail", json!({ "try": i }))])).collect();
    let provider = ScriptedProvider::new(failing);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 2);
    assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::Failed { .. }));
    assert_eq!(provider.requests().len(), 11);
}

#[test]
fn at_the_step_limit_the_model_answers_with_what_it_found() {
    let mut w = world(2);
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({}))]), calls("", vec![call("c2", "demo.echo", json!({}))]), text("Found two things; one is left. Say carry on.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let last = provider.requests().last().unwrap().system.clone();
    assert!(last.contains("used all its steps"), "{last}");
    assert!(turn.drain_events().iter().any(|e| matches!(e, AgentEvent::Message { text } if text.contains("carry on"))));
}

#[test]
fn a_slow_or_dropped_answer_is_asked_again_once() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({}))]), Err(ProviderError::Network("Claude Code did not answer in time".into())), text("done")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done, "what the turn found is not lost");
    assert_eq!(tool_messages(&turn).len(), 1, "the tool ran once");
    // Only once a turn: a second failure ends it.
    let provider = ScriptedProvider::new(vec![Err(ProviderError::Http { status: 529, message: "overloaded".into() }), Err(ProviderError::Network("again".into()))]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 2);
    assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::Failed { .. }));
    assert_eq!(provider.requests().len(), 2);
}

#[test]
fn a_provider_error_fails_the_turn_with_a_readable_message() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![Err(ProviderError::Http { status: 401, message: "bad key".into() })]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    match drive(&mut w, &mut turn, &provider, step) {
        Step::Failed { message } => assert!(message.contains("401")),
        other => panic!("{other:?}"),
    }
    assert!(turn.drain_events().iter().any(|e| matches!(e, AgentEvent::Failed { .. })));
}

#[test]
fn cancelling_a_parked_turn_withdraws_its_question_and_closes_every_open_call() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("a", "demo.echo", json!({})), call("b", "demo.echo", json!({}))]), text("never used")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    w.engine.cancel(&mut turn, &mut w.core);
    assert!(turn.is_finished());
    assert!(w.core.pending().is_empty(), "the question went away with the turn");
    let results = tool_messages(&turn);
    assert_eq!(results.iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["a", "b"], "the conversation stays valid for the next turn");
    assert!(turn.drain_events().contains(&AgentEvent::Cancelled));
    // A late model result or a late answer is ignored.
    assert_eq!(w.engine.on_model(&mut turn, &mut w.core, text("late")), Step::Done);
    assert_eq!(w.engine.on_approval(&mut turn, &mut w.core, request_id, true), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

#[test]
fn an_answer_to_some_other_question_does_not_disturb_a_parked_turn() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("a", "demo.echo", json!({}))])]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    assert_eq!(w.engine.on_approval(&mut turn, &mut w.core, request_id + 100, true), Step::AwaitApproval { request_id });
    assert_eq!(turn.parked_request(), Some(request_id));
}

fn expect_run(step: Step) -> (String, String, Value) {
    match step {
        Step::RunTool { call_id, name, arguments } => (call_id, name, arguments),
        other => panic!("expected a tool for the application to run, got {other:?}"),
    }
}

#[test]
fn a_tool_run_by_the_application_is_handed_out_and_its_result_continues_the_turn() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({ "n": 1 }))]), text("All done.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let step = drive(&mut w, &mut turn, &provider, step);
    assert_eq!(expect_run(step), ("r1".to_owned(), "demo.remote".to_owned(), json!({ "n": 1 })));
    assert!(tool_messages(&turn).is_empty(), "nothing is reported until the application answers");
    assert_eq!(turn.dispatched_call().map(|c| c.id.as_str()), Some("r1"));

    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("{\"title\":\"Home\"}".to_owned()));
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(tool_messages(&turn), [("r1".to_owned(), untrusted::wrap("demo.remote", &json!({}), "{\"title\":\"Home\"}"), false)]);
    assert_eq!(turn.dispatched_call(), None);
    assert!(turn.drain_events().contains(&AgentEvent::ToolResult { call_id: "r1".into(), name: "demo.remote".into(), is_error: false }));
    let kinds: Vec<String> = w.core.events(0, 100).unwrap().into_iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"tool.completed".to_owned()));
}

#[test]
fn an_application_tool_that_failed_is_an_error_the_model_can_see() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), text("Sorry.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let step = drive(&mut w, &mut turn, &provider, step);
    expect_run(step);
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Err("the page did not load".to_owned()));
    drive(&mut w, &mut turn, &provider, step);
    assert_eq!(untrusted::unwrap(&tool_messages(&turn)[0].1).unwrap().1, "the page did not load");
    assert!(tool_messages(&turn)[0].2);
    let kinds: Vec<String> = w.core.events(0, 100).unwrap().into_iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"tool.failed".to_owned()));
}

#[test]
fn calls_after_an_application_tool_wait_their_turn_and_keep_their_order() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("a", "demo.echo", json!({ "text": "first" })), call("b", "demo.remote", json!({})), call("c", "demo.echo", json!({ "text": "third" }))]),
        text("ok"),
    ]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let step = drive(&mut w, &mut turn, &provider, step);
    assert_eq!(expect_run(step).0, "b");
    assert_eq!(w.runs.load(Ordering::SeqCst), 1, "only the first echo has run");
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "b", Ok("remote".to_owned()));
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(tool_messages(&turn).iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["a", "b", "c"]);
    assert_eq!(w.runs.load(Ordering::SeqCst), 2);
}

#[test]
fn an_application_tool_asks_first_and_runs_only_after_approval() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let request_id = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    assert_eq!(turn.dispatched_call(), None, "nothing is handed out while a person is deciding");
    w.core.resolve(request_id, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, request_id, true);
    assert_eq!(expect_run(step).0, "r1");
}

#[test]
fn an_answer_for_a_call_that_is_not_running_is_ignored() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    expect_run(drive(&mut w, &mut turn, &provider, step));
    assert_eq!(w.engine.on_tool_result(&mut turn, &mut w.core, "someone-else", Ok("x".to_owned())), Step::Idle);
    assert!(tool_messages(&turn).is_empty());
    assert_eq!(turn.dispatched_call().map(|c| c.id.as_str()), Some("r1"), "still waiting for the right answer");
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("y".to_owned()));
    drive(&mut w, &mut turn, &provider, step);
    assert_eq!(w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("again".to_owned())), Step::Done, "a second answer changes nothing");
    assert_eq!(tool_messages(&turn).len(), 1);
}

#[test]
fn cancelling_while_the_application_is_working_closes_the_call_and_ignores_its_late_answer() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({})), call("e1", "demo.echo", json!({}))])]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    expect_run(drive(&mut w, &mut turn, &provider, step));
    w.engine.cancel(&mut turn, &mut w.core);
    assert!(turn.is_finished());
    assert_eq!(tool_messages(&turn).iter().map(|r| (r.0.as_str(), r.2)).collect::<Vec<_>>(), [("r1", true), ("e1", true)], "every call has a result, so the conversation stays valid");
    assert_eq!(w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("late".to_owned())), Step::Done);
    assert_eq!(tool_messages(&turn).len(), 2);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

#[test]
fn a_huge_answer_from_the_application_is_cut_down() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    expect_run(drive(&mut w, &mut turn, &provider, step));
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("x".repeat(200_000)));
    drive(&mut w, &mut turn, &provider, step);
    let content = &tool_messages(&turn)[0].1;
    let content = untrusted::unwrap(content).unwrap().1;
    assert!(content.len() < 40_000 && content.ends_with("[truncated]"));
}

#[test]
fn pictures_a_tool_gives_back_go_to_the_model_as_pictures_after_the_results_not_as_text() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let picture = "data:image/png;base64,iVBORw0KGgo=";
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), calls("", vec![call("r2", "demo.remote", json!({}))]), calls("", vec![call("r3", "demo.remote", json!({}))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    expect_run(drive(&mut w, &mut turn, &provider, step));
    let result = json!({ "text": "Notepad window 7", "pictures": [picture, "not a picture"] }).to_string();
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok(result));
    expect_run(drive(&mut w, &mut turn, &provider, step));
    // The result is the words alone; the picture follows the results, marked as data from the tool.
    assert_eq!(tool_messages(&turn)[0].1, untrusted::wrap("demo.remote", &json!({}), "Notepad window 7"));
    let second = &provider.requests()[1];
    let Some(Message::User { text, images, .. }) = second.messages.last() else { panic!("pictures after the results") };
    assert_eq!(images, &vec![picture.to_owned()]);
    assert!(untrusted::unwrap(text).is_some_and(|(source, _)| source == "demo.remote"));
    assert!(matches!(second.messages[second.messages.len() - 2], Message::Tool { .. }));
    // Two more pictures: only the newest two are sent; none are kept in the conversation itself.
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r2", Ok(json!({ "text": "two", "pictures": [picture] }).to_string()));
    expect_run(drive(&mut w, &mut turn, &provider, step));
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r3", Ok(json!({ "text": "three", "pictures": [picture] }).to_string()));
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let last = provider.requests().last().cloned().unwrap();
    let sent: usize = last.messages.iter().map(|m| if let Message::User { images, .. } = m { images.len() } else { 0 }).sum();
    assert_eq!(sent, 2);
    assert!(turn.messages().iter().all(|m| !matches!(m, Message::User { images, .. } if !images.is_empty())));
    assert_eq!(tool_messages(&turn).len(), 3);
}

#[test]
fn a_model_that_cannot_see_goes_on_with_words_when_a_tool_gives_a_picture() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let picture = "data:image/png;base64,iVBORw0KGgo=";
    let refused = || Err(ProviderError::Http { status: 500, message: "image input is not supported - hint: if this is unexpected, you may need to provide the mmproj".into() });
    let provider = ScriptedProvider::new(vec![calls("", vec![call("r1", "demo.remote", json!({}))]), refused(), calls("", vec![call("r2", "demo.remote", json!({}))]), text("The chart is made.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "chart the sales", 1);
    expect_run(drive(&mut w, &mut turn, &provider, step));
    let gave = json!({ "text": "a chart", "pictures": [picture] }).to_string();
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok(gave.clone()));
    expect_run(drive(&mut w, &mut turn, &provider, step));
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r2", Ok(gave));
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 4, "asked again once, and the next picture is not tried");
    for (i, sent) in [(1, 1), (2, 0), (3, 0)] {
        assert_eq!(requests[i].messages.iter().map(|m| if let Message::User { images, .. } = m { images.len() } else { 0 }).sum::<usize>(), sent, "request {i}");
    }
    assert!(matches!(requests[2].messages.last(), Some(Message::User { text, .. }) if text.contains("you can't see pictures")));
    // A server that refuses even the words ends the turn, as any other error does.
    let provider = ScriptedProvider::new(vec![refused(), refused(), refused()]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "hello", 2);
    assert_ne!(drive(&mut w, &mut turn, &provider, step), Step::Done);
}

#[test]
fn looking_again_at_something_that_changed_is_not_going_in_circles_but_the_same_picture_is() {
    // A game looked at after each move: the same call and the same words, but a new picture each time.
    let mut w = world(50);
    allow_always(&mut w, "demo.remote");
    let mut script: Vec<_> = (0..5).map(|i| calls("", vec![call(&format!("l{i}"), "demo.remote", json!({}))])).collect();
    script.push(text("done"));
    let provider = ScriptedProvider::new(script);
    let (mut turn, mut step) = w.engine.start(&w.core, vec![], "play", 1);
    for i in 0..5 {
        expect_run(drive(&mut w, &mut turn, &provider, step));
        let picture = format!("data:image/png;base64,iVBORw0KGgo{i}");
        step = w.engine.on_tool_result(&mut turn, &mut w.core, &format!("l{i}"), Ok(json!({ "text": "Game window", "pictures": [picture] }).to_string()));
    }
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert!(!provider.requests().last().unwrap().system.contains("going in circles"));
    // The same picture again and again is.
    let mut script: Vec<_> = (0..5).map(|i| calls("", vec![call(&format!("s{i}"), "demo.remote", json!({}))])).collect();
    script.push(text("stuck"));
    let provider = ScriptedProvider::new(script);
    let (mut turn, mut step) = w.engine.start(&w.core, vec![], "play", 2);
    for i in 0..3 {
        expect_run(drive(&mut w, &mut turn, &provider, step));
        step = w.engine.on_tool_result(&mut turn, &mut w.core, &format!("s{i}"), Ok(json!({ "text": "Game window", "pictures": ["data:image/png;base64,iVBORw0KGgo="] }).to_string()));
    }
    let _ = drive(&mut w, &mut turn, &provider, step);
    assert!(provider.requests().last().unwrap().system.contains("going in circles"));
}

// ---- the plan and questions for the person --------------------------------------------------------------------

#[test]
fn the_model_can_keep_a_plan_without_asking_permission_and_the_person_sees_it() {
    let mut w = world(10);
    w.core.set_approval_mode(ApprovalMode::Manual).unwrap();
    let items = json!([{ "text": "Read the notes", "status": "done" }, { "text": "Write the summary", "status": "in_progress" }, { "text": "Check it", "status": "pending" }]);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("t1", "todo.write", json!({ "items": items }))]), text("Working on it.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "summarise my notes", 1);
    // The plan tool is offered to the model alongside the core's tools.
    let Step::CallModel(request) = &step else { panic!("{step:?}") };
    assert!(request.tools.iter().any(|t| t.name == "todo.write") && request.tools.iter().any(|t| t.name == "ask.person"));
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let events = turn.drain_events();
    assert!(events.contains(&AgentEvent::Todo { items: vec![
        mobius_agent::engine::TodoItem { text: "Read the notes".into(), status: "done".into() },
        mobius_agent::engine::TodoItem { text: "Write the summary".into(), status: "in_progress".into() },
        mobius_agent::engine::TodoItem { text: "Check it".into(), status: "pending".into() },
    ] }), "{events:?}");
    assert!(!events.iter().any(|e| matches!(e, AgentEvent::NeedsApproval { .. })), "keeping a plan needs no permission");
    let (_, content, is_error) = tool_messages(&turn)[0].clone();
    assert!(!is_error && content.contains("1 of 3 done"), "{content}");
}

#[test]
fn a_plan_only_turn_offers_only_the_plan_and_questions_and_runs_nothing_else() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let items = json!([{ "text": "Read the notes", "status": "pending" }, { "text": "Write the summary in Notes", "status": "pending" }]);
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("e1", "demo.echo", json!({ "text": "sneaky" })), call("t1", "todo.write", json!({ "items": items }))]),
        text("Here is the plan. Nothing happens until you start it."),
    ]);
    let setup = TurnSetup { plan_only: true, ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "summarise my notes", 1, setup);
    let Step::CallModel(request) = &step else { panic!("{step:?}") };
    let names: Vec<&str> = request.tools.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names, vec!["todo.write", "ask.person"]);
    assert!(request.system.starts_with("You are a test.") && request.system.contains("before you do anything"), "{}", request.system);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "a tool the model was not offered still does not run");
    let results = tool_messages(&turn);
    assert!(results[0].2 && results[0].1.contains("only plans"), "{results:?}");
    assert!(turn.drain_events().iter().any(|e| matches!(e, AgentEvent::Todo { items } if items.len() == 2)));
    // The next turn is the usual one again.
    let (_t, usual) = w.engine.start(&w.core, vec![], "start", 2);
    let Step::CallModel(r) = &usual else { panic!("{usual:?}") };
    assert!(r.tools.iter().any(|t| t.name == "demo.echo") && r.system == with_rule("You are a test."));
}

#[test]
fn ask_mode_offers_only_reading_and_refuses_the_rest() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("e1", "demo.echo", json!({ "text": "sneaky" }))]), text("Here is the answer.")]);
    let setup = TurnSetup { read_only: true, ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "what is in my notes?", 1, setup);
    let Step::CallModel(request) = &step else { panic!("{step:?}") };
    assert!(!request.tools.iter().any(|t| t.name == "demo.echo"), "a tool that changes things is not offered");
    assert!(request.system.contains("Ask mode"), "{}", request.system);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "a tool the model was not offered still does not run");
    let results = tool_messages(&turn);
    assert!(results[0].2 && results[0].1.contains("Ask mode"), "{results:?}");
}

#[test]
fn reading_capabilities_are_the_ones_ask_mode_allows() {
    for c in ["files.read", "files.list", "web.search", "clock.now", "code.output", "mail.read"] {
        assert!(mobius_agent::engine::is_reading(c), "{c}");
    }
    for c in ["files.write", "mail.draft", "mail.send", "process.exec", "browser.navigate", "demo.echo"] {
        assert!(!mobius_agent::engine::is_reading(c), "{c}");
    }
}

#[test]
fn a_bad_plan_is_an_error_for_the_model_not_the_person() {
    let mut w = world(10);
    for bad in [json!({}), json!({ "items": "x" }), json!({ "items": [{ "text": "", "status": "done" }] }), json!({ "items": [{ "text": "a", "status": "maybe" }] }), json!({ "items": (0..60).map(|i| json!({ "text": i.to_string(), "status": "pending" })).collect::<Vec<_>>() })] {
        let provider = ScriptedProvider::new(vec![calls("", vec![call("t1", "todo.write", bad.clone())]), text("ok")]);
        let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
        assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
        assert!(tool_messages(&turn)[0].2, "{bad} must be refused");
        assert!(!turn.drain_events().iter().any(|e| matches!(e, AgentEvent::Todo { .. })));
    }
}

#[test]
fn the_model_can_ask_the_person_and_the_turn_waits_for_the_answer() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("q1", "ask.person", json!({ "question": "Which file?", "choices": ["notes.md", "todo.md"] })), call("e1", "demo.echo", json!({ "text": "after" }))]),
        text("Thanks."),
    ]);
    allow_always(&mut w, "demo.echo");
    let (mut turn, step) = w.engine.start(&w.core, vec![], "tidy a file", 1);
    let step = drive(&mut w, &mut turn, &provider, step);
    assert_eq!(step, Step::AwaitAnswer { call_id: "q1".into() });
    assert_eq!(turn.asking().map(|c| c.id.as_str()), Some("q1"));
    let events = turn.drain_events();
    assert!(events.contains(&AgentEvent::Question { call_id: "q1".into(), question: "Which file?".into(), choices: vec!["notes.md".into(), "todo.md".into()] }), "{events:?}");
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "the next call waits for the answer");
    // An answer to some other question changes nothing.
    assert_eq!(w.engine.on_answer(&mut turn, &mut w.core, "nope", "x"), Step::AwaitAnswer { call_id: "q1".into() });
    let step = w.engine.on_answer(&mut turn, &mut w.core, "q1", "todo.md");
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    let results = tool_messages(&turn);
    assert_eq!(results[0], ("q1".into(), "The person answered: todo.md".into(), false));
}

#[test]
fn stopping_while_a_question_is_open_closes_it() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("q1", "ask.person", json!({ "question": "Sure?" }))])]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::AwaitAnswer { call_id: "q1".into() });
    w.engine.cancel(&mut turn, &mut w.core);
    assert!(turn.asking().is_none() && turn.is_finished());
    assert_eq!(tool_messages(&turn), vec![("q1".into(), "cancelled".into(), true)]);
    let bad = ScriptedProvider::new(vec![calls("", vec![call("q2", "ask.person", json!({ "question": "" }))]), text("ok")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 2);
    assert_eq!(drive(&mut w, &mut turn, &bad, step), Step::Done, "a question with no words is refused, not shown");
}

fn with_rule(system: &str) -> String {
    format!("{system}\n\n{}", untrusted::ENVELOPE_RULE)
}

fn tool_events(turn: &mut Turn) -> Vec<String> {
    turn.drain_events()
        .into_iter()
        .filter_map(|e| match e {
            AgentEvent::ToolCall { call_id, .. } => Some(format!("call {call_id}")),
            AgentEvent::ToolResult { call_id, .. } => Some(format!("result {call_id}")),
            _ => None,
        })
        .collect()
}

#[test]
fn calls_run_while_the_model_is_still_writing_and_are_not_run_again_when_its_answer_is_in() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.remote");
    let (c1, r1, c2) = (call("c1", "demo.echo", json!({ "text": "a" })), call("r1", "demo.remote", json!({ "n": 1 })), call("c2", "demo.echo", json!({ "text": "b" })));
    let provider = ScriptedProvider::new(vec![calls("On it.", vec![c1.clone(), r1.clone(), c2.clone()]), text("Done.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    assert!(matches!(step, Step::CallModel(_)));

    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, c1), Step::Idle);
    assert_eq!(w.runs.load(Ordering::SeqCst), 1, "the first call ran as soon as it was written");
    assert_eq!(tool_events(&mut turn), ["call c1", "result c1"], "and the window saw it straight away");
    assert_eq!(expect_run(w.engine.on_early_call(&mut turn, &mut w.core, r1)).0, "r1");
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, c2), Step::Idle, "the next waits for the one the application is running");
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    assert_eq!(w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("ok".to_owned())), Step::Idle);
    assert_eq!(w.runs.load(Ordering::SeqCst), 2, "then it runs, in the order written");
    assert_eq!(tool_events(&mut turn), ["call r1", "result r1", "call c2", "result c2"]);

    let next = w.engine.on_model(&mut turn, &mut w.core, provider.complete(&request_of(&step), &mut |_| true));
    assert_eq!(w.runs.load(Ordering::SeqCst), 2, "nothing runs twice");
    assert_eq!(tool_events(&mut turn), Vec::<String>::new(), "nor is announced twice");
    let ids: Vec<String> = tool_messages(&turn).into_iter().map(|t| t.0).collect();
    assert_eq!(ids, ["c1", "r1", "c2"], "every call has its one result, in order, after the answer that made them");
    assert!(matches!(&turn.messages()[turn.messages().len() - 4], Message::Assistant { tool_calls, .. } if tool_calls.len() == 3));
    assert_eq!(drive(&mut w, &mut turn, &provider, next), Step::Done);
}

fn request_of(step: &Step) -> ChatRequest {
    match step {
        Step::CallModel(r) => r.clone(),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_call_that_would_ask_stops_early_running_and_everything_after_it_waits_for_the_answer() {
    let mut w = world(10);
    allow_always(&mut w, "demo.remote");
    let (c1, r1) = (call("c1", "demo.echo", json!({ "text": "a" })), call("r1", "demo.remote", json!({})));
    let (mut turn, _) = w.engine.start(&w.core, vec![], "go", 1);
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, c1.clone()), Step::Idle);
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, r1.clone()), Step::Idle, "allowed, but after one that asks: it keeps its place");
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
    assert!(w.core.pending().is_empty(), "nobody is asked while the model is still writing");
    let step = w.engine.on_model(&mut turn, &mut w.core, calls("", vec![c1, r1]));
    assert!(matches!(step, Step::AwaitApproval { .. }), "{step:?}");
    assert_eq!(tool_events(&mut turn), ["call c1"]);
}

#[test]
fn an_answer_that_arrives_while_a_call_is_still_running_waits_for_it() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.remote");
    let (r1, c1) = (call("r1", "demo.remote", json!({})), call("c1", "demo.echo", json!({ "text": "a" })));
    let (mut turn, _) = w.engine.start(&w.core, vec![], "go", 1);
    expect_run(w.engine.on_early_call(&mut turn, &mut w.core, r1.clone()));
    assert_eq!(w.engine.on_model(&mut turn, &mut w.core, calls("", vec![r1, c1])), Step::Idle);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "the later call keeps its place behind the running one");
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("ok".to_owned()));
    assert!(matches!(step, Step::CallModel(_)), "{step:?}");
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    let ids: Vec<String> = tool_messages(&turn).into_iter().map(|t| t.0).collect();
    assert_eq!(ids, ["r1", "c1"]);
}

#[test]
fn a_failed_answer_keeps_the_calls_that_already_ran_and_asks_the_model_again() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let (mut turn, _) = w.engine.start(&w.core, vec![], "go", 1);
    w.engine.on_early_call(&mut turn, &mut w.core, call("c1", "demo.echo", json!({ "text": "a" })));
    let step = w.engine.on_model(&mut turn, &mut w.core, Err(ProviderError::Network("cut short".into())));
    let request = request_of(&step);
    assert!(matches!(&request.messages[request.messages.len() - 2], Message::Assistant { tool_calls, .. } if tool_calls[0].id == "c1"));
    assert!(matches!(request.messages.last(), Some(Message::Tool { call_id, is_error: false, .. }) if call_id == "c1"));
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
}

#[test]
fn stopping_while_the_model_writes_keeps_what_ran_and_closes_what_is_running() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.remote");
    let (mut turn, _) = w.engine.start(&w.core, vec![], "go", 1);
    w.engine.on_early_call(&mut turn, &mut w.core, call("c1", "demo.echo", json!({ "text": "a" })));
    expect_run(w.engine.on_early_call(&mut turn, &mut w.core, call("r1", "demo.remote", json!({}))));
    w.engine.cancel(&mut turn, &mut w.core);
    let results = tool_messages(&turn);
    assert_eq!(results.len(), 2);
    assert!(!results[0].2 && results[1].2 && results[1].1 == "cancelled", "{results:?}");
    assert!(matches!(&turn.messages()[1], Message::Assistant { tool_calls, .. } if tool_calls.len() == 2));
}

#[test]
fn nothing_runs_early_in_ask_mode_unless_it_only_reads() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let (mut turn, _) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { read_only: true, ..TurnSetup::default() });
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, call("c1", "demo.echo", json!({}))), Step::Idle);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

fn reading_world() -> World {
    let mut w = world(10);
    w.core.register_tool(ToolSpec::new("demo.list", "Lists things.", "demo.read").unwrap(), Box::new(|args| Ok(json!({ "items": ["a", "b"], "asked": args.clone() })))).unwrap();
    w.core.register_external_tool(ToolSpec::new("demo.search", "Searches, in the application.", "demo.search").unwrap()).unwrap();
    w
}

#[test]
fn a_turns_first_reads_are_done_before_the_model_is_asked_and_go_with_the_message() {
    let mut w = reading_world();
    allow_always(&mut w, "demo.list");
    allow_always(&mut w, "demo.search");
    let setup = TurnSetup { reads: vec![("demo.list".into(), json!({ "list": "Work" })), ("demo.search".into(), json!({ "unread": true }))], ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "plan my day", 1, setup);
    assert_eq!(step, Step::Idle, "nothing is asked of the model yet");
    assert!(turn.has_reads());
    let (call_id, name, _) = expect_run(w.engine.read_first(&mut turn, &mut w.core));
    assert_eq!(name, "demo.search", "the core's own read ran at once; the application's is handed out");
    let step = w.engine.on_tool_result(&mut turn, &mut w.core, &call_id, Ok("{\"messages\":[]}".to_owned()));
    let request = request_of(&step);
    assert_eq!(request.messages.len(), 1, "no call or result of their own: the model starts from the message");
    let Message::User { text, .. } = &request.messages[0] else { panic!() };
    assert!(text.starts_with("plan my day\n\n<reads>\n"), "{text}");
    assert!(text.contains("demo.list {\"list\":\"Work\"}") && text.contains("\"items\"") && text.contains("{\"messages\":[]}"), "{text}");
    assert!(text.contains(&untrusted::wrap("demo.search", &json!({ "unread": true }), "{\"messages\":[]}")), "each result is in the envelope that says it is data");
    assert!(text.ends_with("\n</reads>"));
    assert_eq!(tool_events(&mut turn), ["call read-1-0", "result read-1-0", "call read-1-1", "result read-1-1"], "the person sees what was read");
}

#[test]
fn a_guide_handed_over_once_is_not_handed_over_again_while_the_model_still_has_it() {
    let mut w = world(10);
    w.core.register_tool(ToolSpec::new("skills.read", "Reads a guide.", "demo.read").unwrap(), Box::new(|_| Ok(json!("how a form is written")))).unwrap();
    allow_always(&mut w, "skills.read");
    let guide = json!({ "name": "app:forms", "handed": true });
    let setup = || TurnSetup { reads: vec![("skills.read".into(), guide.clone())], ..TurnSetup::default() };
    let provider = ScriptedProvider::new(vec![text("Made."), text("Changed.")]);
    let (mut turn, _) = w.engine.start_with(&w.core, vec![], "make a form", 1, setup());
    let step = w.engine.read_first(&mut turn, &mut w.core);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let (turn, step) = w.engine.start_with(&w.core, turn.messages().to_vec(), "add a question to the form", 2, setup());
    assert!(!turn.has_reads() && matches!(step, Step::CallModel(_)), "the first message still holds it");
}

#[test]
fn a_first_read_that_would_ask_or_does_not_only_read_is_left_for_the_model() {
    let mut w = reading_world();
    allow_always(&mut w, "demo.echo");
    let setup = TurnSetup { reads: vec![("demo.list".into(), json!({})), ("demo.echo".into(), json!({ "text": "x" }))], ..TurnSetup::default() };
    let (mut turn, _) = w.engine.start_with(&w.core, vec![], "go", 1, setup);
    let step = w.engine.read_first(&mut turn, &mut w.core);
    let request = request_of(&step);
    assert!(matches!(&request.messages[0], Message::User { text, .. } if text == "go"), "nothing was read: one needed asking, the other changes things");
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
    assert!(w.core.pending().is_empty(), "and nobody was asked");
}

#[test]
fn a_turn_that_ends_in_changes_is_done_once_they_are_all_made_with_no_closing_round() {
    let mut w = reading_world();
    allow_always(&mut w, "demo.echo");
    allow_always(&mut w, "demo.remote");
    let provider = ScriptedProvider::new(vec![calls("Your day:", vec![call("c1", "demo.echo", json!({ "text": "a" })), call("r1", "demo.remote", json!({}))]), text("never asked")]);
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "plan my day", 1, TurnSetup { finish_on_changes: true, ..TurnSetup::default() });
    let step = drive(&mut w, &mut turn, &provider, step);
    expect_run(step);
    assert_eq!(w.engine.on_tool_result(&mut turn, &mut w.core, "r1", Ok("ok".to_owned())), Step::Done);
    assert_eq!(provider.requests().len(), 1, "the model is not asked again just to sum up");
    assert!(turn.is_finished());
}

#[test]
fn a_turn_that_ends_in_changes_asks_for_a_reply_when_the_changes_came_with_nothing_written() {
    // Triage on round 14: five changes, no words, and the turn ended with no message at all.
    let mut w = reading_world();
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({ "text": "a" }))]), text("Reply to two, archive the rest.")]);
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "triage", 1, TurnSetup { finish_on_changes: true, ..TurnSetup::default() });
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2, "the model is asked once more, for the words");
    assert!(turn.is_finished());
}

#[test]
fn a_turn_that_ends_in_changes_needs_no_closing_round_when_an_earlier_round_wrote_its_lines() {
    // Triage on round 17: lines and changes over two rounds, then a third round of changes with no words, and a fourth
    // round (14.7 s) only to sum up what the change bar already lists.
    let mut w = reading_world();
    for t in ["demo.echo", "demo.list"] {
        allow_always(&mut w, t);
    }
    let provider = ScriptedProvider::new(vec![
        calls("Reply: Priya, about the build dates.", vec![call("l1", "demo.list", json!({})), call("c1", "demo.echo", json!({ "text": "draft" }))]),
        calls("", vec![call("c2", "demo.echo", json!({ "text": "task" }))]),
        text("never asked"),
    ]);
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "triage", 1, TurnSetup { finish_on_changes: true, ..TurnSetup::default() });
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2, "the turn already wrote to the person, so no round only to sum up");
}

#[test]
fn a_turn_that_ends_in_changes_still_asks_again_after_a_failure_a_read_or_a_plan() {
    for (round, why) in [
        (vec![call("c1", "demo.echo", json!({})), call("f1", "demo.fail", json!({}))], "a call failed"),
        (vec![call("l1", "demo.list", json!({}))], "it only read, so there is more to do"),
        (vec![call("t1", "todo.write", json!({ "items": [{ "text": "a", "status": "pending" }] }))], "a plan is not a change"),
    ] {
        let mut w = reading_world();
        for t in ["demo.echo", "demo.fail", "demo.list"] {
            allow_always(&mut w, t);
        }
        let provider = ScriptedProvider::new(vec![calls("", round), text("Done.")]);
        let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { finish_on_changes: true, ..TurnSetup::default() });
        assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
        assert_eq!(provider.requests().len(), 2, "{why}");
    }
}

#[test]
fn a_turn_that_ends_in_changes_tells_the_model_to_say_its_piece_before_the_calls() {
    let w = world(10);
    let (_, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { finish_on_changes: true, ..TurnSetup::default() });
    assert!(request_of(&step).system.contains(mobius_agent::engine::FINISH_ON_CHANGES));
    let (_, plain) = w.engine.start(&w.core, vec![], "go", 2);
    assert!(!request_of(&plain).system.contains(mobius_agent::engine::FINISH_ON_CHANGES));
}

#[test]
fn homes_tools_do_for_questions_in_the_everyday_apps_but_not_in_the_ones_with_tools_of_their_own() {
    let mut w = world(10);
    for app in ["mail", "calendar", "tasks", "sheets", "search", "notes", "docs", "slides"] {
        assert!(w.engine.home_covers(app), "{app}");
    }
    for app in ["studio", "cad", "photo", "code", "database", "browser"] {
        assert!(!w.engine.home_covers(app), "{app}");
    }
    w.engine.set_context_window(Some(8_192));
    assert!(!w.engine.home_covers("sheets"), "a small window leaves Sheets' tools out on Home");
}

#[test]
fn on_a_small_window_full_of_tools_a_turn_is_offered_its_apps_tools_and_the_everyday_ones() {
    let mut w = world(10);
    // Many tools with long descriptions, as the application has: together they fill much of a small window.
    let long = "Does a thing in the app, carefully. ".repeat(40);
    for name in ["mail.search", "mail.read", "calendar.list", "photos.edit", "files.read", "memory.remember", "db.query", "web.search"] {
        w.core.register_tool(ToolSpec::new(name, &long, &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    }
    let names = |step: &Step| -> Vec<String> { request_of(step).tools.iter().map(|t| t.name.clone()).collect() };
    let from = |app: &str| TurnSetup { app: Some(app.to_owned()), ..TurnSetup::default() };

    // A large window: every tool, wherever it was sent from.
    let (_, big) = w.engine.start_with(&w.core, vec![], "go", 1, from("photo"));
    assert!(names(&big).contains(&"mail.search".to_owned()) && names(&big).contains(&"demo.echo".to_owned()));

    // A model on this computer with an 8K window: Photo's turn gets Photo's tools, files and memory, and the engine's own.
    w.engine.set_context_window(Some(8_192));
    let (_, photo) = w.engine.start_with(&w.core, vec![], "go", 2, from("photo"));
    let got = names(&photo);
    for name in ["photos.edit", "files.read", "memory.remember", "todo.write", "ask.person"] {
        assert!(got.contains(&name.to_owned()), "{name} in {got:?}");
    }
    for name in ["mail.search", "db.query", "web.search", "demo.echo"] {
        assert!(!got.contains(&name.to_owned()), "{name} not in {got:?}");
    }
    // Mail's turn gets mail and calendar; one from Home gets what Home is asked for.
    let (_, mail) = w.engine.start_with(&w.core, vec![], "go", 3, from("mail"));
    assert!(names(&mail).contains(&"calendar.list".to_owned()) && !names(&mail).contains(&"photos.edit".to_owned()));
    let (_, home) = w.engine.start_with(&w.core, vec![], "go", 4, TurnSetup::default());
    assert!(names(&home).contains(&"web.search".to_owned()) && !names(&home).contains(&"db.query".to_owned()));
    // Kinds a suggestion names still win over the app.
    let (_, named) = w.engine.start_with(&w.core, vec![], "go", 5, TurnSetup { tools: vec!["db".to_owned()], ..from("photo") });
    assert_eq!(names(&named), ["db.query", "todo.write", "ask.person"]);
}

#[test]
fn on_a_small_window_the_tools_leave_the_conversation_room() {
    let mut w = world(10);
    // The application's kinds at about their real size: on 16,384 tokens, Home's with Sheets' were refused (0.1.55).
    for (name, chars) in [("calendar.list", 9_700), ("facts.calc", 1_900), ("files.read", 7_400), ("look.check", 1_900), ("mail.search", 2_800), ("memory.remember", 1_000), ("notes.search", 1_000), ("sheets.read", 9_600), ("show.card", 8_400), ("tasks.add", 6_000), ("web.search", 1_600)] {
        w.core.register_tool(ToolSpec::new(name, &"x".repeat(chars), &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    }
    let system = TurnSetup { system: Some("s".repeat(6_000)), ..TurnSetup::default() };
    let size = |r: &ChatRequest| (r.system.len() + r.tools.iter().map(|t| t.name.len() + t.description.len() + t.input_schema.to_string().len()).sum::<usize>()) / 4;
    let has = |r: &ChatRequest, name: &str| r.tools.iter().any(|t| t.name == name);

    w.engine.set_context_window(Some(16_384));
    let (_, step) = w.engine.start_with(&w.core, vec![], "In my Expenses sheet, April should be 1,695.", 1, system.clone());
    let r = request_of(&step);
    assert!(size(&r) < 16_384 * 7 / 10, "{}", size(&r));
    assert!(has(&r, "sheets.read") && has(&r, "files.read") && has(&r, "tasks.add") && !has(&r, "show.card"));
    let more = r.tools.iter().find(|t| t.name == "tools.add").unwrap();
    assert!(more.description.contains("show (card)"), "it can still be asked for: {}", more.description);
    // What the person names stays, whatever else has to go.
    let (_, step) = w.engine.start_with(&w.core, vec![], "Search the web and email me the answer", 2, system.clone());
    let r = request_of(&step);
    assert!(has(&r, "web.search") && has(&r, "mail.search"));
    // So do the app's own.
    let (_, step) = w.engine.start_with(&w.core, vec![], "go", 3, TurnSetup { app: Some("mail".to_owned()), ..system.clone() });
    assert!(has(&request_of(&step), "mail.search"));
    // With room for all of them, nothing goes.
    w.engine.set_context_window(Some(32_768));
    let (_, step) = w.engine.start_with(&w.core, vec![], "In my Expenses sheet, April should be 1,695.", 4, system);
    assert!(has(&request_of(&step), "show.card"));
}

#[test]
fn when_the_window_gets_tight_the_tools_nobody_needed_go_before_a_summary_is_written() {
    let mut w = world(10);
    for (name, chars) in [("calendar.list", 9_700), ("files.read", 7_400), ("look.check", 1_900), ("mail.search", 2_800), ("notes.search", 1_000), ("tasks.add", 6_000), ("web.search", 3_600)] {
        w.core.register_tool(ToolSpec::new(name, &"x".repeat(chars), &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!("word ".repeat(1_200))))).unwrap();
    }
    w.core.set_approval_mode(mobius_core::permissions::ApprovalMode::Off).unwrap();
    w.engine.set_context_window(Some(16_384));
    let has = |r: &ChatRequest, name: &str| r.tools.iter().any(|t| t.name == name);
    let setup = TurnSetup { system: Some("s".repeat(6_500)), ..TurnSetup::default() };
    let (mut turn, mut step) = w.engine.start_with(&w.core, vec![], "Draw the flat in my note, and put its jobs in my tasks", 1, setup);
    assert!(has(&request_of(&step), "calendar.list"));
    for i in 0..3 {
        step = w.engine.on_model(&mut turn, &mut w.core, calls("", vec![call(&format!("c{i}"), "files.read", json!({ "part": i }))]));
    }
    let r = request_of(&step);
    assert!(!has(&r, "calendar.list") && !has(&r, "web.search") && has(&r, "tasks.add") && has(&r, "files.read"));
    assert!(r.tools.iter().any(|t| t.name == "tools.add" && t.description.contains("calendar")), "they can still be asked for");
    assert!(turn.compaction().is_none(), "nothing of the work had to go");
}

#[test]
fn a_tight_window_puts_away_no_more_tools_than_it_takes() {
    let mut w = world(10);
    for (name, chars) in [("calendar.list", 9_700), ("files.read", 7_400), ("look.check", 1_900), ("mail.search", 2_800), ("notes.search", 1_000), ("show.card", 4_000), ("tasks.add", 6_000), ("web.search", 3_600)] {
        w.core.register_tool(ToolSpec::new(name, &"x".repeat(chars), &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!("word ".repeat(1_100))))).unwrap();
    }
    w.core.set_approval_mode(mobius_core::permissions::ApprovalMode::Off).unwrap();
    w.engine.set_context_window(Some(16_384));
    let has = |r: &ChatRequest, name: &str| r.tools.iter().any(|t| t.name == name);
    let setup = TurnSetup { system: Some("s".repeat(6_500)), ..TurnSetup::default() };
    // Nothing here names the tasks, and ticking the bill off takes them.
    let (mut turn, _) = w.engine.start_with(&w.core, vec![], "I paid the electricity bill, here is the letter", 1, setup);
    let mut step = Step::Done;
    for i in 0..2 {
        step = w.engine.on_model(&mut turn, &mut w.core, calls("", vec![call(&format!("c{i}"), "files.read", json!({ "part": i }))]));
    }
    let r = request_of(&step);
    assert!(!has(&r, "show.card") && !has(&r, "web.search"), "some had to go");
    assert!(has(&r, "tasks.add") && has(&r, "calendar.list"));
}

#[test]
fn a_window_half_full_of_instructions_still_holds_the_work_of_a_turn() {
    let mut w = world(10);
    w.engine.set_context_window(Some(32_768));
    let setup = TurnSetup { system: Some("s".repeat(64_000)), ..TurnSetup::default() };
    let asked_for_a_summary = |tokens: usize| {
        let history = vec![Message::user("Draw the flat."), Message::Assistant { text: "w".repeat(tokens * 4), tool_calls: Vec::new() }];
        let (_, step) = w.engine.start_with(&w.core, history, "Add the door.", 1, setup.clone());
        request_of(&step).tools.is_empty()
    };
    assert!(!asked_for_a_summary(5_000), "a guide and a plan are no reason to sum up");
    assert!(asked_for_a_summary(10_000), "a quarter of the window stays free for the answer");
}

#[test]
fn a_first_question_the_model_cannot_hold_fails_in_plain_words() {
    let mut w = world(10);
    let refused = || Err(ProviderError::Http { status: 400, message: "request (16803 tokens) exceeds the available context size (16384 tokens), try increasing it".into() });
    let provider = ScriptedProvider::new(vec![refused()]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "what is in this sheet?", 1);
    let Step::Failed { message } = drive(&mut w, &mut turn, &provider, step) else { panic!("it should fail") };
    assert!(message.contains("Context size") && !message.contains("16803"), "{message}");
    let used = turn.drain_events().into_iter().filter_map(|e| if let AgentEvent::Context { used, limit } = e { Some((used, limit)) } else { None }).next_back().unwrap();
    assert_eq!(used.0, used.1, "the ring shows a full window beside it");
    // The server says meanwhile how little its model holds: asked once more, with fewer tools.
    w.core.register_tool(ToolSpec::new("show.card", &"x".repeat(40_000), "show.card").unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "what is in this sheet?", 3);
    assert!(request_of(&step).tools.iter().any(|t| t.name == "show.card"));
    w.engine.set_context_window(Some(8_192));
    let step = w.engine.on_model(&mut turn, &mut w.core, refused());
    assert!(!request_of(&step).tools.iter().any(|t| t.name == "show.card"));
    assert!(matches!(w.engine.on_model(&mut turn, &mut w.core, refused()), Step::Failed { message } if message.contains("Context size")), "once only");
    // Refused again after making room: the same words.
    let provider = ScriptedProvider::new(vec![refused(), text("A summary."), refused()]);
    let history = |long: usize| vec![Message::user("a".repeat(long)), Message::Assistant { text: "b".into(), tool_calls: vec![] }];
    let (mut turn, step) = w.engine.start(&w.core, history(6_000), "and now?", 2);
    assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::Failed { message } if message.contains("Context size")));
    assert_eq!(provider.requests().len(), 3);
    // A few lines are not worth a summary: it would be as long, and the question refused again.
    let provider = ScriptedProvider::new(vec![refused()]);
    let (mut turn, step) = w.engine.start(&w.core, history(1), "and now?", 4);
    assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::Failed { message } if message.contains("Context size")));
    assert_eq!(provider.requests().len(), 1);
}

#[test]
fn with_many_tools_a_turn_is_offered_its_apps_and_adds_others_by_kind_for_the_rest_of_the_conversation() {
    let mut w = world(10);
    // As many tools as the application has, on a large window: together they make every request long.
    let long = "Does a thing in the app, carefully. ".repeat(120);
    for name in ["mail.search", "mail.read", "calendar.list", "photos.edit", "files.read", "memory.remember", "db.query", "db.list", "web.search", "show.point", "mcp.fake.echo"] {
        w.core.register_tool(ToolSpec::new(name, &long, &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    }
    let names = |r: &ChatRequest| -> Vec<String> { r.tools.iter().map(|t| t.name.clone()).collect() };
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "tools.add", json!({ "kinds": ["db"] }))]), text("Added."), text("Again.")]);
    let photo = TurnSetup { app: Some("photo".to_owned()), ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "count the rows", 1, photo.clone());
    let first = names(&request_of(&step));
    for name in ["photos.edit", "files.read", "memory.remember", "show.point", "mcp.fake.echo", "todo.write", "ask.person", "tools.add"] {
        assert!(first.contains(&name.to_owned()), "{name} in {first:?}");
    }
    for name in ["mail.search", "db.query", "web.search"] {
        assert!(!first.contains(&name.to_owned()), "{name} not in {first:?}");
    }
    let more = request_of(&step).tools.into_iter().find(|t| t.name == "tools.add").unwrap();
    assert!(more.description.contains("db (list, query)") && more.description.contains("mail (read, search)"), "{}", more.description);

    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let second = names(&provider.requests()[1]);
    assert!(second.contains(&"db.query".to_owned()) && second.contains(&"db.list".to_owned()) && !second.contains(&"mail.search".to_owned()), "{second:?}");
    // What the model already read stays word for word the same: the added kind comes after it, the list of the rest last.
    assert_eq!(second[..first.len() - 1], first[..first.len() - 1], "{second:?}");
    assert_eq!(second.last().map(String::as_str), Some("tools.add"));
    assert_eq!(tool_messages(&turn), [("c1".to_owned(), "Added db. Their tools are offered from your next step.".to_owned(), false)]);
    assert!(!turn.drain_events().iter().any(|e| matches!(e, AgentEvent::ToolCall { .. } | AgentEvent::ToolResult { .. })), "adding tools is not shown to the person");

    // The next turn of the same conversation keeps them; an unknown kind is refused.
    let (_, next) = w.engine.start_with(&w.core, turn.messages().to_vec(), "and again", 2, photo);
    assert!(names(&request_of(&next)).contains(&"db.query".to_owned()));
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c2", "tools.add", json!({ "kinds": ["nope"] }))]), text("Sorry.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 3);
    drive(&mut w, &mut turn, &provider, step);
    assert!(tool_messages(&turn)[0].2, "{:?}", tool_messages(&turn));
}

#[test]
fn asked_to_tell_when_something_happens_a_model_is_told_to_offer_to_watch_for_it() {
    let mut w = world(10);
    let long = "Does a thing in the app, carefully. ".repeat(400);
    for name in ["files.read", "sheets.read", "db.query", "db.list", "watch.add"] {
        w.core.register_tool(ToolSpec::new(name, &long, &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    }
    let system = |ask: &str| request_of(&w.engine.start(&w.core, vec![], ask, 1).1).system.clone();
    assert!(system("Tell me when B3 goes over 60").contains("offer to watch"));
    assert!(!system("What is in B3?").contains("offer to watch"), "without the tools there is nothing to say");
}

#[test]
fn a_turn_whose_words_name_an_app_is_offered_its_tools_at_once() {
    let mut w = world(10);
    let long = "Does a thing in the app, carefully. ".repeat(120);
    for name in ["mail.search", "mail.read", "calendar.list", "photos.edit", "files.read", "memory.remember", "db.query", "db.list", "web.search", "sheets.read", "sheets.write"] {
        w.core.register_tool(ToolSpec::new(name, &long, &format!("{}.read", name.split('.').next().unwrap())).unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    }
    let names = |r: &ChatRequest| -> Vec<String> { r.tools.iter().map(|t| t.name.clone()).collect() };
    let photo = TurnSetup { app: Some("photo".to_owned()), ..TurnSetup::default() };
    let (_, step) = w.engine.start_with(&w.core, vec![], "In my Expenses sheet, which month did I spend the most?", 1, photo.clone());
    let got = names(&request_of(&step));
    assert!(got.contains(&"sheets.read".to_owned()) && !got.contains(&"db.query".to_owned()), "{got:?}");
    // Words in what was read or attached for the person don't count: only theirs.
    assert_eq!(mobius_agent::engine::kinds_named("add a dentist appointment, then email Sam"), ["calendar", "mail"]);
    assert_eq!(mobius_agent::engine::kinds_named("brighten this photo"), ["photos"]);
    assert_eq!(mobius_agent::engine::kinds_named("turn off notifications"), ["settings"]);
    assert_eq!(mobius_agent::engine::kinds_named("bigger font please"), ["settings"]);
    assert!(mobius_agent::engine::kinds_named("Add a finding to my Findings database: typing in a new file opens Settings").iter().all(|k| *k == "db"), "only mentioned");
    for ask in ["Tell me when the budget total in B3 goes over 60", "Let me know when my list gets a new row", "Keep an eye on the plan"] {
        assert!(mobius_agent::engine::kinds_named(ask).contains(&"watch"), "{ask}");
    }
    assert_eq!(mobius_agent::engine::kinds_named("On the website http://127.0.0.1:8094/ pick the blue one"), ["web", "browser"]);
    assert_eq!(mobius_agent::engine::kinds_named("tell me what 18% of 2,450 is"), Vec::<&str>::new());
    assert_eq!(mobius_agent::engine::kinds_named("make me a picture of a harbor"), ["photos", "images"]);
    assert_eq!(mobius_agent::engine::kinds_named("what do the comments say"), ["comments"]);
    assert!(mobius_agent::engine::kinds_named("Rename the 20 photos in the Lisbon trip folder").is_empty(), "photos as files");
    // At Home a message about a sheet is offered the same tools as any other, so a local model reads them only once.
    let at_home = |w: &mut World, say: &str| names(&request_of(&w.engine.start(&w.core, vec![], say, 9).1));
    let (sum, sheet) = (at_home(&mut w, "What's 18% of 2,450?"), at_home(&mut w, "Add a total row to my Expenses sheet"));
    assert_eq!(sum, sheet);
    assert!(sum.contains(&"sheets.read".to_owned()), "{sum:?}");
    assert!(mobius_agent::engine::kinds_named("go\n\n<attached note>the sheet</attached>").is_empty());
    assert!(mobius_agent::engine::kinds_named(&format!("go{}sheet", mobius_agent::engine::READS_OPEN)).is_empty());
}

#[test]
fn a_turn_that_names_its_kinds_of_tools_is_offered_only_those_and_the_engines_own() {
    let mut w = world(10);
    w.core.register_tool(ToolSpec::new("tasks.list", "Lists tasks.", "tasks.read").unwrap(), Box::new(|_| Ok(json!([])))).unwrap();
    let (_, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { tools: vec!["tasks".to_owned()], ..TurnSetup::default() });
    let names: Vec<String> = request_of(&step).tools.iter().map(|t| t.name.clone()).collect();
    assert_eq!(names, ["tasks.list", "todo.write", "ask.person"]);
    let (_, all) = w.engine.start(&w.core, vec![], "go", 2);
    assert!(request_of(&all).tools.iter().any(|t| t.name == "demo.echo"), "a turn that names none is offered every tool");
}

#[test]
fn allowing_the_web_for_this_question_lets_the_rest_of_the_turn_read_the_web_and_nothing_else() {
    let mut w = world(10);
    let reads = Arc::new(AtomicUsize::new(0));
    for (name, capability) in [("web.search", "web.search"), ("web.read", "web.read")] {
        let counter = reads.clone();
        w.core.register_tool(ToolSpec::new(name, "Reads the web.", capability).unwrap(), Box::new(move |_| {
            counter.fetch_add(1, Ordering::SeqCst);
            Ok(json!({ "found": [] }))
        })).unwrap();
    }
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("c1", "web.search", json!({ "query": "porto hotels" }))]),
        calls("", vec![call("c2", "web.search", json!({ "query": "porto prices" })), call("c3", "web.read", json!({ "url": "https://a.example/" })), call("c4", "demo.echo", json!({ "text": "hi" }))]),
        text("Done."),
        calls("", vec![call("c5", "web.search", json!({ "query": "lisbon" }))]),
    ]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "compare hotels", 1);
    let first = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    w.core.resolve_for_turn(first).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, first, true);
    // The next search and the page read go ahead without a question; anything else still asks.
    let other = match drive(&mut w, &mut turn, &provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") };
    assert_eq!(reads.load(Ordering::SeqCst), 3, "both searches and the read ran");
    assert!(w.core.pending().iter().any(|r| r.id == other && r.capability.as_str() == "demo.echo"), "{:?}", w.core.pending());
    assert!(w.core.resolve_for_turn(other).is_err(), "only reading the web can be allowed for the question");
    w.core.resolve(other, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, other, true);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    // A new message asks again.
    let (mut next, step) = w.engine.start(&w.core, vec![], "and Lisbon?", 2);
    assert!(matches!(drive(&mut w, &mut next, &provider, step), Step::AwaitApproval { .. }), "the next question asks again");
}

#[test]
fn a_call_past_its_tools_cap_is_not_made_shown_or_reported_as_a_failure() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let echo = |id: &str| call(id, "demo.echo", json!({ "text": id }));
    let provider = ScriptedProvider::new(vec![calls("", vec![echo("e1"), echo("e2"), echo("e3")]), text("Done.")]);
    let setup = TurnSetup { caps: vec![("demo.echo".to_owned(), 2)], ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, setup);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 2, "only two run");
    assert_eq!(tool_events(&mut turn), ["call e1", "result e1", "call e2", "result e2"], "the window counts only what was made");
    let results = tool_messages(&turn);
    assert_eq!(results.len(), 3, "the model still gets an answer for every call");
    assert!(!results[2].2 && results[2].1 == mobius_agent::engine::NOT_MADE, "{results:?}");
}

#[test]
fn a_cap_counts_calls_that_ran_early_once() {
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let (e1, e2, e3) = (call("e1", "demo.echo", json!({ "text": "a" })), call("e2", "demo.echo", json!({ "text": "b" })), call("e3", "demo.echo", json!({ "text": "c" })));
    let provider = ScriptedProvider::new(vec![calls("", vec![e1.clone(), e2.clone(), e3.clone()]), text("Done.")]);
    let setup = TurnSetup { caps: vec![("demo.echo".to_owned(), 2)], ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, setup);
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, e1), Step::Idle);
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, e2), Step::Idle);
    assert_eq!(w.engine.on_early_call(&mut turn, &mut w.core, e3), Step::Idle, "the third waits for the whole answer");
    assert_eq!(w.runs.load(Ordering::SeqCst), 2);
    let next = w.engine.on_model(&mut turn, &mut w.core, provider.complete(&request_of(&step), &mut |_| true));
    assert_eq!(drive(&mut w, &mut turn, &provider, next), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 2, "the two that ran early are not counted again, and the third is not made");
    let results = tool_messages(&turn);
    assert_eq!(results.iter().map(|r| r.0.as_str()).collect::<Vec<_>>(), ["e1", "e2", "e3"]);
    assert_eq!(results[2].1, mobius_agent::engine::NOT_MADE);
}

#[test]
fn run_everything_answers_for_the_person_but_not_for_what_it_still_asks() {
    let mut w = world(10);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({ "text": "hi" }))]), text("done")]);
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { run_everything: true, ..TurnSetup::default() });
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done, "not asked");
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    assert!(mobius_agent::engine::RUN_EVERYTHING_ASKS.contains(&"payments.pay") && mobius_agent::engine::RUN_EVERYTHING_ASKS.contains(&"mail.send"));
    // Without it, the same call asks.
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c2", "demo.echo", json!({ "text": "hi" }))]), text("done")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 2);
    assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::AwaitApproval { .. }));
}

#[test]
fn run_everything_runs_a_command_but_still_asks_before_one_that_pushes_or_deletes() {
    let mut w = world(10);
    let ran = Arc::new(AtomicUsize::new(0));
    let counter = ran.clone();
    w.core.register_tool(ToolSpec::new("demo.run", "Runs a command.", "process.exec").unwrap().with_resource_arg("command"), Box::new(move |_| { counter.fetch_add(1, Ordering::SeqCst); Ok(json!({ "ran": true })) })).unwrap();
    let everything = || TurnSetup { run_everything: true, ..TurnSetup::default() };
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.run", json!({ "command": "npm test" }))]), text("done")]);
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, everything());
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done, "a test run is not asked");
    assert_eq!(ran.load(Ordering::SeqCst), 1);
    for (n, command) in ["git push origin main", "npm test && del victim.txt", "cmd /c \"rm -rf out\""].into_iter().enumerate() {
        let provider = ScriptedProvider::new(vec![calls("", vec![call("c2", "demo.run", json!({ "command": command }))]), text("done")]);
        let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 2 + n as u64, everything());
        assert!(matches!(drive(&mut w, &mut turn, &provider, step), Step::AwaitApproval { .. }), "{command}");
    }
    assert_eq!(ran.load(Ordering::SeqCst), 1, "none of them ran");
}

/// A world with the tools that use a page, and how often each ran.
fn page_world() -> (World, Arc<AtomicUsize>, Arc<AtomicUsize>) {
    let mut w = world(20);
    let (acts, commits) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
    for (name, counter) in [("browser.act", acts.clone()), ("browser.commit", commits.clone())] {
        w.core.register_tool(ToolSpec::new(name, "Uses a page.", name).unwrap().with_resource_arg("site").with_origin_resource(), Box::new(move |_| {
            counter.fetch_add(1, Ordering::SeqCst);
            Ok(json!("Page https://claims.example/new"))
        })).unwrap();
    }
    (w, acts, commits)
}

fn asks(w: &mut World, turn: &mut Turn, provider: &ScriptedProvider, step: Step) -> u64 {
    match drive(w, turn, provider, step) { Step::AwaitApproval { request_id } => request_id, other => panic!("{other:?}") }
}

#[test]
fn a_site_allowed_for_the_job_is_used_without_asking_again_but_what_is_final_asks_each_time() {
    let (mut w, acts, commits) = page_world();
    let act = |id: &str, site: &str, files: Value| call(id, "browser.act", json!({ "site": site, "steps": [{ "do": "press", "n": 1 }], "files": files }));
    let commit = |id: &str| call(id, "browser.commit", json!({ "site": "https://claims.example", "n": 2, "control": "Send claim", "ask": "Send it?" }));
    let provider = ScriptedProvider::new(vec![
        calls("", vec![act("c1", "https://claims.example/new", json!(["Train.pdf", "Hotel.pdf"]))]),
        calls("", vec![act("c2", "https://claims.example", json!(["Hotel.pdf"])), act("c3", "https://claims.example", json!([])), commit("c4")]),
        calls("", vec![commit("c5")]),
        calls("", vec![act("c6", "https://claims.example", json!(["Salary.pdf"]))]),
        calls("", vec![act("c7", "https://claims.example.evil.example", json!([]))]),
        text("Done."),
        calls("", vec![act("c8", "https://claims.example", json!([]))]),
    ]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "file my claim", 1);
    let first = asks(&mut w, &mut turn, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 0);
    w.core.resolve(first, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, first, true);
    let sends = asks(&mut w, &mut turn, &provider, step);
    assert_eq!((acts.load(Ordering::SeqCst), commits.load(Ordering::SeqCst)), (3, 0), "the site again, with a file that was shown, and sending asks");
    w.core.resolve(sends, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, sends, true);
    let again = asks(&mut w, &mut turn, &provider, step);
    assert_eq!(commits.load(Ordering::SeqCst), 1, "a second send is a second question");
    w.core.resolve(again, false, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, again, false);
    let file = asks(&mut w, &mut turn, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 3, "a file that was not shown asks");
    w.core.resolve(file, false, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, file, false);
    let other = asks(&mut w, &mut turn, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 3, "another site asks, also one that looks the same");
    w.core.resolve(other, false, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, other, false);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    // The job ended, and the permission with it.
    let (mut next, step) = w.engine.start(&w.core, vec![], "and another", 2);
    asks(&mut w, &mut next, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 3);
}

#[test]
fn run_everything_uses_a_site_but_still_asks_before_what_is_final_there() {
    let (mut w, acts, commits) = page_world();
    let provider = ScriptedProvider::new(vec![
        calls("", vec![call("c1", "browser.act", json!({ "site": "https://claims.example", "steps": [] })), call("c2", "browser.commit", json!({ "site": "https://claims.example", "n": 2, "control": "Send", "ask": "Send it?" }))]),
    ]);
    let setup = TurnSetup { run_everything: true, ..TurnSetup::default() };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "file my claim", 1, setup);
    asks(&mut w, &mut turn, &provider, step);
    assert_eq!((acts.load(Ordering::SeqCst), commits.load(Ordering::SeqCst)), (1, 0));
}

#[test]
fn a_site_it_may_only_look_at_is_not_used_and_it_is_told_to_say_so() {
    let (mut w, acts, _) = page_world();
    w.core.set_rules(vec![mobius_core::permissions::Rule { capability: mobius_core::model::Capability::new("browser.act").unwrap(), resource: Some("site:claims.example".into()), effect: mobius_core::permissions::RuleEffect::Deny }]).unwrap();
    let act = |id: &str, site: &str| call(id, "browser.act", json!({ "site": site, "steps": [] }));
    let provider = ScriptedProvider::new(vec![calls("", vec![act("c1", "https://www.claims.example")]), calls("", vec![act("c2", "https://shop.example")])]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "file my claim", 1);
    asks(&mut w, &mut turn, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 0);
    let told = serde_json::to_string(&provider.requests().last().unwrap().messages).unwrap();
    assert!(told.contains("you may only look on this website"), "{told}");
}

#[test]
fn an_app_set_to_always_ask_is_asked_at_each_round_on_a_site() {
    let (mut w, acts, _) = page_world();
    w.core.set_rules(vec![mobius_core::permissions::Rule { capability: mobius_core::model::Capability::new("browser.act").unwrap(), resource: None, effect: mobius_core::permissions::RuleEffect::Ask }]).unwrap();
    let act = |id: &str| call(id, "browser.act", json!({ "site": "https://claims.example", "steps": [] }));
    let provider = ScriptedProvider::new(vec![calls("", vec![act("c1")]), calls("", vec![act("c2")])]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "file my claim", 1);
    let first = asks(&mut w, &mut turn, &provider, step);
    assert!(!turn.parked_for_job(), "a yes is for this round alone");
    w.core.resolve(first, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, first, true);
    asks(&mut w, &mut turn, &provider, step);
    assert_eq!(acts.load(Ordering::SeqCst), 1);
}
