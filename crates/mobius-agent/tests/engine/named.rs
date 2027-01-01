//! Which tools the words of a message bring in.
use super::*;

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
    for ask in ["What if the dinner moves a week later?", "Try it another way: in March"] {
        assert!(mobius_agent::engine::kinds_named(ask).contains(&"ways"), "{ask}");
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
