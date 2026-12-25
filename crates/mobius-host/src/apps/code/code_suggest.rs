//! Code's suggestions as you type: what a model on this computer would write at the cursor, asked of the running
//! llama-server's `/infill` (fill in the middle: the code before the cursor and after it), as llama.vim and
//! llama.vscode ask it. Only a coder model with fill-in-the-middle tokens (Qwen2.5-Coder, Codestral, StarCoder2…)
//! can answer; any other says so.
use std::time::Duration;

use serde_json::{Value, json};

/// How much of the file goes with each ask: the text before the cursor matters most.
pub const MAX_PREFIX_CHARS: usize = 12_000;
pub const MAX_SUFFIX_CHARS: usize = 3_000;
/// Tokens the model may write: a few lines, never a whole file.
const N_PREDICT: u32 = 128;
/// llama-server's own limits, so a slow computer answers late rather than not at all.
const MAX_PROMPT_MS: u32 = 800;
const MAX_PREDICT_MS: u32 = 1_500;
const TIMEOUT: Duration = Duration::from_secs(8);

/// The last `n` characters of `s`, cut at a character.
fn tail(s: &str, n: usize) -> &str {
    match s.char_indices().rev().nth(n.saturating_sub(1)) {
        Some((at, _)) if s.chars().count() > n => &s[at..],
        _ => s,
    }
}

/// The first `n` characters of `s`.
fn head(s: &str, n: usize) -> &str {
    s.char_indices().nth(n).map_or(s, |(at, _)| &s[..at])
}

/// The server's address without its OpenAI `/v1`, where `/infill` lives.
pub fn server_root(base_url: &str) -> String {
    let b = base_url.trim_end_matches('/');
    b.strip_suffix("/v1").unwrap_or(b).to_owned()
}

/// The ask: the lines before the cursor's line, the cursor's line up to it (`prompt`), and what follows.
pub fn request(path: &str, before: &str, after: &str) -> Value {
    let before = tail(before, MAX_PREFIX_CHARS);
    let after = head(after, MAX_SUFFIX_CHARS);
    let (lines, line) = match before.rfind('\n') {
        Some(n) => (&before[..=n], &before[n + 1..]),
        None => ("", before),
    };
    let indent = line.chars().take_while(|c| *c == ' ' || *c == '\t').count();
    json!({
        "input_prefix": lines,
        "input_suffix": after,
        "input_extra": [{ "filename": path, "text": "" }],
        "prompt": line,
        "n_predict": N_PREDICT,
        "n_indent": indent,
        "top_k": 40,
        "top_p": 0.99,
        "samplers": ["top_k", "top_p", "infill"],
        "stream": false,
        "cache_prompt": true,
        "t_max_prompt_ms": MAX_PROMPT_MS,
        "t_max_predict_ms": MAX_PREDICT_MS,
    })
}

/// What the window is told: the code, or why there is none.
pub fn answer(status: u16, body: &str) -> Value {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    if (200..300).contains(&status) {
        return match parsed.get("content").and_then(Value::as_str) {
            Some(text) => json!({ "ok": true, "text": text }),
            None => json!({ "ok": false, "reason": "failed", "message": "The local model's answer could not be read." }),
        };
    }
    let message = parsed.pointer("/error/message").and_then(Value::as_str).unwrap_or("").to_owned();
    if status == 501 || message.to_ascii_lowercase().contains("infill") || message.to_ascii_lowercase().contains("fim") {
        return json!({ "ok": false, "reason": "no-fill", "message": "The local model cannot fill in code. Start a coder model, such as Qwen2.5-Coder, in Settings, AI model." });
    }
    json!({ "ok": false, "reason": "failed", "message": if message.is_empty() { format!("The local model answered {status}.") } else { message.chars().take(300).collect() } })
}

/// Asks the server at `base_url` for the code at the cursor.
pub fn suggest(base_url: &str, path: &str, before: &str, after: &str) -> Value {
    let http: ureq::Agent = ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_global(Some(TIMEOUT)).build().into();
    let url = format!("{}/infill", server_root(base_url));
    match http.post(&url).header("Content-Type", "application/json").send(request(path, before, after).to_string()) {
        Ok(mut r) => {
            let status = r.status().as_u16();
            let body = r.body_mut().read_to_string().unwrap_or_default();
            answer(status, &body)
        }
        Err(_) => json!({ "ok": false, "reason": "failed", "message": "Mobius could not reach the local model." }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_with_the_cursor_line_as_the_prompt() {
        let r = request("src/a.ts", "function a() {\n  const x = ", ";\n}\n");
        assert_eq!(r["input_prefix"], "function a() {\n");
        assert_eq!(r["prompt"], "  const x = ");
        assert_eq!(r["input_suffix"], ";\n}\n");
        assert_eq!(r["n_indent"], 2);
        assert_eq!(r["input_extra"][0]["filename"], "src/a.ts");
        let one = request("a.py", "print(", "");
        assert_eq!(one["input_prefix"], "");
        assert_eq!(one["prompt"], "print(");
    }

    #[test]
    fn keeps_the_text_nearest_the_cursor() {
        let long = format!("{}é\nend", "x".repeat(MAX_PREFIX_CHARS));
        let r = request("a", &long, &"y".repeat(MAX_SUFFIX_CHARS + 50));
        let sent = format!("{}{}", r["input_prefix"].as_str().unwrap(), r["prompt"].as_str().unwrap());
        assert_eq!(sent.chars().count(), MAX_PREFIX_CHARS);
        assert!(sent.ends_with("é\nend"));
        assert_eq!(r["input_suffix"].as_str().unwrap().chars().count(), MAX_SUFFIX_CHARS);
    }

    #[test]
    fn finds_the_server_root() {
        assert_eq!(server_root("http://127.0.0.1:8080/v1"), "http://127.0.0.1:8080");
        assert_eq!(server_root("http://127.0.0.1:8080/v1/"), "http://127.0.0.1:8080");
        assert_eq!(server_root("http://127.0.0.1:9"), "http://127.0.0.1:9");
    }

    #[test]
    fn reads_the_answer_or_why_there_is_none() {
        assert_eq!(answer(200, r#"{"content":"1;"}"#), json!({ "ok": true, "text": "1;" }));
        assert_eq!(answer(501, r#"{"error":{"code":501,"message":"Infill is not supported by this model"}}"#)["reason"], "no-fill");
        assert_eq!(answer(400, r#"{"error":{"message":"model lacks FIM tokens"}}"#)["reason"], "no-fill");
        let other = answer(500, "oops");
        assert_eq!(other["reason"], "failed");
        assert_eq!(other["message"], "The local model answered 500.");
        assert_eq!(answer(200, "{}")["ok"], false);
    }
}
