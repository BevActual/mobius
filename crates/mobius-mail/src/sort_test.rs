//! The mail sort's own test: made-up mails, each with the group a person would give it and whether it asks them something.
//! Scored through the same prompt and the same rules in code as the sort itself. Lab's Test runs it on models on this
//! computer, and `mobius-host/tests/mail_sort_eval.rs` on others. Never used to teach a model.
use crate::store::{self, Person, categorize, sort_group};
use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Debug, Clone, Deserialize)]
pub struct Sample {
    pub from: String,
    pub subject: String,
    pub text: String,
    /// Sent with the headers of bulk mail.
    pub bulk: bool,
    /// Where it ends: reply, later or archive.
    pub group: String,
    /// Whether it asks the person something.
    pub asks: bool,
}

/// What a model made of one mail. Nothing, where its answer could not be used.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Said {
    pub group: Option<&'static str>,
    pub asks: Option<bool>,
}

/// The first 54 were written before the sort's rules, the rest after: ten tuned on once, and twelve never.
pub fn samples() -> &'static [Sample] {
    static SAMPLES: LazyLock<Vec<Sample>> = LazyLock::new(|| serde_json::from_str(include_str!("sort_test.json")).unwrap_or_default());
    &SAMPLES
}

impl Sample {
    /// As the store keeps an unread message, sorted into its category the same way.
    pub fn message(&self, k: usize) -> store::Message {
        let (name, email) = match self.from.split_once('<') {
            Some((n, e)) => (n.trim().to_owned(), e.trim_end_matches('>').trim().to_owned()),
            None => (String::new(), self.from.clone()),
        };
        store::Message {
            id: format!("eval/inbox/{k}"),
            account: "eval".into(),
            mailbox: "inbox".into(),
            uid: u32::try_from(k).unwrap_or(0),
            category: categorize(&self.subject, &email, self.bulk, &self.text).to_owned(),
            from: Person { name, email },
            to: Vec::new(),
            cc: Vec::new(),
            subject: self.subject.clone(),
            date_ms: 0,
            seen: false,
            flagged: false,
            older: false,
            preview: self.text.clone(),
            attachments: Vec::new(),
            message_id: String::new(),
            references: Vec::new(),
            list: self.bulk,
            archived: false,
            trashed: false,
            later_ms: None,
            needs_reply: false,
            sorted: None,
            server_box: None,
        }
    }
}

/// The group the app would put `message` in with this answer, and whether the model says it asks something.
pub fn said(message: &store::Message, answer: &str) -> Said {
    let group = sort_group(message, answer);
    let asks = serde_json::from_str::<serde_json::Value>(answer).ok().and_then(|v| v["asks_me"].as_bool());
    Said { group, asks: group.and(asks) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_mail_has_a_group_the_sort_knows() {
        assert_eq!(samples().len(), 76);
        assert!(samples().iter().all(|s| matches!(s.group.as_str(), "reply" | "later" | "archive") && s.from.contains('@')));
    }

    #[test]
    fn an_answer_that_is_no_json_counts_as_none() {
        let m = samples()[0].message(0);
        assert_eq!(said(&m, "reply"), Said { group: None, asks: None });
        let right = said(&m, r#"{"why":"x","group":"reply","asks_me":true,"urgent":false,"sure":true}"#);
        assert_eq!(right, Said { group: Some("reply"), asks: Some(true) });
    }
}
