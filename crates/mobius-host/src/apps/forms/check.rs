//! Looks over a form (docs/agent/forms.md): questions the app would leave out or read as something else, jumps that go
//! nowhere, choices that are missing, and a quiz's answers that can't be given. How the file is read is in
//! apps/desktop/src/apps/database/forms/forms-format.ts.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;
use std::collections::HashMap;

pub const KINDS: [&str; 12] = ["text", "long", "one", "many", "scale", "date", "number", "file", "yesno", "rank", "times", "section"];

pub fn after_change(c: &Changed) -> Option<String> {
    // The answers are people's own; there is nothing in them for Mobius to have got wrong.
    if !c.path.ends_with(".json") {
        return None;
    }
    looked::json(c, "a form", look)
}

fn is_time(t: &str) -> bool {
    t.len() == 16 && chrono::NaiveDateTime::parse_from_str(t, "%Y-%m-%dT%H:%M").is_ok()
}

/// The words of an answer: one, or several.
fn said(v: &Value) -> Vec<String> {
    match v {
        Value::String(s) => vec![s.clone()],
        Value::Number(n) => vec![n.to_string()],
        Value::Array(a) => a.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
        _ => Vec::new(),
    }
}

fn look(form: &Value) -> Found {
    let mut f = Found::default();
    let Some(questions) = form["questions"].as_array() else {
        f.wrong("There is no questions list, so the form is empty.");
        return f;
    };
    looked::ids(form, &[("questions", "question")], &mut f);
    let at: HashMap<&str, usize> = questions.iter().enumerate().map(|(i, q)| (words(q, "id"), i)).rev().collect();
    let quiz = form["quiz"] == true;
    for (i, q) in questions.iter().enumerate() {
        let (kind, title) = (words(q, "kind"), words(q, "title"));
        let who = if title.is_empty() { format!("Question {}", words(q, "id")) } else { quoted(title) };
        if !KINDS.contains(&kind) {
            f.wrong(format!("{who}: {} is not a kind of question, so it shows as a short answer. Use {}.", quoted(kind), looked::or(&KINDS)));
            continue;
        }
        if title.is_empty() {
            f.wrong(format!("{who} has no title: nobody can tell what it asks."));
        }
        let choices: Vec<&str> = list(q, "choices").iter().filter_map(Value::as_str).collect();
        match kind {
            "one" | "many" | "rank" | "times" => {
                if choices.len() < 2 {
                    f.wrong(format!("{who} has {} to pick from: give it a choices list.", if choices.is_empty() { "nothing" } else { "one thing" }));
                }
                if let Some(twice) = choices.iter().enumerate().find(|(k, c)| choices[..*k].contains(c)) {
                    f.wrong(format!("{who} offers {} twice.", quoted(twice.1)));
                }
                if kind == "times" && let Some(bad) = choices.iter().find(|c| !is_time(c)) {
                    f.wrong(format!("{who}: {} is not a time Forms reads, so it is left out. Write it as 2027-03-14T10:00.", quoted(bad)));
                }
            }
            "scale" => {
                let (lo, hi) = (q["min"].as_f64().unwrap_or(1.0), q["max"].as_f64().unwrap_or(5.0));
                if hi <= lo || hi - lo > 10.0 {
                    f.wrong(format!("{who}: a scale from {} to {} shows as 1 to 5. The ends are at most 10 apart, min first.", looked::n(lo), looked::n(hi)));
                }
            }
            _ if !choices.is_empty() && kind != "yesno" => f.wrong(format!("{who} has choices, and a {kind} question does not show them: use one or many.")),
            _ => {}
        }
        let offered: Vec<&str> = if kind == "yesno" { vec!["Yes", "No"] } else { choices };
        if let Some(go) = q["go"].as_object() {
            if !matches!(kind, "one" | "yesno") {
                f.wrong(format!("{who}: go works on a one or yesno question, not on {kind}."));
            } else {
                for (answer, to) in go {
                    if !offered.contains(&answer.as_str()) {
                        f.wrong(format!("{who}: go names the answer {}, which it does not offer ({}).", quoted(answer), looked::or(&offered)));
                    }
                    match to.as_str() {
                        Some("end") => {}
                        Some(id) if at.get(id).is_some_and(|to| *to > i) => {}
                        Some(id) if at.contains_key(id) => f.wrong(format!("{who}: on {} it goes back to {id}, and only a later question works.", quoted(answer))),
                        _ => f.wrong(format!("{who}: on {} it goes to {to}, which is no question here. Name a later question's id, or \"end\".", quoted(answer))),
                    }
                }
            }
        }
        if let Some(check) = q.get("check").filter(|c| c.is_object()) {
            let can: &[&str] = match kind { "number" => &["range"], "text" => &["email", "link", "length", "pattern"], "long" => &["length", "pattern"], _ => &[] };
            let what = words(check, "kind");
            if !can.contains(&what) {
                f.wrong(if can.is_empty() { format!("{who}: a {kind} question can't have a check.") } else { format!("{who}: a {kind} question can't be checked by {}; use {}.", quoted(what), looked::or(can)) });
            } else if let (Some(lo), Some(hi)) = (check["min"].as_f64(), check["max"].as_f64()) && lo > hi {
                f.wrong(format!("{who}: no answer passes its check, as min {} is above max {}.", looked::n(lo), looked::n(hi)));
            } else if what == "pattern" && !(1..=200).contains(&words(check, "pattern").chars().count()) {
                f.wrong(format!("{who}: its check has no pattern, or one over 200 characters."));
            }
        }
        let right = said(&q["answer"]);
        if !right.is_empty() {
            if !quiz {
                f.wrong(format!("{who} has a right answer, and the form is no quiz, so nothing is marked. Put \"quiz\": true at the top."));
            }
            if matches!(kind, "one" | "many" | "yesno")
                && let Some(no) = right.iter().find(|a| !offered.iter().any(|o| o.trim().eq_ignore_ascii_case(a.trim())))
            {
                f.wrong(format!("{who}: the right answer {} is not one it offers ({}).", quoted(no), looked::or(&offered)));
            }
            if kind == "number" && right.iter().any(|a| a.trim().parse::<f64>().is_err()) {
                f.wrong(format!("{who} asks for a number, and its right answer is none."));
            }
        } else if quiz && matches!(kind, "one" | "many" | "yesno" | "number") {
            f.open(format!("{who} has no right answer, so the quiz does not mark it."));
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::{changed, example};
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/forms.md"))), Found::default());
    }

    #[test]
    fn a_form_that_would_not_work_is_told() {
        let form = json!({ "version": 1, "questions": [
            { "id": "q1", "kind": "yesno", "title": "Coming?", "go": { "No": "q9", "Maybe": "end" } },
            { "id": "q2", "kind": "choice", "title": "Meal" },
            { "id": "q2", "kind": "one", "title": "Size", "choices": ["S", "M", "S"], "go": { "S": "q1" }, "answer": "L" },
            { "id": "q4", "kind": "times", "title": "When", "choices": ["Friday 10am", "2027-03-14T10:00"] },
            { "id": "q5", "kind": "number", "title": "Age", "check": { "kind": "range", "min": 9, "max": 3 } },
            { "id": "q6", "kind": "scale", "title": "How much", "min": 0, "max": 100 },
        ] });
        let all = look(&form).wrong.join("\n");
        for part in ["goes to \"q9\", which is no question", "the answer \"Maybe\", which it does not offer (Yes or No)", "\"choice\" is not a kind", "id q2 is used twice", "offers \"S\" twice", "goes back to q1", "no quiz", "right answer \"L\"", "\"Friday 10am\" is not a time", "min 9 is above max 3", "from 0 to 100 shows as 1 to 5"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
    }

    #[test]
    fn the_answers_file_is_left_alone() {
        assert_eq!(after_change(&changed("forms/A/B files/answers.csv", None, "Submitted\n")), None);
        assert!(after_change(&changed("forms/A/B.json", None, "{}")).unwrap().contains("no questions list"));
    }
}
