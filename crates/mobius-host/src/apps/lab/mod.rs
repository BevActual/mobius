//! Lab: the model it looks inside, fetched only when the person asks for it, and the engine that reads it
//! (`crates/mobius-lab`), a program of its own that runs while Lab is used. A model is never changed: what a page in Lab
//! changes is a recipe in its file.
pub mod copies;
mod engine;
pub mod job;
pub mod test;

use crate::helpers::fetched::{Fetched, Known};
use engine::Engine;
use mobius_apps::Emit;
use serde_json::{Value, json};
use std::{path::PathBuf, sync::{Mutex, MutexGuard, PoisonError}};

/// Qwen3 0.6B, under the Apache 2.0 license.
const MODEL: Known = Known {
    repo: "Qwen/Qwen3-0.6B",
    revision: "c1899de289a04d12100db370d81485cdf75e47ca",
    files: &[
        ("config.json", 726, "660db3b73d788119c04535e48cf9be5f55bc3100841a718637ae695b442f27dd"),
        ("tokenizer.json", 11_422_654, "aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4"),
        ("model.safetensors", 1_503_300_328, "f47f71177f32bcd101b7573ec9171e6a57f4f4d31148d38e382306f42996874b"),
    ],
};

pub struct Lab { engine: Engine, model: Fetched }

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }
fn failed(message: impl Into<String>) -> Value { json!({ "ok": false, "message": message.into() }) }

impl Lab {
    pub fn new(models: PathBuf, emit: Emit) -> Lab {
        // Tests answer for Hugging Face themselves, as for the models that run on this computer, or name a model they made.
        let model = Fetched::new(&MODEL, models, emit, "mobius:lab-model").hub(std::env::var("MOBIUS_LAB_HUB").ok()).stand_in(std::env::var_os("MOBIUS_LAB_MODEL").map(PathBuf::from));
        Lab { engine: Engine::default(), model }
    }

    /// What the window asks. None for what it asks of any app's files.
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        Some(match method {
            "model" => { let mut said = self.model.state(); said["name"] = json!("Qwen3 0.6B"); said }
            "getModel" => self.model.get(|| ()),
            "stopGetting" => self.model.stop(),
            "removeModel" => { self.engine.end(); self.model.remove() }
            "ask" => self.ask(args.first().unwrap_or(&Value::Null)),
            _ => return None,
        })
    }

    fn ask(&self, question: &Value) -> Value {
        if !matches!(question["ask"].as_str(), Some("about" | "see" | "matter" | "heads" | "numbers")) { return failed("Lab can’t look for that.") }
        if !self.model.here() { return failed("The model isn’t on this computer yet.") }
        self.engine.ask(&self.model.folder(), question).unwrap_or_else(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_the_model_it_says_so_and_runs_nothing() {
        let dir = std::env::temp_dir().join(format!("mobius-lab-none-{}", std::process::id()));
        let lab = Lab::new(dir, std::sync::Arc::new(|_, _| ()));
        assert_eq!(lab.call("model", &[]).map(|m| m["state"].clone()), Some(json!("missing")));
        assert_eq!(lab.call("ask", &[json!({ "ask": "see", "text": "The sky is" })]).map(|m| m["ok"].clone()), Some(json!(false)));
        assert_eq!(lab.call("ask", &[json!({ "ask": "open", "folder": "/" })]).map(|m| m["message"].clone()), Some(json!("Lab can’t look for that.")));
        assert!(lab.call("list", &[]).is_none());
    }
}
