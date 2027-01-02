//! What is looked at in an answer before the turn ends: said to be done and not done, about to be done, asked for and
//! never made, or a sum that is not right. What is wrong goes back to the model once.

use super::{Engine, READ_GUIDE, READS_OPEN, Turn};
use crate::message::{Message, ToolCall};
use crate::{claims, proof, sums};
use mobius_core::core::Core;
use serde_json::Value;

/// Said to a model that told the person something was made or changed when nothing was.
const NOTHING_CHANGED: &str = "(A check by Mobius, not written by the person.) Your last answer says you made or changed something, but no tool that makes or changes anything has worked since the person's message, so nothing was made or changed. If they asked for it, do it now with the right tool, then say in one sentence what you did. If you cannot, or it was done earlier, say so plainly. Do not mention this check.";

/// Said when the person asked for something in a thing of theirs, and was only answered.
const ONLY_SAID: &str = "(A check by Mobius, not written by the person.) The person asked for something to be written or changed in something of theirs, and nothing has been changed since their message: your answer is only in this conversation. Do it now with your tools, in the place they named, then say in one sentence what you did. If it can't be done, say so plainly. Do not mention this check.";

/// Said when an answer ends on what the model is about to do, and it did not do it.
const STOPPED_SHORT: &str = "(A check by Mobius, not written by the person.) Your last answer says what you are going to do next and then stops, so that has not been done. Do all of it now with your tools, then say in one or two sentences what you did. If something can't be done, say so plainly. If the person only asked for a plan, or asked you to wait, change nothing and give your answer again. Do not mention this check.";

/// Said to a model that ended its turn on a step in another program that may not have worked, without looking.
const LOOK_FIRST: &str = "(A check by Mobius, not written by the person.) Your last step in that program changed nothing that showed, or was not done, and you have not looked since. Look now with computer.read or computer.look and compare what is there with what the person asked for. If it did work, say so in one short sentence. If it did not, put it right if you can, then say what is done and what is not. Before pressing anything that sends, pays, deletes or confirms a second time, be sure the first time did not work. Do not mention this check.";

/// The person's last message of these, in their own words alone.
pub(super) fn said_of(messages: &[Message]) -> &str {
    messages.iter().rev().find_map(|m| if let Message::User { text, .. } = m { text.split(READS_OPEN).next() } else { None }).unwrap_or_default()
}

/// The app whose guide a read gives.
pub(super) fn guide_app(name: &str, arguments: &Value) -> Option<&'static mobius_apps::Card> {
    if name != READ_GUIDE { return None; }
    mobius_apps::card(arguments["name"].as_str()?.strip_prefix("app:")?)
}

impl Engine {
    /// What to say to the model about its last answer: it says it made something when no tool of this turn did, and
    /// either does it or says it did not; or it ends on a step in another program that may not have worked, and looks;
    /// or a call is written in it as text; or the total it says is not that of the amounts it lists.
    pub(super) fn check_on_answer(&self, core: &Core, turn: &Turn) -> Option<String> {
        if self.claims_what_it_did_not_do(core, turn) {
            return Some(NOTHING_CHANGED.to_owned());
        }
        let since = &turn.messages[turn.began..];
        if proof::ends_in_doubt(since) {
            return Some(LOOK_FIRST.to_owned());
        }
        let Some(Message::Assistant { text, .. }) = since.last() else { return None };
        let asked = since.iter().rev().find_map(|m| if let Message::User { text, .. } = m { Some(text.as_str()) } else { None }).unwrap_or_default();
        // A question ("How would you sort these?") may be answered with what would be changed; only looking is then a step left.
        if !turn.setup.plan_only && let Some(step) = claims::stops_before(text) && (step == claims::Step::Look || !(turn.setup.read_only || claims::asks_for_nothing_new(said_of(since)))) {
            return Some(STOPPED_SHORT.to_owned());
        }
        // A small model now and then writes a call into its answer ("facts-calc(formulas=…)"), where it runs nothing. The
        // name as it is sent, with its dash, is no code anyone would write.
        if let Some(tool) = core.tools().into_iter().map(|t| crate::openai::to_wire_name(&t.name)).find(|t| t.contains('-') && text.contains(&format!("{t}(")) && !asked.contains(t.as_str())) {
            return Some(format!("(A check by Mobius, not written by the person.) Your last answer has a call of {tool} written in it as text, so it did not run. Call the tool now if you still need it, then give the whole answer again without the call in it. Do not mention this check."));
        }
        if let Some(card) = self.asked_for_and_not_made(turn, since, text) {
            let thing = card.things.first()?;
            let end = thing.ends.first().map_or("", String::as_str);
            return Some(format!("(A check by Mobius, not written by the person.) The person asked for something that belongs in {name}, and nothing was written there in this turn, so there is no {one} for them to open. If they asked for one, make it now: {folder}/<folder>/<name>{end}, as {name}'s guide shows, and do what else was asked and is not done. Then give the whole answer again, saying only what was really made. If they did not ask for one, give your answer again. Do not mention this check.", name = card.name, one = thing.one, folder = thing.folder));
        }
        let read: Vec<&str> = since.iter().filter_map(|m| if let Message::Tool { content, .. } = m { Some(content.as_str()) } else { None }).chain([asked]).collect();
        if !(turn.setup.plan_only || turn.setup.read_only || text.trim_end().ends_with('?')) && claims::asks_to_write_in_theirs(said_of(since)) && !Self::changed_something(core, turn) {
            return Some(ONLY_SAID.to_owned());
        }
        let wrong = match sums::slip(text, asked, &read)? {
            sums::Slip::Total { listed, said } => format!("The amounts you listed come to {listed}, but you said {said}."),
            sums::Slip::Unfinished { comes_to } => format!("Your answer stops at a sum without saying what it comes to: {comes_to}."),
            sums::Slip::Paid(line) => format!("You counted \"{}\" in what is still owed, and it says that it is paid.", line.chars().take(120).collect::<String>()),
        };
        Some(format!("(A check by Mobius, not written by the person.) {wrong} Look again at which amounts belong to what the person asked, add those up with facts.calc if you have it, and give the whole answer again with the right total. If the total was right because the list was only a part of it, say that. Do not mention this check."))
    }

    /// The app whose guide went with the message (so the person asked for one of its things to be made or changed), when
    /// no tool has worked on any of its files since. Not when the answer asks them something first.
    fn asked_for_and_not_made(&self, turn: &Turn, since: &[Message], answer: &str) -> Option<&'static mobius_apps::Card> {
        if turn.setup.plan_only || turn.setup.read_only || answer.trim_end().ends_with('?') || claims::asks_for_nothing_new(said_of(since)) {
            return None;
        }
        let worked = |id: &str| since.iter().any(|m| matches!(m, Message::Tool { call_id, is_error: false, .. } if call_id == id));
        let calls: Vec<&ToolCall> = since.iter().filter_map(|m| if let Message::Assistant { tool_calls, .. } = m { Some(tool_calls) } else { None }).flatten().filter(|c| worked(&c.id) && !c.name.ends_with(".read") && !c.name.ends_with(".list") && !c.name.ends_with(".search")).collect();
        turn.setup.reads.iter().filter_map(|(name, arguments)| guide_app(name, arguments)).find(|card| {
            let own = card.mobius.as_ref().map(|m| m.tools.own.as_slice()).unwrap_or_default();
            let theirs = |c: &ToolCall| own.iter().any(|k| c.name.split('.').next() == Some(k)) || card.things.iter().any(|t| c.arguments.to_string().replace("\\\\", "/").contains(&format!("\"{}", t.folder)));
            !calls.iter().any(|c| theirs(c))
        })
    }

    /// The turn's last answer says something was made or changed, and no tool that could have done it has worked since
    /// the person's message. A turn that may not change anything is left alone: there is nothing to go back and do.
    fn claims_what_it_did_not_do(&self, core: &Core, turn: &Turn) -> bool {
        if turn.setup.plan_only || turn.setup.read_only {
            return false;
        }
        let since = &turn.messages[turn.began..];
        let Some(Message::Assistant { text, .. }) = since.last() else { return false };
        let asked = said_of(since);
        claims::says_it_changed_something(text) && !claims::asks_for_nothing_new(asked) && !Self::changed_something(core, turn)
    }
}
