//! Many small questions to the model at once: what an app asks, and what comes back. The host puts them to the core
//! (`assistant/ask_each.rs`).
use serde_json::Value;

/// Every question's answer, by id, in the order asked.
pub type Answers = Vec<(String, Result<String, String>)>;

/// One question.
#[derive(Debug, Clone)]
pub struct Ask {
    /// The tool's own name for it (a message id), at most 64 characters.
    pub id: String,
    pub prompt: String,
}

/// What a job asks with.
#[derive(Debug, Clone, Default)]
pub struct Job {
    pub conversation: String,
    pub system: String,
    pub asks: Vec<Ask>,
    /// The most each answer may be, in tokens (the core's default is 400).
    pub max_tokens: Option<u32>,
    /// How many run at once (the core's default is 6, at most 24).
    pub at_once: Option<usize>,
    /// Ask the chat model instead of the quick one: for writing that must meet the chat model's bar (drafts), where
    /// the quick model is for sorting and short answers.
    pub chat: bool,
    /// Each answer must be JSON following this schema (a name and the schema): see the core's `agent.ask_each`.
    pub format: Option<(String, Value)>,
    /// Ask this model and no other (`AgentService::model_params`), in place of the quick and chat models.
    pub only: Option<Value>,
}
