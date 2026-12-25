//! Calendar invitations in mail (iCalendar iTIP, RFC 5546): a `text/calendar` part with `METHOD:REQUEST` shows as an
//! invitation with Accept, Maybe and Decline, as Gmail and Superhuman show it; `METHOD:CANCEL` says it was called off.
//! Answering, on the person's own press, sends the organizer a `METHOD:REPLY` with the person's answer and puts the
//! event in their calendar (or takes it out on Decline).

use mail_parser::{Message, MimeHeaders};
use mobius_workspace::calendar::{self, Event, Person};
use serde_json::{Value, json};

/// An invitation's iCalendar text and what it asks (`request` or `cancel`), if the email carries one.
pub fn ics_of(m: &Message) -> Option<(String, String)> {
    let part = m.parts.iter().find(|p| p.is_content_type("text", "calendar") || p.attachment_name().is_some_and(|n| n.to_ascii_lowercase().ends_with(".ics")))?;
    let text = String::from_utf8_lossy(part.contents()).into_owned();
    if text.len() > 512 * 1024 {
        return None;
    }
    let method = text.lines().find_map(|l| l.trim().strip_prefix("METHOD:").or_else(|| l.trim().strip_prefix("method:")).map(|m| m.trim().to_ascii_lowercase()))?;
    matches!(method.as_str(), "request" | "cancel").then_some((text, method))
}

/// The one event an invitation is about.
pub fn event_of(ics: &str) -> Option<Event> {
    calendar::parse(ics).0.into_iter().next()
}

/// What the window shows of an invitation, with the person's own answer if the file has one for `me`.
pub fn shown(method: &str, e: &Event, me: &str) -> Value {
    let mine = e.attendees.iter().find(|a| a.email.eq_ignore_ascii_case(me)).map(|a| a.status.clone()).filter(|s| s != "needs-action");
    json!({
        "method": method, "uid": e.uid, "title": e.title, "start": e.start.show(), "end": e.end.show(),
        "location": e.location,
        "organizer": e.organizer.as_ref().map(|o| json!({ "name": o.name, "email": o.email })),
        "others": e.attendees.iter().filter(|a| !a.email.eq_ignore_ascii_case(me)).count(),
        "answer": mine,
    })
}

/// The event with `me` answering `status` (accepted, tentative, declined): as it goes in the person's calendar.
pub fn answered(e: &Event, me: &str, name: &str, status: &str) -> Event {
    let mut out = e.clone();
    match out.attendees.iter_mut().find(|a| a.email.eq_ignore_ascii_case(me)) {
        Some(a) => a.status = status.to_owned(),
        None => out.attendees.push(Person { name: name.to_owned(), email: me.to_owned(), status: status.to_owned(), params: Vec::new() }),
    }
    out
}

/// The `METHOD:REPLY` sent to the organizer: the event's identity and times, and only the person's own answer.
pub fn reply_ics(e: &Event, me: &str, name: &str, status: &str) -> String {
    let mine = answered(e, me, name, status).attendees.into_iter().filter(|a| a.email.eq_ignore_ascii_case(me)).map(|mut a| {
        a.params.retain(|(k, _)| k != "RSVP");
        a
    });
    let reply = Event {
        attendees: mine.collect(),
        notes: String::new(),
        // Its SEQUENCE (and RECURRENCE-ID) say which version of the invitation this answers.
        extra: e.extra.iter().filter(|l| { let u = l.to_ascii_uppercase(); u.starts_with("SEQUENCE") || u.starts_with("RECURRENCE-ID") }).cloned().collect(),
        ..e.clone()
    };
    calendar::write("", &[reply], &["METHOD:REPLY".to_owned(), "X-WR-CALNAME:".to_owned()])
        .split("\r\n")
        .filter(|l| !l.starts_with("X-WR-CALNAME"))
        .collect::<Vec<_>>()
        .join("\r\n")
}

/// The subject word for an answer, as calendar apps write it.
pub fn word(status: &str) -> &'static str {
    match status {
        "accepted" => "Accepted",
        "tentative" => "Maybe",
        _ => "Declined",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub const INVITE: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:plan-42@example.com\r\nSEQUENCE:1\r\nDTSTART:20261112T140000\r\nDTEND:20261112T150000\r\nSUMMARY:Planning\r\nLOCATION:Room 2\r\nORGANIZER;CN=Rui Almeida:mailto:rui@example.com\r\nATTENDEE;CN=Ana;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:ana@example.com\r\nATTENDEE;CN=Lee;PARTSTAT=ACCEPTED:mailto:lee@example.com\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

    #[test]
    fn an_invitation_is_read_and_answered_with_only_the_persons_own_answer() {
        let e = event_of(INVITE).unwrap();
        let s = shown("request", &e, "ANA@example.com");
        assert_eq!(s["title"], "Planning");
        assert_eq!(s["start"], "2026-11-12T14:00");
        assert_eq!(s["organizer"]["email"], "rui@example.com");
        assert_eq!(s["others"], 1);
        assert_eq!(s["answer"], Value::Null);
        let reply = reply_ics(&e, "ana@example.com", "Ana", "accepted");
        assert!(reply.contains("METHOD:REPLY"));
        assert!(reply.contains("UID:plan-42@example.com"));
        assert!(reply.contains("SEQUENCE:1"));
        assert!(reply.contains("PARTSTAT=ACCEPTED") && reply.contains("mailto:ana@example.com"));
        assert!(!reply.contains("lee@example.com"), "only the person's own answer");
        assert!(!reply.contains("X-WR-CALNAME") && !reply.contains("RSVP"));
        let mine = answered(&e, "ana@example.com", "Ana", "tentative");
        assert_eq!(shown("request", &mine, "ana@example.com")["answer"], "tentative");
    }
}
