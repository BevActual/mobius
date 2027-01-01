//! "Only this computer": the person's rule that no model elsewhere is asked anything. It is held here, around the
//! providers themselves, so whoever asks (a chat, a step check, a summary, a small question) meets the same answer, and
//! nothing that picks a model can go past it.
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::message::ToolCall;
use crate::provider::{ChatRequest, Completion, Provider, ProviderError};

/// Whether this address is on this computer. Another computer on the same network is not, and neither is anything that
/// cannot be read as an address (a plan's own app, such as `claude-code://subscription`, asks its service online).
#[must_use]
pub fn is_here(url: &str) -> bool {
    let Some((scheme, rest)) = url.trim().split_once("://") else { return false };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }
    let authority = rest.split(['/', '?', '#', '\\']).next().unwrap_or("");
    if authority.contains('@') {
        return false;
    }
    let host = match authority.strip_prefix('[') {
        Some(v6) => match v6.split_once(']') {
            Some((host, port)) if port.is_empty() || port.starts_with(':') => host,
            _ => return false,
        },
        None => authority.split(':').next().unwrap_or(""),
    };
    host.eq_ignore_ascii_case("localhost") || host.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// A model that a server on this computer passes on to its maker's own: Ollama names those `…:cloud` or `…-cloud`.
#[must_use]
pub fn is_passed_on(model: &str) -> bool {
    let name = model.trim().to_ascii_lowercase();
    name.ends_with(":cloud") || name.ends_with("-cloud")
}

/// Whether this address is a service that is paid for by what is asked: not one on this computer, not one on the
/// person's own network, and not a plan (`claude-code://subscription`), which costs the same however much it answers.
#[must_use]
pub fn is_paid(url: &str) -> bool {
    let Some((scheme, rest)) = url.trim().split_once("://") else { return false };
    if is_here(url) || !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https")) {
        return false;
    }
    let authority = rest.split(['/', '?', '#', '\\']).next().unwrap_or("").rsplit('@').next().unwrap_or("");
    let host = authority.strip_prefix('[').map_or_else(|| authority.split(':').next().unwrap_or(""), |v6| v6.split(']').next().unwrap_or(""));
    !is_own_network(host)
}

/// Whether a host is another computer on the person's own network.
#[must_use]
pub fn is_own_network(host: &str) -> bool {
    use std::net::IpAddr;
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_private() || ip.is_link_local(),
        Ok(IpAddr::V6(ip)) => ip.is_unique_local() || ip.is_unicast_link_local(),
        // A name with no dot, or one of the endings home and office networks use.
        Err(_) => !host.contains('.') || [".local", ".lan", ".home.arpa", ".internal"].iter().any(|end| host.to_ascii_lowercase().ends_with(end)),
    }
}

/// What is said wherever something that is paid for was not asked, as the month's limit is reached.
#[must_use]
pub fn month_used(who: &str) -> String {
    format!("This month's spending limit is reached, so {who} was not asked and nothing was sent.")
}

/// What is said wherever something elsewhere was not asked.
#[must_use]
pub fn refusal(who: &str) -> String {
    format!("Only this computer is on, so {who} was not asked and nothing was sent.")
}

/// A provider under the rule. While it is on, one elsewhere is never asked; one that was answering as it was turned on
/// is stopped.
pub struct Kept {
    /// None when it was set up with the rule on: a model elsewhere is not even connected to then.
    inner: Option<Arc<dyn Provider>>,
    here: bool,
    on: Arc<AtomicBool>,
    paid: bool,
    /// The person's limit for the month is reached: one that is paid for is not asked again. What it is writing is let
    /// finish, as that is paid for already.
    used: Arc<AtomicBool>,
}

impl Kept {
    #[must_use]
    pub fn new(inner: Option<Arc<dyn Provider>>, address: &str, on: Arc<AtomicBool>) -> Kept {
        Kept { inner, here: is_here(address), on, paid: is_paid(address), used: Arc::default() }
    }

    /// The same provider, which is also not asked once `used` says the month's limit is reached.
    #[must_use]
    pub fn until(self, used: Arc<AtomicBool>) -> Kept {
        Kept { used, ..self }
    }

    fn may_ask(&self, model: &str) -> bool {
        !self.on.load(Ordering::SeqCst) || (self.here && !is_passed_on(model))
    }
}

impl Provider for Kept {
    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        self.complete_with_calls(request, on_text, &mut |_| {})
    }

    fn complete_with_calls(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool, on_call: &mut dyn FnMut(&ToolCall)) -> Result<Completion, ProviderError> {
        let refused = || ProviderError::OnlyHere { model: request.model.clone() };
        let Some(inner) = self.inner.as_ref().filter(|_| self.may_ask(&request.model)) else { return Err(refused()) };
        if self.paid && self.used.load(Ordering::SeqCst) {
            return Err(ProviderError::MonthUsed { model: request.model.clone() });
        }
        let done = inner.complete_with_calls(request, &mut |text| self.may_ask(&request.model) && on_text(text), on_call);
        if matches!(done, Err(ProviderError::Cancelled)) && !self.may_ask(&request.model) { Err(refused()) } else { done }
    }

    fn window(&self, model: &str) -> Option<usize> {
        self.inner.as_ref().filter(|_| self.may_ask(model))?.window(model)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::provider::{ScriptedProvider, StopReason};

    fn answer(text: &str) -> Result<Completion, ProviderError> {
        Ok(Completion { text: text.into(), tool_calls: Vec::new(), stop: StopReason::EndTurn, usage: None })
    }

    #[test]
    fn only_this_computers_own_addresses_are_here() {
        for yes in ["http://127.0.0.1:8080/v1", "http://localhost:11434/v1", "https://LOCALHOST", "http://[::1]:9/v1", " http://127.8.0.1 "] {
            assert!(is_here(yes), "{yes}");
        }
        for no in [
            "https://api.openai.com/v1", "http://192.168.1.20:11434/v1", "http://10.0.0.2", "http://0.0.0.0:1", "http://mypc.local", "http://localhost.evil.test/v1", "http://127.0.0.1.evil.test",
            "http://localhost@evil.test", "http://127.0.0.1:80@evil.test/", "http://[::1]evil.test", "http://evil.test\\@127.0.0.1", "claude-code://subscription", "chatgpt://subscription", "copilot://subscription", "antigravity://subscription", "localhost:80", "",
        ] {
            assert!(!is_here(no), "{no}");
        }
        assert!(is_passed_on("gpt-oss:120b-cloud") && is_passed_on("glm-4.6:cloud") && !is_passed_on("qwen3.5-9b"));
    }

    #[test]
    fn only_a_service_paid_by_what_is_asked_is_paid() {
        for yes in ["https://api.openai.com/v1", "https://openrouter.ai/api/v1", "http://8.8.8.8/v1", "https://key@api.example.com:443/v1"] {
            assert!(is_paid(yes), "{yes}");
        }
        for no in ["http://127.0.0.1:8080/v1", "http://localhost:1/v1", "http://192.168.1.20:11434/v1", "http://[fd00::2]:80/v1", "http://mypc:8000", "http://studio.local/v1", "claude-code://subscription", "chatgpt://subscription", ""] {
            assert!(!is_paid(no), "{no}");
        }
    }

    #[test]
    fn with_the_month_used_one_that_is_paid_for_is_not_asked_and_others_are() {
        let used = Arc::new(AtomicBool::new(true));
        let ask = ChatRequest { model: "big".into(), ..ChatRequest::default() };
        let at = |address: &str| {
            let asked = Arc::new(ScriptedProvider::new(vec![answer("one"), answer("two")]));
            (Kept::new(Some(asked.clone()), address, Arc::default()).until(used.clone()), asked)
        };
        let (paid, asked) = at("https://api.example.com/v1");
        let refused = paid.complete(&ask, &mut |_| true).unwrap_err();
        assert!(refused.to_string().contains("spending limit is reached") && refused.to_string().contains("Usage"), "{refused}");
        assert!(asked.requests().is_empty());
        for free in ["claude-code://subscription", "http://192.168.1.4:8000/v1", "http://127.0.0.1:1/v1"] {
            assert!(at(free).0.complete(&ask, &mut |_| true).is_ok(), "{free}");
        }
        used.store(false, Ordering::SeqCst);
        assert!(paid.complete(&ask, &mut |_| true).is_ok());
    }

    #[test]
    fn with_the_rule_on_a_model_elsewhere_is_never_asked() {
        let on = Arc::new(AtomicBool::new(false));
        let away = Arc::new(ScriptedProvider::new(vec![answer("one"), answer("two")]));
        let kept = Kept::new(Some(away.clone()), "https://api.example.com/v1", on.clone());
        let ask = ChatRequest { model: "big".into(), ..ChatRequest::default() };
        assert_eq!(kept.complete(&ask, &mut |_| true).unwrap().text, "one");
        on.store(true, Ordering::SeqCst);
        let refused = kept.complete(&ask, &mut |_| true).unwrap_err();
        assert_eq!(refused, ProviderError::OnlyHere { model: "big".into() });
        assert!(refused.to_string().contains("nothing was sent"), "{refused}");
        assert_eq!(away.requests().len(), 1);
    }

    #[test]
    fn one_here_is_asked_unless_it_passes_the_question_on() {
        let on = Arc::new(AtomicBool::new(true));
        let here = Arc::new(ScriptedProvider::new(vec![answer("hello")]));
        let kept = Kept::new(Some(here.clone()), "http://127.0.0.1:11434/v1", on);
        assert!(kept.complete(&ChatRequest { model: "glm-4.6:cloud".into(), ..ChatRequest::default() }, &mut |_| true).is_err());
        assert!(here.requests().is_empty());
        assert_eq!(kept.complete(&ChatRequest { model: "qwen".into(), ..ChatRequest::default() }, &mut |_| true).unwrap().text, "hello");
    }

    #[test]
    fn turned_on_while_one_elsewhere_answers_it_is_stopped() {
        let on = Arc::new(AtomicBool::new(false));
        struct TurnsOn(Arc<AtomicBool>);
        impl Provider for TurnsOn {
            fn complete(&self, _: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
                assert!(on_text("first"));
                self.0.store(true, Ordering::SeqCst);
                if on_text("second") { answer("both") } else { Err(ProviderError::Cancelled) }
            }
        }
        let kept = Kept::new(Some(Arc::new(TurnsOn(on.clone()))), "https://api.example.com/v1", on);
        let mut seen = String::new();
        let done = kept.complete(&ChatRequest::default(), &mut |t| { seen.push_str(t); true });
        assert!(matches!(done, Err(ProviderError::OnlyHere { .. })));
        assert_eq!(seen, "first");
    }
}
