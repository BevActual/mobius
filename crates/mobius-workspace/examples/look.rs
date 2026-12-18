//! Looks at a design, deck or document the way the agent's look.check does, and writes the pictures beside you:
//! `cargo run -p mobius-workspace --example look -- <workspace> <path> [out-prefix]`.
use base64::Engine;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (Some(root), Some(path)) = (args.get(1), args.get(2)) else {
        eprintln!("look <workspace> <path> [out-prefix]");
        return;
    };
    let prefix = args.get(3).cloned().unwrap_or_else(|| "look".into());
    let m = mobius_workspace::look::text::measure();
    match mobius_workspace::look::run(std::path::Path::new(root), &serde_json::json!({ "path": path }), m.as_ref()) {
        Ok(out) => {
            let mut v: serde_json::Value = serde_json::from_str(&out).unwrap_or_default();
            for (i, p) in v["pictures"].as_array().cloned().unwrap_or_default().iter().enumerate() {
                let b64 = p.as_str().unwrap_or("").trim_start_matches("data:image/png;base64,");
                if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) {
                    let _ = std::fs::write(format!("{prefix}-{}.png", i + 1), bytes);
                }
            }
            v["pictures"] = serde_json::Value::Null;
            println!("{}", serde_json::to_string_pretty(&v).unwrap_or_default());
        }
        Err(e) => eprintln!("{e}"),
    }
}
