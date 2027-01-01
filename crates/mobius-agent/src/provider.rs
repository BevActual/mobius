//! The model provider interface. A provider turns a request into a completion, reporting text as it streams.
use std::collections::VecDeque;
use std::sync::Mutex;

use serde_json::Value;

use crate::message::{Message, ToolCall};

#[derive(Debug, Clone, PartialEq)]
pub struct ToolDef {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}

/// An answer that must be JSON following a schema (structured output). Each provider sends it the way it takes it;
/// one that cannot is asked plainly, and the answer is checked against the schema in code either way
/// ([`crate::schema::check_answer`]).
#[derive(Debug, Clone, PartialEq)]
pub struct OutputFormat {
    /// A short name for it (`mail_sort`), which some services ask for.
    pub name: String,
    /// The JSON schema: an object with every property listed in `required` and `additionalProperties: false`, which
    /// is what the strictest services (OpenAI strict mode, Claude) take.
    pub schema: Value,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ChatRequest {
    pub model: String,
    pub system: String,
    pub messages: Vec<Message>,
    pub tools: Vec<ToolDef>,
    /// How hard the model should think (`low`, `medium` or `high`), when the person chose. Models that do not reason ignore it.
    pub effort: Option<String>,
    /// The most the answer may be, in tokens, when it must be bounded (a summary). Otherwise the server decides.
    pub max_tokens: Option<u32>,
    /// The answer must follow this schema, when set.
    pub format: Option<OutputFormat>,
}

/// An `effort` that asks the model not to reason at all, for short mechanical work such as a summary. Sent only to a
/// server on this computer (llama.cpp, vLLM understand it); other providers just do not get an effort.
pub const NO_REASONING: &str = "none";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StopReason {
    EndTurn,
    ToolUse,
    Length,
    Other(String),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Completion {
    pub text: String,
    pub tool_calls: Vec<ToolCall>,
    pub stop: StopReason,
    /// What the call cost in tokens, when the server said.
    pub usage: Option<Usage>,
}

/// The tokens one model call used, as the server reported them. `cached` is the part of `input` served from the
/// server's cache (cheaper on most services). `model` and `endpoint` say who answered; the core fills them in.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Usage {
    pub model: String,
    pub endpoint: String,
    pub input: u64,
    pub output: u64,
    pub cached: u64,
    /// For a model reached through another program (Claude Code), how long that program took to start and be ready
    /// before it asked the model, in ms: part of every round's wait that is not the model's.
    pub startup_ms: Option<u64>,
    /// How long the model spent thinking before and between what it wrote, in ms, where the stream shows it.
    pub thinking_ms: Option<u64>,
}

impl Usage {
    pub fn tokens(input: u64, output: u64, cached: u64) -> Usage {
        Usage { input, output, cached: cached.min(input), ..Usage::default() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ProviderError {
    #[error("the provider answered with HTTP {status}: {message}")]
    Http { status: u16, message: String },
    #[error("the model could not be reached: {0}")]
    Network(String),
    /// Nothing answers at the model's address: the server there is off, or this computer is offline. `here` when the
    /// address is on this computer.
    #[error("{}", not_there(.model, .address, *.here))]
    NotThere { model: String, address: String, here: bool },
    /// The person's rule is on that only models on this computer are asked, and this one is elsewhere. Nothing was sent.
    #[error("{} Choose a model on this computer in Settings, Models, or turn Only this computer off there.", crate::only_here::refusal(.model))]
    OnlyHere { model: String },
    /// The person's limit for the month is reached, and this model is paid for by what it is asked. Nothing was sent.
    #[error("{} Raise the limit in Settings, Models, Usage, or choose a model on this computer.", crate::only_here::month_used(.model))]
    MonthUsed { model: String },
    #[error("the provider sent something unexpected: {0}")]
    Protocol(String),
    #[error("cancelled")]
    Cancelled,
}

fn not_there(model: &str, address: &str, here: bool) -> String {
    if here {
        format!("{model} isn't answering: nothing is running at {address} on this computer, so nothing was sent. If Mobius runs it, start it in Settings, Models, Models on this computer; if another program does, start that program. Then try again, or choose another model in Settings, Models.")
    } else {
        format!("{model} isn't answering: {address} can't be reached. Check your connection and try again, or choose another model in Settings, Models.")
    }
}

/// Why a request to the model at `url` could not be sent.
pub(crate) fn unsent(error: &ureq::Error, model: &str, url: &str) -> ProviderError {
    use std::io::ErrorKind::{ConnectionRefused, HostUnreachable, NetworkUnreachable};
    let nobody = match error {
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::Timeout(ureq::Timeout::Resolve | ureq::Timeout::Connect) => true,
        ureq::Error::Io(e) => matches!(e.kind(), ConnectionRefused | HostUnreachable | NetworkUnreachable),
        _ => false,
    };
    if !nobody {
        return ProviderError::Network(error.to_string());
    }
    let address = url.split_once("://").map_or(url, |(_, rest)| rest).split(['/', '?', '#']).next().unwrap_or(url).to_owned();
    let here = crate::only_here::is_here(url);
    ProviderError::NotThere { model: model.to_owned(), address, here }
}

/// Blocking by design: it runs on a worker thread so the core's event loop stays responsive.
/// `on_text` receives text as it streams; returning `false` asks the provider to stop (`Cancelled`).
pub trait Provider: Send + Sync {
    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError>;

    /// As `complete`, also giving each tool call as soon as the model has finished writing it, while it may still be
    /// writing more, so it can run straight away. Every call given this way is also in the completion, with the same id.
    /// A provider that cannot tell gives none early: they all come with the completion, as with `complete`.
    fn complete_with_calls(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool, on_call: &mut dyn FnMut(&ToolCall)) -> Result<Completion, ProviderError> {
        let _ = on_call;
        self.complete(request, on_text)
    }

    /// How many tokens this model holds, when its server is one that says so. Asks the server, so not for a hot path.
    fn window(&self, model: &str) -> Option<usize> {
        let _ = model;
        None
    }
}

/// A provider that replays a fixed script and records what it was asked. For tests.
pub struct ScriptedProvider {
    script: Mutex<VecDeque<Result<Completion, ProviderError>>>,
    requests: Mutex<Vec<ChatRequest>>,
}

impl ScriptedProvider {
    pub fn new(script: Vec<Result<Completion, ProviderError>>) -> Self {
        ScriptedProvider { script: Mutex::new(script.into()), requests: Mutex::new(Vec::new()) }
    }

    pub fn requests(&self) -> Vec<ChatRequest> {
        self.requests.lock().map(|r| r.clone()).unwrap_or_default()
    }
}

impl Provider for ScriptedProvider {
    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        if let Ok(mut requests) = self.requests.lock() {
            requests.push(request.clone());
        }
        let next = self.script.lock().ok().and_then(|mut s| s.pop_front());
        let result = next.unwrap_or_else(|| Err(ProviderError::Protocol("the script has no more replies".to_owned())));
        if let Ok(completion) = &result
            && !completion.text.is_empty()
            && !on_text(&completion.text)
        {
            return Err(ProviderError::Cancelled);
        }
        result
    }
}
