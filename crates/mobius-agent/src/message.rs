use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ToolCall {
    pub id: String,
    /// The tool's name as registered in the core, for example `browser.open`.
    pub name: String,
    #[ts(type = "unknown")]
    pub arguments: Value,
}

/// A model that answered in the place of the one chosen for the chat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct StoodIn {
    pub model: String,
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "role", rename_all = "snake_case")]
#[ts(export)]
pub enum Message {
    User {
        text: String,
        /// Pictures the person attached, as `data:` URLs (PNG, JPEG, WebP or GIF), for models that read pictures.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        #[ts(as = "Option<Vec<String>>", optional)]
        images: Vec<String>,
        /// When the person sent it, in milliseconds since 1970: the window shows a time above a group of messages.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(type = "number", optional)]
        at_ms: Option<u64>,
        /// The model that answered it in the chat model's place, and why, so the chat still says so when it is opened again.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        stood_in: Option<StoodIn>,
    },
    Assistant { text: String, tool_calls: Vec<ToolCall> },
    /// The result of one tool call. Every call in an assistant message gets exactly one of these.
    Tool { call_id: String, name: String, content: String, is_error: bool },
}

impl Message {
    /// A message from the person with no pictures.
    pub fn user(text: impl Into<String>) -> Message {
        Message::User { text: text.into(), images: Vec::new(), at_ms: None, stood_in: None }
    }
}
