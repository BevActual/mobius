//! A search as the person types it, read into what it asks.
use super::store::{Message, Person};

/// A search as typed: plain words (each found somewhere in the message) and the operators Gmail and Superhuman
/// take: `from:`, `to:`, `subject:`, `has:attachment`, `is:unread`/`is:read`/`is:flagged`, `before:`/`after:` a day
/// (YYYY-MM-DD). Quotes keep words together (`subject:"budget review"`). An unknown operator is searched as words.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Search {
    pub words: Vec<String>,
    pub from: Vec<String>,
    pub to: Vec<String>,
    pub subject: Vec<String>,
    pub attachment: bool,
    pub unread: Option<bool>,
    pub flagged: bool,
    pub before_ms: Option<i64>,
    pub after_ms: Option<i64>,
}

impl Search {
    pub fn read(query: &str) -> Search {
        let mut out = Search::default();
        for term in search_terms(query) {
            let lower = term.to_lowercase();
            let (key, value) = lower.split_once(':').map_or(("", lower.as_str()), |(k, v)| (k, v));
            let value = value.trim_matches('"').to_owned();
            match (key, value.as_str()) {
                ("from", v) if !v.is_empty() => out.from.push(v.to_owned()),
                ("to", v) if !v.is_empty() => out.to.push(v.to_owned()),
                ("subject", v) if !v.is_empty() => out.subject.push(v.to_owned()),
                ("has", "attachment" | "attachments" | "file" | "files") => out.attachment = true,
                ("is", "unread") => out.unread = Some(true),
                ("is", "read") => out.unread = Some(false),
                ("is", "flagged" | "starred") => out.flagged = true,
                ("before", v) if day_ms(v).is_some() => out.before_ms = day_ms(v),
                ("after", v) if day_ms(v).is_some() => out.after_ms = day_ms(v).map(|d| d + 86_400_000),
                _ => out.words.push(lower.trim_matches('"').to_owned()),
            }
        }
        out.words.retain(|w| !w.is_empty());
        out
    }

    /// Whether a message meets the operators (the plain words are matched by the caller).
    pub fn matches(&self, m: &Message) -> bool {
        let person = |p: &Person, v: &str| p.name.to_lowercase().contains(v) || p.email.to_lowercase().contains(v);
        self.from.iter().all(|v| person(&m.from, v))
            && self.to.iter().all(|v| m.to.iter().chain(m.cc.iter()).any(|p| person(p, v)))
            && self.subject.iter().all(|v| m.subject.to_lowercase().contains(v.as_str()))
            && (!self.attachment || !m.attachments.is_empty())
            && self.unread.is_none_or(|u| u != m.seen)
            && (!self.flagged || m.flagged)
            && self.before_ms.is_none_or(|t| m.date_ms < t)
            && self.after_ms.is_none_or(|t| m.date_ms >= t)
    }
}

/// A query cut into terms at spaces, keeping quoted words together (`subject:"a b"` is one term).
fn search_terms(query: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut now = String::new();
    let mut quoted = false;
    for c in query.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                now.push(c);
            }
            c if c.is_whitespace() && !quoted => {
                if !now.is_empty() {
                    out.push(std::mem::take(&mut now));
                }
            }
            c => now.push(c),
        }
    }
    if !now.is_empty() {
        out.push(now);
    }
    out
}

/// The start of a day written YYYY-MM-DD (or YYYY/MM/DD), in UTC ms.
fn day_ms(day: &str) -> Option<i64> {
    let mut parts = day.split(['-', '/']).map(|p| p.parse::<i64>().ok());
    let (y, m, d) = (parts.next()??, parts.next()??, parts.next()??);
    if parts.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Days from 1970-01-01 (Howard Hinnant's days_from_civil).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146_097 + doe - 719_468) * 86_400_000)
}
