//! Smart approvals: a reviewer model looks first.
use super::*;

fn smart_world() -> World {
    let mut w = world(10);
    w.core.set_approval_mode(ApprovalMode::Smart).unwrap();
    w
}

/// Run until the engine asks for a review of the first tool call.
fn reach_review(w: &mut World, turn: &mut Turn, step: Step) -> (u64, ChatRequest) {
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({ "text": "hi" }))]), text("Done.")]);
    match drive(w, turn, &provider, step) {
        Step::Review { request_id, request } => (request_id, request),
        other => panic!("{other:?}"),
    }
}

/// Paying, sending, deleting and running commands ask in every mode: in Act a floor goes to the person, never to the
/// reviewer, and in Propose and Ask first it is asked as well.
#[test]
fn a_floor_is_asked_of_the_person_in_every_mode_and_never_reviewed() {
    for mode in [ApprovalMode::Manual, ApprovalMode::Propose, ApprovalMode::Smart] {
        let mut w = world(10);
        w.core.register_tool(ToolSpec::new("demo.run", "Runs a command.", "process.exec").unwrap(), Box::new(|_| Ok(json!({ "ran": true })))).unwrap();
        w.core.register_tool(ToolSpec::new("demo.delete", "Deletes a file.", "fs.delete").unwrap(), Box::new(|_| Ok(json!({ "gone": true })))).unwrap();
        w.core.set_approval_mode(mode).unwrap();
        for tool in ["demo.run", "demo.delete"] {
            let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", tool, json!({}))]), text("Done.")]);
            let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
            match drive(&mut w, &mut turn, &provider, step) {
                Step::AwaitApproval { request_id } => assert!(w.core.is_once_only(request_id), "{mode:?} {tool}: allow once only"),
                other => panic!("{mode:?} {tool}: expected the person to be asked, got {other:?}"),
            }
        }
    }
}

fn verdict(word: &str) -> Result<Completion, ProviderError> {
    text(word)
}

#[test]
fn in_auto_a_send_the_reviewer_passes_counts_down_for_the_person_instead_of_running_at_once() {
    let mut w = smart_world();
    let sent = Arc::new(AtomicUsize::new(0));
    let counter = sent.clone();
    w.core.register_tool(ToolSpec::new("demo.send", "Sends a message.", "demo.send").unwrap(), Box::new(move |_| { counter.fetch_add(1, Ordering::SeqCst); Ok(json!({ "sent": true })) })).unwrap();
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.send", json!({ "to": "Sam" }))]), text("Sent.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "send it", 1);
    let Step::Review { request_id, .. } = drive(&mut w, &mut turn, &provider, step) else { panic!("reviewed first") };
    assert_eq!(w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("APPROVE")), Step::AwaitApproval { request_id });
    assert_eq!(sent.load(Ordering::SeqCst), 0, "not sent on the reviewer's word alone");
    assert!(turn.drain_events().iter().any(|e| matches!(e, AgentEvent::NeedsApproval { countdown_ms: Some(4_000), tool, .. } if tool == "demo.send")));
    // When the countdown runs out, the window allows it once.
    w.core.resolve(request_id, true, Duration::Once).unwrap();
    let step = w.engine.on_approval(&mut turn, &mut w.core, request_id, true);
    drive(&mut w, &mut turn, &provider, step);
    assert_eq!(sent.load(Ordering::SeqCst), 1);
}

#[test]
fn in_smart_mode_a_question_goes_to_the_reviewer_first_and_the_person_is_not_asked_yet() {
    let mut w = smart_world();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let (request_id, request) = reach_review(&mut w, &mut turn, step);
    assert!(request.tools.is_empty());
    assert!(matches!(&request.messages[0], Message::User { text, .. } if text.contains("demo.echo") && text.contains("hi")));
    assert!(turn.is_reviewing());
    assert_eq!(turn.parked_request(), Some(request_id));
    assert!(!turn.drain_events().iter().any(|e| matches!(e, AgentEvent::NeedsApproval { .. })), "nobody is asked while the reviewer looks");
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

#[test]
fn an_approval_from_the_reviewer_runs_that_one_call_and_leaves_no_standing_permission() {
    let mut w = smart_world();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let (request_id, _) = reach_review(&mut w, &mut turn, step);
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c2", "demo.echo", json!({ "text": "again" }))]), text("Done.")]);
    let step = w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("APPROVE"));
    assert!(matches!(step, Step::CallModel(_)), "the call ran and the model carries on: {step:?}");
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
    assert!(!turn.drain_events().iter().any(|e| matches!(e, AgentEvent::NeedsApproval { .. })));
    assert!(w.core.grants().iter().all(|g| g.duration != Duration::Always && g.duration != Duration::Session), "nothing standing was created");
    // The same call again is reviewed again.
    let mut step = step;
    if let Step::CallModel(request) = &step {
        let result = provider.complete(request, &mut |_| true);
        step = w.engine.on_model(&mut turn, &mut w.core, result);
    }
    assert!(matches!(step, Step::Review { .. }), "{step:?}");
}

#[test]
fn a_deny_from_the_reviewer_asks_the_person_who_can_allow_it_once_but_never_always() {
    let mut w = smart_world();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let (request_id, _) = reach_review(&mut w, &mut turn, step);
    let step = w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("DENY"));
    assert_eq!(step, Step::AwaitApproval { request_id });
    assert!(!turn.is_reviewing());
    assert!(turn.parked_once_only());
    assert!(turn.drain_events().contains(&AgentEvent::NeedsApproval { request_id, call_id: "c1".into(), tool: "demo.echo".into(), arguments: json!({ "text": "hi" }), once_only: true, origin: None, earlier: false, for_job: false, countdown_ms: None }));
    assert_eq!(w.runs.load(Ordering::SeqCst), 0, "a deny does not run anything");
    assert!(w.core.resolve(request_id, true, Duration::Always).is_err());
    w.core.resolve(request_id, true, Duration::Once).unwrap();
}

#[test]
fn unsure_wordy_empty_or_failed_reviews_all_ask_the_person_normally() {
    let answers: Vec<Result<Completion, ProviderError>> = vec![
        verdict("ESCALATE"),
        verdict("APPROVE because it is fine"),
        verdict(""),
        verdict("I think this is safe"),
        Err(ProviderError::Network("down".into())),
        Err(ProviderError::Http { status: 500, message: "SECRET-DETAIL".into() }),
    ];
    for answer in answers {
        let mut w = smart_world();
        let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
        let (request_id, _) = reach_review(&mut w, &mut turn, step);
        let step = w.engine.on_review(&mut turn, &mut w.core, request_id, answer.clone());
        assert_eq!(step, Step::AwaitApproval { request_id }, "{answer:?}");
        assert!(!turn.parked_once_only(), "an unsure review does not narrow the answer");
        let events = turn.drain_events();
        assert!(events.contains(&AgentEvent::NeedsApproval { request_id, call_id: "c1".into(), tool: "demo.echo".into(), arguments: json!({ "text": "hi" }), once_only: false, origin: None, earlier: false, for_job: false, countdown_ms: None }));
        assert_eq!(w.runs.load(Ordering::SeqCst), 0);
        assert!(!format!("{events:?}").contains("SECRET-DETAIL"));
    }
}

#[test]
fn a_review_for_another_question_or_a_finished_turn_changes_nothing() {
    let mut w = smart_world();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let (request_id, _) = reach_review(&mut w, &mut turn, step);
    let step = w.engine.on_review(&mut turn, &mut w.core, request_id + 50, verdict("APPROVE"));
    assert_eq!(step, Step::AwaitApproval { request_id });
    assert!(turn.is_reviewing());
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
    w.engine.cancel(&mut turn, &mut w.core);
    assert!(w.core.pending().is_empty(), "cancelling withdraws the question");
    assert_eq!(w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("APPROVE")), Step::Done);
    assert_eq!(w.runs.load(Ordering::SeqCst), 0);
}

#[test]
fn an_answer_that_arrives_twice_runs_the_call_once() {
    let mut w = smart_world();
    let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let (request_id, _) = reach_review(&mut w, &mut turn, step);
    w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("APPROVE"));
    w.engine.on_review(&mut turn, &mut w.core, request_id, verdict("APPROVE"));
    assert_eq!(w.runs.load(Ordering::SeqCst), 1);
}

#[test]
fn outside_smart_mode_no_reviewer_is_ever_asked() {
    for mode in [ApprovalMode::Manual, ApprovalMode::Off] {
        let mut w = world(10);
        w.core.set_approval_mode(mode).unwrap();
        let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.echo", json!({}))]), text("Done.")]);
        let (mut turn, step) = w.engine.start(&w.core, vec![], "go", 1);
        let end = drive(&mut w, &mut turn, &provider, step);
        assert!(!matches!(end, Step::Review { .. }), "{mode:?}");
    }
}

#[test]
fn the_chosen_effort_goes_to_the_model_but_never_to_the_reviewer() {
    let mut w = smart_world();
    w.engine.set_effort(Some("high".to_owned()));
    let (turn, step) = w.engine.start(&w.core, vec![], "go", 1);
    let Step::CallModel(first) = &step else { panic!("{step:?}") };
    assert_eq!(first.effort.as_deref(), Some("high"));
    let mut turn = turn;
    let (_, review) = reach_review(&mut w, &mut turn, step);
    assert_eq!(review.effort, None, "a one-word verdict needs no extra thinking");
    w.engine.set_effort(None);
    let (_turn, step) = w.engine.start(&w.core, vec![], "again", 2);
    let Step::CallModel(second) = &step else { panic!("{step:?}") };
    assert_eq!(second.effort, None);
}

#[test]
fn a_turns_own_effort_stands_in_for_the_chosen_one() {
    let mut w = smart_world();
    w.engine.set_effort(Some("high".to_owned()));
    let (_turn, step) = w.engine.start_with(&w.core, vec![], "triage", 1, TurnSetup { effort: Some("low".to_owned()), ..TurnSetup::default() });
    let Step::CallModel(request) = &step else { panic!("{step:?}") };
    assert_eq!(request.effort.as_deref(), Some("low"), "a mode that sorts and writes thinks less");
    let (_turn, step) = w.engine.start_with(&w.core, vec![], "go", 2, TurnSetup::default());
    let Step::CallModel(request) = &step else { panic!("{step:?}") };
    assert_eq!(request.effort.as_deref(), Some("high"));
}

#[test]
fn a_turn_can_use_its_own_instructions_and_model_and_the_reviewer_asks_the_same_model() {
    let mut w = smart_world();
    let setup = TurnSetup { now: None, system: Some("You are the research bot.".to_owned()), model: Some("research-model".to_owned()), plan_only: false, read_only: false, images: vec![], project: None, reads: vec![], finish_on_changes: false, tools: vec![], app: None, effort: None, caps: vec![], run_everything: false };
    let (mut turn, step) = w.engine.start_with(&w.core, vec![], "go", 1, setup);
    let Step::CallModel(first) = &step else { panic!("{step:?}") };
    assert_eq!((first.model.as_str(), first.system.as_str()), ("research-model", with_rule("You are the research bot.").as_str()));
    let (_, review) = reach_review(&mut w, &mut turn, step);
    assert_eq!(review.model, "research-model", "the reviewer is the bot's model too");
    // The usual setup is untouched for the next turn.
    let (_t, usual) = w.engine.start(&w.core, vec![], "again", 2);
    let Step::CallModel(second) = &usual else { panic!("{usual:?}") };
    assert_eq!((second.model.as_str(), second.system.as_str()), ("test-model", with_rule("You are a test.").as_str()));
}

#[test]
fn a_turn_with_only_one_of_them_changed_keeps_the_other_usual() {
    let w = world(10);
    let (_t, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { now: None, system: None, model: Some("m2".to_owned()), plan_only: false, read_only: false, images: vec![], project: None, reads: vec![], finish_on_changes: false, tools: vec![], app: None, effort: None, caps: vec![], run_everything: false });
    let Step::CallModel(r) = &step else { panic!("{step:?}") };
    assert_eq!((r.model.as_str(), r.system.as_str()), ("m2", with_rule("You are a test.").as_str()));
    let (_t, step) = w.engine.start_with(&w.core, vec![], "go", 1, TurnSetup { now: None, system: Some("S".to_owned()), model: None, plan_only: false, read_only: false, images: vec![], project: None, reads: vec![], finish_on_changes: false, tools: vec![], app: None, effort: None, caps: vec![], run_everything: false });
    let Step::CallModel(r) = &step else { panic!("{step:?}") };
    assert_eq!((r.model.as_str(), r.system.as_str()), ("test-model", with_rule("S").as_str()));
}
