//! OpenAI-compatible chat completions with streaming. Works with any server that speaks `/v1/chat/completions`
//! (hosted providers, llama.cpp, Unsloth Studio, and so on).
use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::message::{Message, ToolCall};
use std::io::Read;
use std::time::Duration;

use crate::provider::{ChatRequest, Completion, Provider, ProviderError, StopReason, unsent};
use crate::sse::SseParser;

/// Tool names contain dots (`browser.open`); the wire format allows only letters, digits, `_` and `-`.
/// Our names never contain `-`, so this is reversible.
pub fn to_wire_name(name: &str) -> String {
    name.replace('.', "-")
}

pub fn from_wire_name(name: &str) -> String {
    name.replace('-', ".")
}

/// A call's arguments as they go back to the model. What it wrote wrongly (text that is no JSON) goes as no arguments:
/// some models' templates take nothing but an object, and the server then refuses the whole conversation. The error the
/// call was answered with says what was wrong.
fn readable(arguments: &Value) -> String {
    if arguments.is_object() { arguments.to_string() } else { "{}".to_owned() }
}

pub fn build_request_body(request: &ChatRequest) -> Value {
    let mut messages = Vec::new();
    if !request.system.is_empty() {
        messages.push(json!({ "role": "system", "content": request.system }));
    }
    for message in &request.messages {
        messages.push(match message {
            Message::User { text, images, .. } if images.is_empty() => json!({ "role": "user", "content": text }),
            // Pictures go as content parts after the words, for models that read them.
            Message::User { text, images, .. } => {
                let mut parts = vec![json!({ "type": "text", "text": text })];
                parts.extend(images.iter().map(|url| json!({ "type": "image_url", "image_url": { "url": url } })));
                json!({ "role": "user", "content": parts })
            }
            Message::Assistant { text, tool_calls } if tool_calls.is_empty() => json!({ "role": "assistant", "content": text }),
            Message::Assistant { text, tool_calls } => json!({
                "role": "assistant",
                "content": if text.is_empty() { Value::Null } else { Value::String(text.clone()) },
                "tool_calls": tool_calls.iter().map(|call| json!({
                    "id": call.id,
                    "type": "function",
                    "function": { "name": to_wire_name(&call.name), "arguments": readable(&call.arguments) },
                })).collect::<Vec<_>>(),
            }),
            Message::Tool { call_id, content, is_error, .. } => json!({
                "role": "tool",
                "tool_call_id": call_id,
                "content": if *is_error { format!("error: {content}") } else { content.clone() },
            }),
        });
    }
    // Asks for the token count in a last chunk, for Settings, Usage. Servers that do not know it leave it out.
    let mut body = json!({ "model": request.model, "messages": messages, "stream": true, "stream_options": { "include_usage": true } });
    if let Some(effort) = request.effort.as_deref().filter(|e| *e != crate::provider::NO_REASONING) {
        body["reasoning_effort"] = json!(effort);
    }
    if let Some(max) = request.max_tokens {
        body["max_tokens"] = json!(max);
    }
    if !request.tools.is_empty() {
        body["tools"] = request
            .tools
            .iter()
            .map(|tool| json!({ "type": "function", "function": { "name": to_wire_name(&tool.name), "description": tool.description, "parameters": tool.input_schema } }))
            .collect::<Vec<_>>()
            .into();
    }
    body
}

/// The body for a server on this computer (`local`) or elsewhere. Local servers (llama.cpp, vLLM) can be told not to
/// reason through their chat template; a provider elsewhere might refuse a field it does not know.
///
/// A local model does not reason unless an effort was chosen. llama.cpp has a model that can reason do so when it is
/// told nothing. On the PC (31 December) Qwen3.5 9B got the harder everyday tasks about as often right without it
/// (110 of 120, with it 34 of 36), in half the time, and with it sometimes ended with no answer at all. Working the
/// computer it had thought for eight minutes before its first step in a game. Harder questions were not compared.
pub fn body_for(request: &ChatRequest, local: bool) -> Value {
    let mut body = build_request_body(request);
    if local && request.effort.as_deref().is_none_or(|e| e == crate::provider::NO_REASONING) {
        body["chat_template_kwargs"] = json!({ "enable_thinking": false });
    }
    body
}

fn protocol(message: impl Into<String>) -> ProviderError {
    ProviderError::Protocol(message.into())
}

/// Assembles a streamed response, one decoded chunk at a time.
#[derive(Default)]
pub struct StreamAccumulator {
    text: String,
    calls: BTreeMap<u64, PartialCall>,
    finish_reason: Option<String>,
    usage: Option<crate::provider::Usage>,
}

#[derive(Default)]
struct PartialCall {
    id: String,
    name: String,
    arguments: String,
}

impl StreamAccumulator {
    pub fn new() -> Self {
        StreamAccumulator::default()
    }

    /// Feed one decoded chunk. Returns the text it added, if any.
    pub fn feed(&mut self, chunk: &Value) -> Result<Option<String>, ProviderError> {
        let chunk = chunk.as_object().ok_or_else(|| protocol("a stream chunk was not an object"))?;
        if let Some(error) = chunk.get("error") {
            let message = error.get("message").and_then(Value::as_str).map_or_else(|| error.to_string(), str::to_owned);
            return Err(protocol(format!("the provider reported an error: {}", message.chars().take(300).collect::<String>())));
        }
        // Sent once, usually in a last chunk with no choices (`stream_options.include_usage`).
        if let Some(usage) = chunk.get("usage").filter(|u| u.is_object()) {
            let n = |p: &str| usage.pointer(p).and_then(Value::as_u64).unwrap_or(0);
            self.usage = Some(crate::provider::Usage::tokens(n("/prompt_tokens"), n("/completion_tokens"), n("/prompt_tokens_details/cached_tokens")));
        }
        let choices = match chunk.get("choices") {
            None | Some(Value::Null) => return Ok(None),
            Some(Value::Array(choices)) => choices,
            Some(_) => return Err(protocol("choices was not a list")),
        };
        let Some(choice) = choices.first() else { return Ok(None) };
        let choice = choice.as_object().ok_or_else(|| protocol("a choice was not an object"))?;
        if let Some(reason) = choice.get("finish_reason").and_then(Value::as_str) {
            self.finish_reason = Some(reason.to_owned());
        }
        let delta = match choice.get("delta") {
            None | Some(Value::Null) => return Ok(None),
            Some(Value::Object(delta)) => delta,
            Some(_) => return Err(protocol("delta was not an object")),
        };
        let mut added = None;
        match delta.get("content") {
            None | Some(Value::Null) => {}
            Some(Value::String(text)) => {
                if !text.is_empty() {
                    self.text.push_str(text);
                    added = Some(text.clone());
                }
            }
            Some(_) => return Err(protocol("content was not text")),
        }
        match delta.get("tool_calls") {
            None | Some(Value::Null) => {}
            Some(Value::Array(calls)) => {
                for (position, call) in calls.iter().enumerate() {
                    let call = call.as_object().ok_or_else(|| protocol("a tool call was not an object"))?;
                    let index = match call.get("index") {
                        None | Some(Value::Null) => position as u64,
                        Some(value) => value.as_u64().ok_or_else(|| protocol("a tool call index was not a number"))?,
                    };
                    let partial = self.calls.entry(index).or_default();
                    if let Some(id) = call.get("id").and_then(Value::as_str).filter(|id| !id.is_empty()) {
                        partial.id = id.to_owned();
                    }
                    if let Some(function) = call.get("function").and_then(Value::as_object) {
                        if let Some(name) = function.get("name").and_then(Value::as_str).filter(|n| !n.is_empty())
                            && partial.name.is_empty()
                        {
                            partial.name = name.to_owned();
                        }
                        if let Some(arguments) = function.get("arguments").and_then(Value::as_str) {
                            partial.arguments.push_str(arguments);
                        }
                    }
                }
            }
            Some(_) => return Err(protocol("tool_calls was not a list")),
        }
        Ok(added)
    }

    /// Nothing at all has been received: no text, no tool calls, no finish reason.
    pub fn is_empty(&self) -> bool {
        self.text.is_empty() && self.calls.is_empty() && self.finish_reason.is_none()
    }

    pub fn finish(self) -> Completion {
        let mut seen = std::collections::HashSet::new();
        let tool_calls: Vec<ToolCall> = self
            .calls
            .into_iter()
            .map(|(index, partial)| {
                let arguments = if partial.arguments.trim().is_empty() {
                    json!({})
                } else {
                    // Not valid JSON is kept as a string; the engine reports that to the model so it can retry.
                    serde_json::from_str(&partial.arguments).unwrap_or(Value::String(partial.arguments))
                };
                let mut id = if partial.id.is_empty() { format!("call_{index}") } else { partial.id };
                while !seen.insert(id.clone()) {
                    id = format!("{id}-{index}");
                }
                ToolCall { id, name: from_wire_name(&partial.name), arguments }
            })
            .collect();
        let stop = match self.finish_reason.as_deref() {
            Some("stop") | None if tool_calls.is_empty() => StopReason::EndTurn,
            Some("stop") | None | Some("tool_calls") | Some("function_call") => StopReason::ToolUse,
            Some("length") => StopReason::Length,
            Some(other) => StopReason::Other(other.to_owned()),
        };
        Completion { text: self.text, tool_calls, stop, usage: self.usage }
    }
}

const DEFAULT_MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
const MAX_ERROR_MESSAGE_CHARS: usize = 300;

/// A provider for any server that speaks OpenAI-style `/chat/completions`.
pub struct OpenAiProvider {
    base_url: String,
    api_key: Option<String>,
    agent: ureq::Agent,
    max_response_bytes: usize,
    /// The server runs on this computer.
    local: bool,
}

impl std::fmt::Debug for OpenAiProvider {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OpenAiProvider").field("base_url", &self.base_url).field("api_key", &self.api_key.as_ref().map(|_| "<hidden>")).finish()
    }
}

/// Where the connection goes, for deciding whether a key may travel there.
/// Whether the server is on this computer. Returns an error for an address Mobius will not use.
pub(crate) fn check_base_url(url: &str, has_key: bool) -> Result<bool, String> {
    let (scheme, rest) = url.split_once("://").ok_or("the URL needs a scheme such as https://")?;
    let secure = match scheme.to_ascii_lowercase().as_str() {
        "https" => true,
        "http" => false,
        other => return Err(format!("unsupported URL scheme: {other}")),
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() {
        return Err("the URL has no host".to_owned());
    }
    if authority.contains('@') {
        return Err("put the key in the key field, not in the URL".to_owned());
    }
    let host = if let Some(stripped) = authority.strip_prefix('[') {
        stripped.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    };
    if host.is_empty() {
        return Err("the URL has no host".to_owned());
    }
    let loopback = host.eq_ignore_ascii_case("localhost") || host == "::1" || host.parse::<std::net::Ipv4Addr>().is_ok_and(|ip| ip.is_loopback());
    if has_key && !secure && !loopback {
        return Err("refusing to send a key over plain http to another machine; use https".to_owned());
    }
    Ok(loopback)
}

impl OpenAiProvider {
    /// `base_url` is the API root, for example `https://api.openai.com/v1` or `http://127.0.0.1:8888/v1`.
    pub fn new(base_url: &str, api_key: Option<String>) -> Result<Self, String> {
        let api_key = api_key.filter(|k| !k.is_empty());
        let base_url = base_url.trim().trim_end_matches('/').to_owned();
        let local = check_base_url(&base_url, api_key.is_some())?;
        let mut config = ureq::Agent::config_builder()
            .max_redirects(0)
            .max_redirects_will_error(false)
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(10)))
            .timeout_global(Some(Duration::from_secs(20 * 60)));
        if local {
            // A proxy set for the internet would be sent what is meant for this computer.
            config = config.proxy(None);
        }
        let agent: ureq::Agent = config.build().into();
        Ok(OpenAiProvider { base_url, api_key, agent, max_response_bytes: DEFAULT_MAX_RESPONSE_BYTES, local })
    }

    pub fn with_max_response_bytes(mut self, limit: usize) -> Self {
        self.max_response_bytes = limit;
        self
    }
}

/// How long a server on this computer has to say how much its model holds.
const WINDOW_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_WINDOW_REPLY: u64 = 4 * 1024 * 1024;

/// Where a server says how much the loaded model holds, below its root, and what it says there: llama.cpp's
/// `llama-server`, vLLM, and Ollama. Never the size the model was trained for: a server often loads it smaller.
fn window_in(path: &str, reply: &Value, model: &str) -> Option<usize> {
    let of_model = |list: &str, id: &str, size: &str| reply.get(list)?.as_array()?.iter().find(|m| m.get(id).and_then(Value::as_str) == Some(model))?.get(size)?.as_u64();
    let tokens = match path {
        "/props" => reply.pointer("/default_generation_settings/n_ctx")?.as_u64(),
        "/v1/models" => of_model("data", "id", "max_model_len"),
        "/api/ps" => of_model("models", "name", "context_length"),
        _ => None,
    }?;
    usize::try_from(tokens).ok().filter(|n| *n > 0)
}

fn error_message(body: &[u8]) -> String {
    let text = String::from_utf8_lossy(body);
    let message = serde_json::from_str::<Value>(&text)
        .ok()
        .and_then(|v| v.pointer("/error/message").and_then(Value::as_str).map(str::to_owned).or_else(|| v.get("error").and_then(Value::as_str).map(str::to_owned)))
        .unwrap_or_else(|| text.trim().to_owned());
    message.chars().take(MAX_ERROR_MESSAGE_CHARS).collect()
}

/// A non-streaming reply, rewritten as the one chunk a stream would have produced.
fn chunk_from_full_reply(reply: &Value) -> Result<Value, ProviderError> {
    let choice = reply.pointer("/choices/0").ok_or_else(|| protocol("the reply had no choices"))?;
    let message = choice.get("message").ok_or_else(|| protocol("the reply had no message"))?;
    let mut delta = serde_json::Map::new();
    if let Some(content) = message.get("content") {
        delta.insert("content".to_owned(), content.clone());
    }
    if let Some(Value::Array(calls)) = message.get("tool_calls") {
        let calls: Vec<Value> = calls.iter().enumerate().map(|(i, call)| {
            let mut call = call.clone();
            call["index"] = json!(i);
            call
        }).collect();
        delta.insert("tool_calls".to_owned(), Value::Array(calls));
    }
    let mut chunk = json!({ "choices": [{ "delta": delta, "finish_reason": choice.get("finish_reason").cloned().unwrap_or(Value::Null) }] });
    if let Some(usage) = reply.get("usage") {
        chunk["usage"] = usage.clone();
    }
    Ok(chunk)
}

/// Asks for an answer that follows the request's schema, the way a server of this address takes it. OpenRouter is
/// told to use only routes that can (`require_parameters`). Anthropic's OpenAI-style endpoint is left plain: the answer
/// is checked in code instead ([`crate::schema`]).
pub fn add_format(body: &mut Value, request: &ChatRequest, base_url: &str) {
    let Some(format) = &request.format else { return };
    let host = base_url.split("://").nth(1).unwrap_or(base_url).split(['/', ':']).next().unwrap_or("").to_ascii_lowercase();
    if host == "api.anthropic.com" {
        return;
    }
    body["response_format"] = json!({ "type": "json_schema", "json_schema": { "name": format.name, "schema": format.schema, "strict": true } });
    if host == "openrouter.ai" || host.ends_with(".openrouter.ai") {
        body["provider"] = json!({ "require_parameters": true });
    }
}

impl Provider for OpenAiProvider {
    /// Only a server on this computer is asked: it can be loaded with any size, and some (Ollama) cut a longer
    /// request short without a word. Ask after a reply, when the model is surely loaded.
    fn window(&self, model: &str) -> Option<usize> {
        if !self.local {
            return None;
        }
        let root = self.base_url.strip_suffix("/v1").unwrap_or(&self.base_url);
        ["/props", "/v1/models", "/api/ps"].into_iter().find_map(|path| {
            let mut request = self.agent.get(format!("{root}{path}")).config().timeout_global(Some(WINDOW_TIMEOUT)).build();
            if let Some(key) = &self.api_key {
                request = request.header("Authorization", format!("Bearer {key}"));
            }
            let mut response = request.call().ok().filter(|r| r.status().is_success())?;
            let text = response.body_mut().with_config().limit(MAX_WINDOW_REPLY).read_to_string().ok()?;
            window_in(path, &serde_json::from_str(&text).ok()?, model)
        })
    }

    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        let mut body = body_for(request, self.local);
        add_format(&mut body, request, &self.base_url);
        match self.complete_body(&body, on_text) {
            // A server that does not take an answer format is asked plainly; the answer is still checked in code.
            Err(ProviderError::Http { status: 400 | 404 | 422, message }) if body.get("response_format").is_some() && message.to_ascii_lowercase().contains("response_format") => {
                let mut plain = body;
                if let Some(o) = plain.as_object_mut() {
                    o.remove("response_format");
                    o.remove("provider");
                }
                self.complete_body(&plain, on_text)
            }
            // So is one that does not know how to be told not to reason.
            Err(ProviderError::Http { status: 400 | 422, message }) if body.get("chat_template_kwargs").is_some() && ["chat_template_kwargs", "enable_thinking"].iter().any(|f| message.to_ascii_lowercase().contains(f)) => {
                let mut plain = body;
                if let Some(o) = plain.as_object_mut() {
                    o.remove("chat_template_kwargs");
                }
                self.complete_body(&plain, on_text)
            }
            // A server that refuses the request for the token count is asked again without it.
            Err(ProviderError::Http { status: 400, message }) if message.to_ascii_lowercase().contains("stream_options") => {
                let mut plain = body;
                if let Some(o) = plain.as_object_mut() {
                    o.remove("stream_options");
                }
                self.complete_body(&plain, on_text)
            }
            other => other,
        }
    }
}

impl OpenAiProvider {
    fn complete_body(&self, body: &Value, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        let model = body["model"].as_str().unwrap_or("The model");
        let body = body.to_string();
        let mut call = self.agent.post(&format!("{}/chat/completions", self.base_url)).header("Content-Type", "application/json").header("Accept", "text/event-stream, application/json");
        if let Some(key) = &self.api_key {
            call = call.header("Authorization", &format!("Bearer {key}"));
        }
        let mut response = call.send(body.as_bytes()).map_err(|e| unsent(&e, model, &self.base_url))?;
        let status = response.status().as_u16();
        let content_type = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
        let mut reader = response.body_mut().as_reader();

        if !(200..300).contains(&status) {
            let mut buf = Vec::new();
            reader.take(4096).read_to_end(&mut buf).ok();
            return Err(ProviderError::Http { status, message: error_message(&buf) });
        }

        let too_large = || protocol("the reply was too large");
        let mut acc = StreamAccumulator::new();
        let mut emit = |acc: &mut StreamAccumulator, chunk: &Value| -> Result<(), ProviderError> {
            match acc.feed(chunk)? {
                Some(text) if !on_text(&text) => Err(ProviderError::Cancelled),
                _ => Ok(()),
            }
        };

        if content_type.contains("text/event-stream") {
            let mut parser = SseParser::new();
            let mut total = 0usize;
            let mut buf = [0u8; 8192];
            'read: loop {
                let n = reader.read(&mut buf).map_err(|e| ProviderError::Network(e.to_string()))?;
                if n == 0 {
                    break;
                }
                total += n;
                if total > self.max_response_bytes {
                    return Err(too_large());
                }
                for data in parser.push(&buf[..n]) {
                    if data.trim() == "[DONE]" {
                        break 'read;
                    }
                    let chunk: Value = serde_json::from_str(&data).map_err(|_| protocol("a stream chunk was not valid JSON"))?;
                    emit(&mut acc, &chunk)?;
                }
            }
            if let Some(data) = parser.finish()
                && data.trim() != "[DONE]"
            {
                let chunk: Value = serde_json::from_str(&data).map_err(|_| protocol("the last stream chunk was not valid JSON"))?;
                emit(&mut acc, &chunk)?;
            }
        } else {
            let mut buf = Vec::new();
            reader.take(self.max_response_bytes as u64 + 1).read_to_end(&mut buf).map_err(|e| ProviderError::Network(e.to_string()))?;
            if buf.len() > self.max_response_bytes {
                return Err(too_large());
            }
            let reply: Value = serde_json::from_slice(&buf).map_err(|_| protocol("the reply was not valid JSON"))?;
            if reply.get("error").is_some() {
                emit(&mut acc, &reply)?;
            }
            emit(&mut acc, &chunk_from_full_reply(&reply)?)?;
        }
        if acc.is_empty() {
            return Err(protocol("the provider sent an empty reply"));
        }
        Ok(acc.finish())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::message::Message;
    use crate::provider::{StopReason, ToolDef};
    use serde_json::json;

    #[test]
    fn a_local_server_says_how_much_its_model_holds() {
        assert_eq!(window_in("/props", &json!({ "default_generation_settings": { "n_ctx": 65_536 } }), "qwen"), Some(65_536));
        assert_eq!(window_in("/v1/models", &json!({ "data": [{ "id": "other", "max_model_len": 1 }, { "id": "qwen", "max_model_len": 32_768 }] }), "qwen"), Some(32_768));
        assert_eq!(window_in("/api/ps", &json!({ "models": [{ "name": "qwen", "context_length": 4_096 }] }), "qwen"), Some(4_096));
        // The size it was trained for is not the size it was loaded with.
        assert_eq!(window_in("/v1/models", &json!({ "data": [{ "id": "qwen", "meta": { "n_ctx_train": 262_144 } }] }), "qwen"), None);
        assert_eq!(window_in("/props", &json!({ "default_generation_settings": { "n_ctx": 0 } }), "qwen"), None);
        assert_eq!(OpenAiProvider::new("https://api.example.com/v1", None).unwrap().window("qwen"), None, "only on this computer");
    }

    #[test]
    fn an_answer_format_is_asked_for_where_the_service_takes_one() {
        let request = ChatRequest {
            model: "m".into(),
            format: Some(crate::provider::OutputFormat { name: "sort".into(), schema: json!({ "type": "object" }) }),
            ..Default::default()
        };
        let mut body = json!({});
        add_format(&mut body, &request, "http://127.0.0.1:8080/v1");
        assert_eq!(body["response_format"], json!({ "type": "json_schema", "json_schema": { "name": "sort", "schema": { "type": "object" }, "strict": true } }));
        assert!(body.get("provider").is_none());
        let mut body = json!({});
        add_format(&mut body, &request, "https://openrouter.ai/api/v1");
        assert_eq!(body["provider"], json!({ "require_parameters": true }), "OpenRouter only sends it to models that take it");
        let mut body = json!({});
        add_format(&mut body, &request, "https://api.anthropic.com/v1");
        assert_eq!(body, json!({}), "Anthropic's OpenAI-style endpoint is left to the check in code");
        let mut body = json!({});
        add_format(&mut body, &ChatRequest::default(), "http://127.0.0.1:8080/v1");
        assert_eq!(body, json!({}));
    }

    fn feed_all(chunks: Vec<Value>) -> Result<(String, Completion), ProviderError> {
        let mut acc = StreamAccumulator::new();
        let mut streamed = String::new();
        for chunk in chunks {
            if let Some(t) = acc.feed(&chunk)? {
                streamed.push_str(&t);
            }
        }
        Ok((streamed, acc.finish()))
    }
    fn delta(d: Value) -> Value {
        json!({ "choices": [{ "index": 0, "delta": d }] })
    }
    fn finish(reason: &str) -> Value {
        json!({ "choices": [{ "index": 0, "delta": {}, "finish_reason": reason }] })
    }

    #[test]
    fn wire_names_round_trip_and_are_legal() {
        for name in ["browser.open", "document.write", "demo.echo", "a.b_c.d9"] {
            let wire = to_wire_name(name);
            assert!(wire.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'), "{wire}");
            assert_eq!(from_wire_name(&wire), name);
        }
    }

    #[test]
    fn text_streams_through_and_ends_the_turn() {
        let (streamed, c) = feed_all(vec![delta(json!({ "role": "assistant", "content": "" })), delta(json!({ "content": "Hel" })), delta(json!({ "content": "lo" })), finish("stop")]).unwrap();
        assert_eq!(streamed, "Hello");
        assert_eq!(c.text, "Hello");
        assert!(c.tool_calls.is_empty());
        assert_eq!(c.stop, StopReason::EndTurn);
    }

    #[test]
    fn tool_calls_assembled_from_fragments_in_index_order() {
        let (_, c) = feed_all(vec![
            delta(json!({ "tool_calls": [{ "index": 1, "id": "call_b", "type": "function", "function": { "name": "demo-echo", "arguments": "" } }] })),
            delta(json!({ "tool_calls": [{ "index": 0, "id": "call_a", "type": "function", "function": { "name": "browser-open", "arguments": "{\"ur" } }] })),
            delta(json!({ "tool_calls": [{ "index": 0, "function": { "arguments": "l\":\"https://a.example\"}" } }] })),
            delta(json!({ "tool_calls": [{ "index": 1, "function": { "arguments": "{\"text\":\"hi\"}" } }] })),
            finish("tool_calls"),
        ])
        .unwrap();
        assert_eq!(c.stop, StopReason::ToolUse);
        assert_eq!(c.tool_calls.len(), 2);
        assert_eq!(c.tool_calls[0], ToolCall { id: "call_a".into(), name: "browser.open".into(), arguments: json!({ "url": "https://a.example" }) });
        assert_eq!(c.tool_calls[1].arguments, json!({ "text": "hi" }));
        assert_eq!(c.tool_calls[1].name, "demo.echo");
    }

    #[test]
    fn text_and_tool_calls_can_share_a_reply() {
        let (streamed, c) = feed_all(vec![delta(json!({ "content": "One moment." })), delta(json!({ "tool_calls": [{ "index": 0, "id": "c", "function": { "name": "demo-echo", "arguments": "{}" } }] })), finish("tool_calls")]).unwrap();
        assert_eq!(streamed, "One moment.");
        assert_eq!(c.tool_calls.len(), 1);
    }

    #[test]
    fn empty_arguments_mean_no_arguments_and_broken_arguments_are_kept_for_the_engine_to_reject() {
        let (_, c) = feed_all(vec![delta(json!({ "tool_calls": [{ "index": 0, "id": "a", "function": { "name": "demo-echo", "arguments": "" } }, { "index": 1, "id": "b", "function": { "name": "demo-echo", "arguments": "{not json" } }] })), finish("tool_calls")]).unwrap();
        assert_eq!(c.tool_calls[0].arguments, json!({}));
        assert_eq!(c.tool_calls[1].arguments, Value::String("{not json".into()), "not an object, so the engine reports it");
    }

    #[test]
    fn a_call_without_an_id_gets_one_and_a_stop_reason_of_stop_with_calls_still_means_tool_use() {
        let (_, c) = feed_all(vec![delta(json!({ "tool_calls": [{ "index": 0, "function": { "name": "demo-echo", "arguments": "{}" } }] })), finish("stop")]).unwrap();
        assert!(!c.tool_calls[0].id.is_empty());
        assert_eq!(c.stop, StopReason::ToolUse);
    }

    #[test]
    fn call_ids_are_unique_within_a_reply_even_if_the_server_repeats_them() {
        let (_, c) = feed_all(vec![
            delta(json!({ "tool_calls": [{ "index": 0, "id": "call_0", "function": { "name": "demo-echo", "arguments": "{}" } }, { "index": 1, "id": "call_0", "function": { "name": "demo-echo", "arguments": "{}" } }, { "index": 2, "function": { "name": "demo-echo", "arguments": "{}" } }] })),
            finish("tool_calls"),
        ])
        .unwrap();
        let ids: Vec<&str> = c.tool_calls.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids[0], "call_0");
        assert_ne!(ids[1], ids[0]);
        assert_eq!(ids.iter().collect::<std::collections::HashSet<_>>().len(), 3);
    }

    #[test]
    fn stop_reasons_map() {
        for (reason, expected) in [("stop", StopReason::EndTurn), ("length", StopReason::Length), ("content_filter", StopReason::Other("content_filter".into()))] {
            let (_, c) = feed_all(vec![delta(json!({ "content": "x" })), finish(reason)]).unwrap();
            assert_eq!(c.stop, expected, "{reason}");
        }
    }

    #[test]
    fn null_content_and_missing_choices_are_tolerated() {
        let (streamed, c) = feed_all(vec![json!({ "choices": [] }), json!({ "usage": { "total_tokens": 5 } }), delta(json!({ "content": null })), delta(json!({ "content": "ok" })), finish("stop")]).unwrap();
        assert_eq!((streamed.as_str(), c.text.as_str()), ("ok", "ok"));
    }

    #[test]
    fn an_error_object_in_the_stream_is_an_error() {
        let result = feed_all(vec![delta(json!({ "content": "partial" })), json!({ "error": { "message": "model overloaded", "type": "server_error" } })]);
        match result {
            Err(ProviderError::Protocol(m)) => assert!(m.contains("model overloaded")),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn unexpected_shapes_are_protocol_errors_not_panics() {
        for bad in [json!("a string"), json!([1, 2]), json!({ "choices": "nope" }), json!({ "choices": [{ "delta": { "tool_calls": "nope" } }] }), json!({ "choices": [{ "delta": { "tool_calls": [{ "index": "x" }] } }] })] {
            assert!(matches!(StreamAccumulator::new().feed(&bad), Err(ProviderError::Protocol(_))), "{bad}");
        }
    }

    #[test]
    fn a_call_the_model_wrote_wrongly_goes_back_as_one_with_no_arguments() {
        for broken in [json!("{\"path\": \"a.md"), json!([1]), Value::Null] {
            assert_eq!(readable(&broken), "{}");
        }
    }

    #[test]
    fn the_request_body_maps_messages_tools_and_names() {
        let request = ChatRequest {
            model: "m".into(),
            system: "be brief".into(),
            messages: vec![
                Message::user("hi"),
                Message::Assistant { text: String::new(), tool_calls: vec![ToolCall { id: "c1".into(), name: "demo.echo".into(), arguments: json!({ "text": "x" }) }] },
                Message::Tool { call_id: "c1".into(), name: "demo.echo".into(), content: "{\"echo\":1}".into(), is_error: false },
                Message::Tool { call_id: "c2".into(), name: "demo.fail".into(), content: "it broke".into(), is_error: true },
                Message::Assistant { text: "done".into(), tool_calls: vec![] },
            ],
            tools: vec![ToolDef { name: "demo.echo".into(), description: "Echo".into(), input_schema: json!({ "type": "object" }) }],
            effort: None,
            max_tokens: None,
            format: None,
        };
        let body = build_request_body(&request);
        assert_eq!(body["model"], "m");
        assert_eq!(body["stream"], true);
        let m = body["messages"].as_array().unwrap();
        assert_eq!(m[0], json!({ "role": "system", "content": "be brief" }));
        assert_eq!(m[1], json!({ "role": "user", "content": "hi" }));
        assert_eq!(m[2]["role"], "assistant");
        assert_eq!(m[2]["content"], Value::Null, "no text means null content when there are tool calls");
        assert_eq!(m[2]["tool_calls"][0]["id"], "c1");
        assert_eq!(m[2]["tool_calls"][0]["type"], "function");
        assert_eq!(m[2]["tool_calls"][0]["function"]["name"], "demo-echo");
        assert_eq!(m[2]["tool_calls"][0]["function"]["arguments"], "{\"text\":\"x\"}", "arguments travel as a JSON string");
        assert_eq!(m[3], json!({ "role": "tool", "tool_call_id": "c1", "content": "{\"echo\":1}" }));
        assert_eq!(m[4]["content"], "error: it broke");
        assert_eq!(m[5], json!({ "role": "assistant", "content": "done" }));
        assert_eq!(body["tools"][0]["type"], "function");
        assert_eq!(body["tools"][0]["function"]["name"], "demo-echo");
        assert_eq!(body["tools"][0]["function"]["parameters"], json!({ "type": "object" }));
    }

    #[test]
    fn with_no_tools_the_field_is_left_out() {
        let request = ChatRequest { model: "m".into(), system: String::new(), messages: vec![Message::user("hi")], tools: vec![], effort: None, max_tokens: None, format: None };
        let body = build_request_body(&request);
        assert!(body.get("tools").is_none());
        assert_eq!(body["messages"].as_array().unwrap().len(), 1, "an empty system prompt is not sent");
    }

    #[test]
    fn a_bounded_request_says_so_and_no_reasoning_is_asked_for_only_on_this_computer() {
        let mut request = ChatRequest { model: "m".into(), system: String::new(), messages: vec![Message::user("hi")], tools: vec![], effort: None, max_tokens: None, format: None };
        assert!(body_for(&request, true).get("max_tokens").is_none());
        request.max_tokens = Some(900);
        request.effort = Some(crate::provider::NO_REASONING.into());
        let local = body_for(&request, true);
        assert_eq!(local["max_tokens"], 900);
        assert_eq!(local["chat_template_kwargs"], json!({ "enable_thinking": false }));
        assert!(local.get("reasoning_effort").is_none(), "\"none\" is not an effort a provider knows");
        let remote = body_for(&request, false);
        assert!(remote.get("chat_template_kwargs").is_none(), "another provider could refuse a field it does not know");
        assert!(remote.get("reasoning_effort").is_none());
        request.effort = Some("low".into());
        assert!(body_for(&request, true).get("chat_template_kwargs").is_none());
    }

    #[test]
    fn a_local_model_does_not_reason_unless_an_effort_was_chosen() {
        let tool = |name: &str| crate::provider::ToolDef { name: name.into(), description: String::new(), input_schema: json!({ "type": "object" }) };
        let mut request = ChatRequest { model: "m".into(), system: String::new(), messages: vec![Message::user("play")], tools: vec![tool("files.read"), tool("computer.look")], effort: None, max_tokens: None, format: None };
        assert_eq!(body_for(&request, true)["chat_template_kwargs"], json!({ "enable_thinking": false }));
        assert!(body_for(&request, false).get("chat_template_kwargs").is_none(), "only a server on this computer");
        request.effort = Some("high".into());
        assert!(body_for(&request, true).get("chat_template_kwargs").is_none(), "the person's choice stands");
        request.effort = None;
        request.tools = vec![tool("files.read")];
        assert_eq!(body_for(&request, true)["chat_template_kwargs"], json!({ "enable_thinking": false }));
    }

    #[test]
    fn the_effort_is_sent_only_when_one_was_chosen() {
        let mut request = ChatRequest { model: "m".into(), system: String::new(), messages: vec![Message::user("hi")], tools: vec![], effort: None, max_tokens: None, format: None };
        assert!(build_request_body(&request).get("reasoning_effort").is_none());
        request.effort = Some("high".into());
        assert_eq!(build_request_body(&request)["reasoning_effort"], "high");
    }

    #[test]
    fn pictures_go_as_content_parts_after_the_words() {
        let picture = "data:image/png;base64,iVBORw0KGgo=".to_owned();
        let request = ChatRequest { model: "m".into(), system: String::new(), messages: vec![Message::User { text: "what is this?".into(), images: vec![picture.clone()], at_ms: None, stood_in: None }], tools: vec![], effort: None, max_tokens: None, format: None };
        let body = body_for(&request, false);
        assert_eq!(body["messages"][0]["content"], json!([{ "type": "text", "text": "what is this?" }, { "type": "image_url", "image_url": { "url": picture } }]));
    }


    #[test]
    fn the_token_count_in_the_last_chunk_or_a_whole_reply_is_kept() {
        let (_, c) = feed_all(vec![delta(json!({ "content": "ok" })), finish("stop"), json!({ "choices": [], "usage": { "prompt_tokens": 50, "completion_tokens": 4, "prompt_tokens_details": { "cached_tokens": 80 } } })]).unwrap();
        // More cached than sent is not believed.
        assert_eq!(c.usage, Some(crate::provider::Usage::tokens(50, 4, 50)));
        let (_, plain) = feed_all(vec![delta(json!({ "content": "ok" })), finish("stop")]).unwrap();
        assert_eq!(plain.usage, None);
        let whole = chunk_from_full_reply(&json!({ "choices": [{ "message": { "content": "hi" }, "finish_reason": "stop" }], "usage": { "prompt_tokens": 9, "completion_tokens": 2 } })).unwrap();
        let (_, c) = feed_all(vec![whole]).unwrap();
        assert_eq!(c.usage, Some(crate::provider::Usage::tokens(9, 2, 0)));
    }
}
