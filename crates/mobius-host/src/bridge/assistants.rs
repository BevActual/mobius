//! The assistants the person made, and the rooms and spaces they answer in.
use super::*;

impl Bridge {
    pub(super) fn bots_state(&self) -> Value {
        json!({ "bots": lock(&self.bots).all().iter().map(bots::Bot::to_json).collect::<Vec<_>>() })
    }

    pub(super) fn announce_bots(&self) {
        (self.emit)("mobius:bots-changed", self.bots_state());
        // The space's members follow, while it runs: on a thread of their own, as its server is asked several things.
        if let (Some(url), Ok(token)) = (self.homeserver.url(), self.homeserver.token()) {
            let bots: Vec<(String, String)> = lock(&self.bots).all().iter().map(|b| (b.id.clone(), b.name.clone())).collect();
            let (accounts, emit) = (Arc::clone(&self.messages), self.emit.clone());
            std::thread::spawn(move || {
                match accounts.sync_space_members(&bots, &|user, password| crate::apps::messages::homeserver::register(&url, &token, user, password)) {
                    Ok(()) => emit("mobius:messages-changed", json!({ "account": null, "channel": null })),
                    Err(error) => eprintln!("[space] the agents' membership wasn't brought up to date: {error}"),
                }
            });
        }
    }

    /// What the person wrote in an agent's room in the local space goes to that agent, in its own conversation (seen in
    /// Agents like any other); the answer comes back to the room when the turn ends.
    pub(super) fn ask_member(&self, member: &crate::apps::messages::messages::Member, text: &str) {
        let Some(request) = agent::parse_send(&json!({ "conversation": member.conversation, "text": text })) else {
            return;
        };
        self.mark_before(&member.conversation, text, "before a request from the space");
        lock(&self.space_turns).insert(member.conversation.clone(), SpaceTurn { bot: member.bot.clone(), title: None, last: String::new() });
        let agent = self.bot_for(&member.conversation);
        let result = self.agent.send_remembering(&request, agent.as_ref().map(|b| (b.instructions.as_str(), b.model.as_str())), &self.instructions());
        if result["ok"] != json!(true) {
            lock(&self.space_turns).remove(&member.conversation);
            let why = result["error"].as_str().unwrap_or("the agent isn't set up");
            let _ = self.messages.space_post(&member.bot, &format!("I couldn't start on that: {why}"));
        }
    }

    /// "@Mobius" in a Messages conversation (room_ask.rs), from this person's own Send: a turn of its own, given that
    /// conversation's recent messages as this person can read them. `about` is the asking message, answered in its
    /// thread unless it was asked in one (`thread`). Answers `{ conversation }`.
    pub(super) fn ask_in_room(&self, account: &str, room: &str, ask: &str, thread: Option<&str>, about: Option<&str>) -> Result<Value, String> {
        if !self.messages.is_matrix(account) {
            return Err("Mobius answers in Matrix conversations only.".into());
        }
        let ask = crate::apps::messages::room_ask::asks_mobius(ask).unwrap_or(ask).trim();
        if ask.is_empty() {
            return Err("Say what Mobius should do.".into());
        }
        let root = thread.or(about).ok_or("Mobius answers in a thread: say which message asked.")?;
        let history = self.messages.history(account, room, None, thread, crate::apps::messages::room_ask::CONTEXT_MESSAGES)?;
        let messages = history.as_array().cloned().unwrap_or_default();
        let asker = messages.iter().rev().find(|m| m.pointer("/author/me") == Some(&json!(true))).and_then(|m| m.pointer("/author/name")).and_then(Value::as_str).unwrap_or("the person who asked").to_owned();
        let conversation = crate::assistant::schedules::conversation_for_run(None);
        let text = crate::apps::messages::room_ask::prompt(ask, &asker, &messages);
        let request = agent::parse_send(&json!({ "conversation": conversation, "text": text })).ok_or("That can't be sent to Mobius.")?;
        self.mark_before(&conversation, ask, "before an ask from Messages");
        lock(&self.room_turns).insert(conversation.clone(), RoomTurn { account: account.to_owned(), room: room.to_owned(), thread: root.to_owned(), asker, last: String::new() });
        let result = self.agent.send_remembering(&request, None, &self.instructions());
        if result["ok"] != json!(true) {
            lock(&self.room_turns).remove(&conversation);
            return Err(result["error"].as_str().unwrap_or("Mobius isn't set up.").to_owned());
        }
        (self.emit)("mobius:agent-started", json!({ "conversation": conversation, "title": ask.chars().take(80).collect::<String>(), "bot": MAIN_ID }));
        Ok(json!({ "conversation": conversation }))
    }

    /// A turn asked for in a Messages conversation: keeps its last words; at its end, says the turn and how it ended.
    pub(super) fn follow_room(&self, conversation: &str, kind: &str, event: &Value) -> Option<(RoomTurn, String)> {
        let mut turns = lock(&self.room_turns);
        match kind {
            "message" => {
                if let (Some(turn), Some(text)) = (turns.get_mut(conversation), event["text"].as_str()) {
                    text.clone_into(&mut turn.last);
                }
                None
            }
            "done" | "failed" | "cancelled" => turns.remove(conversation).map(|t| (t, kind.to_owned())),
            _ => None,
        }
    }

    /// A turn that ended: if its answer goes to the space, it is posted there by its agent.
    pub(super) fn answer_in_space(&self, conversation: &str, kind: &str, event: &Value) {
        if kind == "message" {
            if let (Some(turn), Some(text)) = (lock(&self.space_turns).get_mut(conversation), event["text"].as_str()) {
                text.clone_into(&mut turn.last);
            }
            return;
        }
        if !matches!(kind, "done" | "failed" | "cancelled") {
            return;
        }
        let Some(turn) = lock(&self.space_turns).remove(conversation) else {
            return;
        };
        let said = match kind {
            "done" if !turn.last.trim().is_empty() => turn.last.trim().to_owned(),
            "done" => "Done.".to_owned(),
            "failed" => "That didn't work out. The details are in Agents.".to_owned(),
            _ => "Stopped.".to_owned(),
        };
        let said = match &turn.title {
            Some(title) => format!("{title}\n\n{said}"),
            None => said,
        };
        let (accounts, emit) = (Arc::clone(&self.messages), self.emit.clone());
        std::thread::spawn(move || match accounts.space_post(&turn.bot, &said) {
            Ok(()) => emit("mobius:messages-changed", json!({ "account": null, "channel": null })),
            Err(error) => eprintln!("[space] an agent's answer wasn't posted: {error}"),
        });
    }

    pub(super) fn bot_result(&self, result: Result<bots::Bot, String>) -> Value {
        match result {
            Ok(bot) => {
                self.announce_bots();
                ok(json!({ "bot": bot.to_json() }))
            }
            Err(e) => failed(e),
        }
    }

    /// Removes the bot and every conversation it had.
    pub(super) fn remove_bot(&self, id: &str) -> Value {
        if id == MAIN_ID || !bots::is_bot_id(id) {
            return failed(if id == MAIN_ID { "Mobius cannot be removed." } else { "That agent is not there any more." });
        }
        if lock(&self.bots).get(id).is_none() {
            return failed("That agent is not there any more.");
        }
        let mut removed = 0;
        let rows = self.core.call("agent.conversations", json!({}), Duration::from_secs(5)).ok();
        for row in rows.as_ref().and_then(Value::as_array).into_iter().flatten() {
            let Some(conversation) = row.get("id").and_then(Value::as_str) else { continue };
            if bots::bot_of_conversation(conversation, [id]) != id {
                continue;
            }
            let _ = self.core.call("agent.cancel", json!({ "conversation": conversation }), Duration::from_secs(5));
            if self.core.call("agent.delete", json!({ "conversation": conversation }), Duration::from_secs(5)).is_ok() {
                removed += 1;
            }
        }
        let result = lock(&self.bots).remove(id);
        match result {
            Ok(()) => {
                // What only started it goes with it.
                if self.watches.forget_bot(id) {
                    self.watches_changed();
                }
                self.announce_bots();
                ok(json!({ "removedSessions": removed }))
            }
            Err(e) => failed(e),
        }
    }

    /// The bot a conversation belongs to, for the instructions and model it should use.
    pub fn bot_for(&self, conversation: &str) -> Option<bots::Bot> {
        let b = lock(&self.bots);
        let id = bots::bot_of_conversation(conversation, b.all().iter().map(|x| x.id.as_str()));
        if id == MAIN_ID { None } else { b.get(&id).cloned() }
    }
}
