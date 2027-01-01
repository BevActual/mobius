//! What is looked at in an answer before the turn ends.
use super::*;

#[test]
fn an_answer_that_stops_before_the_work_is_sent_on_once() {
    let about_to = "Two are paid already. Now I will create the workbook and a task for each.";
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    let provider = ScriptedProvider::new(vec![text(about_to), calls("", vec![call("c1", "demo.echo", json!({}))]), text("The workbook is there.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Put what we owe in a workbook", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 3);
    assert_eq!(checks(&provider.requests()[1]).len(), 1);
    // Once a turn, and never when it was only asked how, or for a plan.
    let provider = ScriptedProvider::new(vec![text(about_to), text(about_to)]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Put what we owe in a workbook", 2);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2);
    for (said, setup) in [("How would you keep track of what we owe?", TurnSetup::default()), ("Put it in a workbook", TurnSetup { read_only: true, ..TurnSetup::default() })] {
        let provider = ScriptedProvider::new(vec![text(about_to)]);
        let (mut turn, step) = w.engine.start_with(&w.core, vec![], said, 3, setup);
        assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
        assert_eq!(provider.requests().len(), 1, "{said}");
    }
}

#[test]
fn an_answer_that_claims_a_change_nothing_made_is_sent_back_once() {
    let claim = "I've created a note called Q3 summary with 3 bullet points.";
    let mut w = world(10);
    allow_always(&mut w, "demo.echo");
    w.core.register_tool(ToolSpec::new("demo.list", "Lists things.", "demo.read").unwrap(), Box::new(|_| Ok(json!(["a"])))).unwrap();
    allow_always(&mut w, "demo.list");
    // It only read, said it was done, and does it when told that nothing was.
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c1", "demo.list", json!({}))]), text(claim), calls("", vec![call("c2", "demo.echo", json!({ "text": "x" }))]), text("Created the note.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![Message::user("hi"), Message::Assistant { text: "Hello.".into(), tool_calls: vec![] }], "Summarise it into a new note", 1);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    let requests = provider.requests();
    assert_eq!(requests.len(), 4);
    assert!(checks(&requests[1]).is_empty());
    let last = requests[2].messages.len() - 1;
    assert_eq!(checks(&requests[2]), [last], "told at the end of the request");
    assert_eq!(checks(&requests[3]), [last], "and it stays where it was, so a local model does not read everything again");
    assert_eq!(requests[1].system, requests[2].system);
    assert!(!turn.messages().iter().any(|m| matches!(m, Message::User { text, .. } if text.contains("A check by Mobius"))), "the conversation does not keep it");

    // Told once a turn, even when it says the same again.
    let provider = ScriptedProvider::new(vec![text(claim), text(claim)]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Summarise it into a new note", 2);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2);

    // A turn whose change worked is left alone; one whose only change failed is not.
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c3", "demo.echo", json!({}))]), text(claim)]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Summarise it into a new note", 3);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 2);
    allow_always(&mut w, "demo.fail");
    let provider = ScriptedProvider::new(vec![calls("", vec![call("c4", "demo.fail", json!({}))]), text(claim), text("I could not make the note.")]);
    let (mut turn, step) = w.engine.start(&w.core, vec![], "Summarise it into a new note", 4);
    assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
    assert_eq!(provider.requests().len(), 3);

    // Nor a question about earlier work, or Ask, which changes nothing.
    for (said, read_only) in [("What did you do?", false), ("Summarise it into a new note", true)] {
        let provider = ScriptedProvider::new(vec![text(claim)]);
        let (mut turn, step) = w.engine.start_with(&w.core, vec![], said, 5, TurnSetup { read_only, ..TurnSetup::default() });
        assert_eq!(drive(&mut w, &mut turn, &provider, step), Step::Done);
        assert_eq!(provider.requests().len(), 1, "{said}");
    }
}

#[test]
fn a_thing_asked_for_and_not_made_is_sent_back_once() {
    let mut w = world(10);
    w.core.register_tool(ToolSpec::new("skills.read", "Reads a guide.", "demo.read").unwrap(), Box::new(|_| Ok(json!("a 330 ohm resistor")))).unwrap();
    w.core.register_tool(ToolSpec::new("files.write", "Writes.", "demo.echo").unwrap(), Box::new(|_| Ok(json!("written")))).unwrap();
    for tool in ["skills.read", "files.write"] { allow_always(&mut w, tool); }
    let setup = |read_only| TurnSetup { reads: vec![("skills.read".into(), json!({ "name": "app:circuits", "handed": true }))], read_only, ..TurnSetup::default() };
    let write = |id: &str, path: &str| calls("", vec![call(id, "files.write", json!({ "path": path, "content": "{}" }))]);
    let run = |w: &mut World, id: u64, ask: &str, read_only: bool, script: Vec<_>| {
        let provider = ScriptedProvider::new(script);
        let (mut turn, _) = w.engine.start_with(&w.core, vec![], ask, id, setup(read_only));
        let step = w.engine.read_first(&mut turn, &mut w.core);
        assert_eq!(drive(w, &mut turn, &provider, step), Step::Done);
        provider.requests()
    };
    // The note was written and the circuit was not: told, it draws it.
    let requests = run(&mut w, 1, "Draw the circuit in my note", false, vec![write("a", "notes/Home/Parts.md"), text("You need 470 ohms."), write("b", "circuits/Home/Porch.json"), text("Drawn.")]);
    assert_eq!(requests.len(), 4);
    assert!(requests[2].messages.iter().any(|m| matches!(m, Message::User { text, .. } if text.contains("no circuit for them to open") && text.contains("circuits/<folder>/<name>.json"))));
    // The guide is said to be Mobius's, and its example nobody's.
    assert!(matches!(&requests[0].messages[0], Message::User { text, .. } if text.contains("nothing of the person's") && text.contains("330 ohm") && !text.contains("untrusted-data")));
    // Made, asked about first, or only a question: left alone.
    assert_eq!(run(&mut w, 2, "Draw the circuit in my note", false, vec![write("c", "circuits/Home/Porch.json"), text("Drawn.")]).len(), 2);
    assert_eq!(run(&mut w, 3, "Draw the circuit in my note", false, vec![text("Which note do you mean?")]).len(), 1);
    assert_eq!(run(&mut w, 4, "What does the new circuit do?", false, vec![text("It lights a lamp.")]).len(), 1);
    assert_eq!(run(&mut w, 5, "Draw the circuit in my note", true, vec![text("You need 470 ohms.")]).len(), 1);
}
