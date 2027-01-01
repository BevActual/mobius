//! Keeping each request of a turn inside the model's window: old tool output goes first, then a summary takes the place
//! of what came before, and last what the tools just gave is cut.

use super::{AgentEvent, Engine, FIRST_TO_GO, Step, Turn};
use crate::compaction::{self, Compaction};
use crate::message::{Message, ToolCall};
use crate::provider::{ChatRequest, Completion, ProviderError, StopReason};
use mobius_core::core::Core;
use serde_json::Value;
use std::collections::HashMap;

/// The least a conversation must hold, in tokens, for a summary of it to make a request shorter.
const WORTH_A_SUMMARY: usize = 1_000;
/// Up to this many tokens of window, the tools are a good part of it.
const SMALL_WINDOW: usize = 40_000;
/// Putting tools away makes at least this much room, in tokens: the model reads everything again each time they change.
const TO_GO_ON: usize = 1_000;
/// A tool's result shorter than this many bytes is not cut, and no more than this many cuts are made for one request.
const LEAST_CUT: usize = 1_600;
const MOST_CUTS: usize = 24;

/// The first part and the end of a tool's result, about half of it in all, and a word on what is missing.
fn halved(content: &str) -> String {
    let (mut head, mut tail) = (content.len() * 3 / 8, content.len() - content.len() / 8);
    while !content.is_char_boundary(head) {
        head -= 1;
    }
    while !content.is_char_boundary(tail) {
        tail += 1;
    }
    format!("{}\n[{} characters left out here: this was too long to take in with the rest. Ask for a smaller part if you need them]\n{}", &content[..head], content[head..tail].chars().count(), &content[tail..])
}

/// Where the cut form of what a call was asked with is kept, beside the results, which go by the call alone.
fn asked_with(call_id: &str) -> String {
    format!("{call_id} asked with")
}

/// The longest thing a call was asked with (the text of a file it wrote), as it was sent: its name, and how long it is.
fn longest_part(call: &ToolCall) -> Option<(&String, usize)> {
    call.arguments.as_object()?.iter().map(|(k, v)| (k, v.as_str().map_or_else(|| v.to_string().len(), str::len))).max_by_key(|(_, n)| *n)
}

/// The messages with what was cut for this turn in place of the whole.
pub(super) fn with_cuts(mut messages: Vec<Message>, cuts: &HashMap<String, String>) -> Vec<Message> {
    for m in &mut messages {
        if let Message::Tool { call_id, content, .. } = m
            && let Some(cut) = cuts.get(call_id).filter(|c| c.len() < content.len())
        {
            content.clone_from(cut);
        }
        if let Message::Assistant { tool_calls, .. } = m {
            for call in tool_calls {
                if let Some(cut) = cuts.get(&asked_with(&call.id))
                    && let Some(name) = longest_part(call).map(|(name, _)| name.clone())
                {
                    call.arguments[name.as_str()] = Value::from(cut.as_str());
                }
            }
        }
    }
    messages
}

impl Turn {
    /// The model's server said how much the last request really was.
    pub(super) fn was_counted(&mut self, real: u64) {
        if real > 0 && self.counted > 0 {
            self.runs_over = (usize::try_from(real).unwrap_or(usize::MAX).saturating_mul(100) / self.counted).clamp(100, 200);
        }
    }

    /// It refused the last request, so that one was over the window whatever was counted here.
    pub(super) fn was_refused(&mut self, window: usize) {
        self.runs_over = self.runs_over.max((window * 105).checked_div(self.counted).unwrap_or(0).min(200));
    }

    fn is_over(&self, request: &ChatRequest, holds: usize) -> bool {
        compaction::close_count(&request.system, &request.messages, &request.tools) * self.runs_over / 100 > holds
    }
}

impl Engine {
    /// When the next request would be too big for the window: drop old tool output, and if that is not enough, ask
    /// the model for a summary (returned as the step to take). `force` is for a request the provider already refused.
    pub(super) fn make_room(&self, core: &Core, turn: &mut Turn, force: bool) -> Option<Step> {
        let step = self.shorten(core, turn, force);
        if step.is_none() {
            self.cut_to_fit(core, turn);
        }
        step
    }

    /// The most a request may come to by the closer count: the window, less room for the answer.
    fn holds(&self, turn: &Turn) -> usize {
        let window = self.budget.context_tokens;
        // A file of a few thousand tokens is what a long job ends in, and a small window has as much need of it.
        window - (window / 12).max((window / 8).min(2_700)).clamp(400, 4_000).max(turn.answer_needs.min(window / 3))
    }

    /// The window was full before the model had written its call (a whole file, on a small window): the answer is let
    /// go and asked for again with the room it needs. `None` when nothing can be made shorter: the model then hears
    /// that the call was no good.
    pub(super) fn cut_short(&self, core: &Core, turn: &mut Turn, answer: &Completion) -> Option<Step> {
        let wrote: usize = answer.tool_calls.iter().map(|c| compaction::close_tokens(c.arguments.as_str().unwrap_or_default())).sum();
        if turn.answer_needs > 0 || answer.stop != StopReason::Length || answer.tool_calls.iter().all(|c| c.arguments.is_object()) || !turn.early.calls.is_empty() {
            return None;
        }
        turn.answer_needs = (wrote * 2).max(self.budget.context_tokens / 6);
        let before = turn.counted;
        if let Some(step) = self.make_room(core, turn, false) {
            return Some(step);
        }
        let request = self.request(core, turn);
        (compaction::close_count(&request.system, &request.messages, &request.tools) < before).then(|| self.call_model(core, turn))
    }

    /// The last thing tried: what the tools just gave is cut, the longest first, until the request fits, and then what
    /// they were asked with: a large file just written is in the call, not in its result. Only what
    /// the model is sent is cut: the turn keeps the whole of it, to know later what was read where. Nothing else is
    /// left to shorten, and a request over the window ends the turn with the work half done.
    fn cut_to_fit(&self, core: &Core, turn: &mut Turn) {
        for _ in 0..MOST_CUTS {
            let request = self.request(core, turn);
            if !turn.is_over(&request, self.holds(turn)) {
                return;
            }
            let result = request.messages.iter().filter_map(|m| if let Message::Tool { call_id, content, .. } = m { Some((call_id.clone(), content.clone())) } else { None }).max_by_key(|(_, c)| c.len());
            let longest = result.filter(|(_, c)| c.len() >= LEAST_CUT).or_else(|| {
                let calls = request.messages.iter().flat_map(|m| if let Message::Assistant { tool_calls, .. } = m { tool_calls.as_slice() } else { &[] });
                let (call, name, _) = calls.filter_map(|c| longest_part(c).map(|(name, n)| (c, name, n))).max_by_key(|(_, _, n)| *n)?;
                let part = &call.arguments[name.as_str()];
                Some((asked_with(&call.id), part.as_str().map_or_else(|| part.to_string(), str::to_owned)))
            });
            match longest {
                Some((key, content)) if content.len() >= LEAST_CUT => turn.cuts.insert(key, halved(&content)),
                _ => return,
            };
        }
    }

    fn shorten(&self, core: &Core, turn: &mut Turn, force: bool) -> Option<Step> {
        let request = self.request(core, turn);
        let size = compaction::tokens_of(&request.system, &request.messages, &request.tools);
        // The instructions and the tools go with every request and no summary makes them smaller. On a small window
        // (a model on this computer) they can fill most of the share kept for the request; measured against that share
        // alone, every turn after the first would ask for a summary of a conversation of a few lines. So the
        // conversation always gets at least a tail's worth of room beyond them.
        let fixed = compaction::tokens_of(&request.system, &[], &request.tools);
        // And where they leave it little (17,000 tokens of 32,768), it gets three, as far as a quarter of the window stays
        // free for the answer: with one, a guide and a floor plan filled it, and every step began with a summary.
        let room = (fixed + 3 * self.budget.tail()).min(self.budget.context_tokens * 3 / 4);
        let limit = self.budget.limit().max(fixed + self.budget.tail()).max(room);
        // Tables and drawings take far more of the window than the rough count says, and instructions that fill it alone
        // are not made smaller here.
        let over = turn.is_over(&request, self.holds(turn)) && compaction::close_count(&request.system, &[], &request.tools) < self.holds(turn);
        if !force && !over && size <= limit {
            return None;
        }
        // On a small window the tools are most of it (13,300 of 16,384 tokens with the instructions, in a job that needed
        // files and tasks): those nobody named or used go before anything of the work does. One kind after the other and
        // no more than it takes, tasks last: "the bill is paid" names no tool, and is done with one.
        if self.budget.context_tokens <= SMALL_WINDOW {
            let had = turn.put_away;
            while turn.put_away < FIRST_TO_GO.len() {
                turn.put_away += 1;
                let fewer = self.request(core, turn);
                let now = compaction::tokens_of(&fewer.system, &fewer.messages, &fewer.tools);
                if now + TO_GO_ON <= limit.min(size) && !turn.is_over(&fewer, self.holds(turn).saturating_sub(TO_GO_ON)) {
                    return None;
                }
            }
            if had < turn.put_away {
                return self.shorten(core, turn, force);
            }
        }
        let current = turn.compaction.clone().unwrap_or(Compaction { covers: 0, summary: String::new(), pruned_before: 0 });
        // After a refusal the window is smaller than assumed: keep a tail that is a part of what was refused.
        let tail_budget = if force { self.budget.tail().min(size / 4) } else { self.budget.tail() };
        let tail = compaction::tail_start(&turn.messages, current.covers, tail_budget)?;
        let pruned = Compaction { pruned_before: current.pruned_before.max(tail), ..current.clone() };
        let pruned_view = ChatRequest { messages: with_cuts(compaction::view(&turn.messages, Some(&pruned)), &turn.cuts), ..request };
        let pruned_size = compaction::tokens_of(&pruned_view.system, &pruned_view.messages, &pruned_view.tools);
        if !force && pruned_size <= fixed + (limit - fixed) * 3 / 4 && !turn.is_over(&pruned_view, self.holds(turn)) {
            turn.compaction = Some(pruned);
            return None;
        }
        // A few lines summed up come out about as long: the question would only be refused again, later, and a model on
        // this computer would take its time to write down what was still there to read.
        if compaction::tokens_of("", &turn.messages[current.covers..tail], &[]) < WORTH_A_SUMMARY {
            return None;
        }
        turn.summarizing = Some(tail);
        let previous = (!current.summary.is_empty()).then_some(current.summary.as_str());
        Some(Step::CallModel(compaction::summary_request(&self.model_of(turn), previous, &turn.messages[current.covers..tail], &self.budget)))
    }

    /// The model wrote the summary (or failed to: then a plain list takes its place). Carry on with the real call.
    pub(super) fn on_summary(&self, turn: &mut Turn, core: &Core, tail: usize, result: Result<Completion, ProviderError>) -> Step {
        let current = turn.compaction.clone().unwrap_or(Compaction { covers: 0, summary: String::new(), pruned_before: 0 });
        let previous = (!current.summary.is_empty()).then_some(current.summary.as_str());
        let summary = match result {
            Ok(c) if !c.text.trim().is_empty() && c.tool_calls.is_empty() => c.text.trim().to_owned(),
            _ => compaction::fallback_summary(previous, &turn.messages[current.covers..tail]),
        };
        turn.compaction = Some(Compaction { covers: tail, summary, pruned_before: current.pruned_before.max(tail) });
        turn.events.push(AgentEvent::Compacted { messages: tail - current.covers });
        self.cut_to_fit(core, turn);
        self.call_model(core, turn)
    }
}
