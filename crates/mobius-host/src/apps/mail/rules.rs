//! Mail rules: the person's own "when mail like this comes, do that", run on new mail as it is mirrored and, when
//! asked, on the mail already here. They file and mark mail; they never send, forward or delete for good.
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::store::Message;

/// What a rule looks for. Every part given must match (case does not matter); a rule with none matches nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct When {
    /// In the sender's address or name: `rui@example.com`, `@example.com`, `Rui`.
    pub from: String,
    /// In any To or Cc address or name.
    pub to: String,
    /// In the subject.
    pub subject: String,
    /// In the subject or the words.
    pub words: String,
    /// Only mail from a mailing list (newsletters and the like).
    pub list: bool,
}

/// What a rule does to the mail it matches.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Then {
    /// Primary, transactions or updates.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub read: bool,
    pub flag: bool,
    pub archive: bool,
    /// To Trash (put back from there as ever), never deleted for good.
    pub trash: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    /// The person's own name for it; "Mail from …" when they gave none.
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub when: When,
    #[serde(default)]
    pub then: Then,
    /// Off rules are kept but not run.
    #[serde(default = "yes")]
    pub on: bool,
}

const fn yes() -> bool {
    true
}

pub const CATEGORIES: [&str; 3] = ["primary", "transactions", "updates"];
/// No more than this many rules, and words in a rule no longer than this.
pub const MAX_RULES: usize = 200;
const MAX_WORDS: usize = 200;

fn has(hay: &str, needle: &str) -> bool {
    needle.trim().is_empty() || hay.to_lowercase().contains(&needle.trim().to_lowercase())
}

impl When {
    pub fn is_empty(&self) -> bool {
        self.from.trim().is_empty() && self.to.trim().is_empty() && self.subject.trim().is_empty() && self.words.trim().is_empty() && !self.list
    }

    /// `text` is the message's words, where they are known (its preview, else the whole text).
    pub fn matches(&self, m: &Message, text: &str) -> bool {
        if self.is_empty() {
            return false;
        }
        let sender = format!("{} {}", m.from.name, m.from.email);
        let to: String = m.to.iter().chain(&m.cc).map(|p| format!("{} {} ", p.name, p.email)).collect();
        has(&sender, &self.from) && has(&to, &self.to) && has(&m.subject, &self.subject) && (has(&m.subject, &self.words) || has(text, &self.words)) && (!self.list || m.list)
    }
}

impl Then {
    pub fn is_empty(&self) -> bool {
        self.category.is_none() && !self.read && !self.flag && !self.archive && !self.trash
    }
}

impl Rule {
    /// A rule from what the window sent, checked: words kept short, a known category, something to look for and do.
    pub fn from_value(v: &Value, id: String) -> Result<Rule, String> {
        let mut rule: Rule = serde_json::from_value(v.clone()).or_else(|_| {
            let mut with_id = v.clone();
            if let Some(o) = with_id.as_object_mut() {
                o.insert("id".into(), Value::String(id.clone()));
            }
            serde_json::from_value(with_id)
        }).map_err(|_| "That rule could not be read.".to_owned())?;
        if rule.id.trim().is_empty() {
            rule.id = id;
        }
        for s in [&mut rule.name, &mut rule.when.from, &mut rule.when.to, &mut rule.when.subject, &mut rule.when.words] {
            *s = s.trim().chars().take(MAX_WORDS).collect();
        }
        if rule.then.category.as_deref().is_some_and(|c| !CATEGORIES.contains(&c)) {
            return Err("That is not a category.".into());
        }
        if rule.when.is_empty() {
            return Err("Say what mail the rule is for: from, to, subject or words.".into());
        }
        if rule.then.is_empty() {
            return Err("Say what the rule does: a category, mark read, flag, archive or delete.".into());
        }
        if rule.then.trash {
            rule.then.archive = false;
        }
        if rule.name.is_empty() {
            rule.name = rule.default_name();
        }
        Ok(rule)
    }

    fn default_name(&self) -> String {
        let w = &self.when;
        let what = if !w.from.is_empty() {
            format!("Mail from {}", w.from)
        } else if !w.to.is_empty() {
            format!("Mail to {}", w.to)
        } else if !w.subject.is_empty() {
            format!("Subject has “{}”", w.subject)
        } else if !w.words.is_empty() {
            format!("Mail about “{}”", w.words)
        } else {
            "Mailing lists".to_owned()
        };
        what
    }
}

/// What the rules that match a message do to it, together, in the order they are listed.
pub fn outcome<'a>(rules: impl IntoIterator<Item = &'a Rule>, m: &Message, text: &str) -> Option<Then> {
    let mut then = Then::default();
    let mut any = false;
    for r in rules.into_iter().filter(|r| r.on && r.when.matches(m, text)) {
        any = true;
        if r.then.category.is_some() {
            then.category.clone_from(&r.then.category);
        }
        then.read |= r.then.read;
        then.flag |= r.then.flag;
        then.archive |= r.then.archive;
        then.trash |= r.then.trash;
    }
    if then.trash {
        then.archive = false;
    }
    any.then_some(then)
}
