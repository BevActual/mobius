#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
use std::path::PathBuf;

use mobius_claude::antigravity::{Agent, Choice, SIGN_IN_HINT, Update};

fn fake() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_fake-agy"))
}

#[test]
fn antigravity_answers_in_pieces_and_remembers_earlier_turns() {
    let dir = tempfile::tempdir().unwrap();
    let mut agent = Agent::start(Some(&fake()), dir.path(), &[]).unwrap();
    for turn in 1..=2 {
        let mut text = String::new();
        let stop = agent.prompt("hello", &mut |u| {
            if let Update::Text(t) = u {
                text.push_str(&t);
            }
            true
        }, &mut |_| panic!("nothing to ask"));
        assert_eq!(stop.unwrap(), "end_turn");
        assert_eq!(text, format!("Antigravity heard you ({turn})."), "only its answer, not its thinking; and the same session each turn");
    }
}

#[test]
fn a_step_that_needs_permission_waits_for_the_person() {
    for (choice, written) in [(Choice::AllowOnce, true), (Choice::Reject, false)] {
        let dir = tempfile::tempdir().unwrap();
        let mut agent = Agent::start(Some(&fake()), dir.path(), &[]).unwrap();
        let mut seen = Vec::new();
        let mut asked = Vec::new();
        agent.prompt("please write a file", &mut |u| {
            seen.push(u);
            true
        }, &mut |p| {
            asked.push(p.title.clone());
            choice
        }).unwrap();
        assert_eq!(asked, ["Write hello.txt"]);
        assert_eq!(dir.path().join("hello.txt").is_file(), written);
        assert!(seen.iter().any(|u| matches!(u, Update::Plan(items) if items.len() == 1)));
        assert!(seen.iter().any(|u| matches!(u, Update::ToolCall { id, .. } if id == "w1")));
        assert!(seen.iter().any(|u| matches!(u, Update::ToolDone { id, ok, .. } if id == "w1" && *ok == written)));
    }
}

#[test]
fn a_turn_can_be_stopped() {
    let dir = tempfile::tempdir().unwrap();
    let mut agent = Agent::start(Some(&fake()), dir.path(), &[]).unwrap();
    let stop = agent.prompt("wait for me", &mut |_| false, &mut |_| Choice::Cancelled).unwrap();
    assert_eq!(stop, "cancelled");
}

#[test]
fn without_a_sign_in_it_says_how_to_sign_in() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("signed-out"), "").unwrap();
    assert_eq!(Agent::start(Some(&fake()), dir.path(), &[]).unwrap_err(), SIGN_IN_HINT);
}

#[test]
fn a_missing_cli_says_how_to_install_it() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(Agent::start(Some(&dir.path().join("agy-not-here")), dir.path(), &[]).unwrap_err(), mobius_claude::antigravity::INSTALL_HINT);
}

#[test]
fn settings_learn_whether_it_is_installed_and_signed_in() {
    let s = mobius_claude::antigravity::status(Some(&fake()));
    assert_eq!((s["installed"].as_bool(), s["signedIn"].as_bool()), (Some(true), Some(true)));
    let dir = tempfile::tempdir().unwrap();
    let s = mobius_claude::antigravity::status(Some(&dir.path().join("agy-not-here")));
    assert_eq!((s["installed"].as_bool(), s["signedIn"].as_bool()), (Some(false), Some(false)));
}
