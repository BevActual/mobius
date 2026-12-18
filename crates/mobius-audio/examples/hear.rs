//! Prints what Mobius hears in a recording: `cargo run -p mobius-audio --example hear -- <file> [music|voice] [from] [to]`.
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let Some(path) = args.get(1) else {
        eprintln!("give a file");
        return;
    };
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) => return eprintln!("{e}"),
    };
    let recording = match mobius_audio::hear::decode::read(&bytes, path) {
        Ok(r) => r,
        Err(e) => return eprintln!("{e}"),
    };
    let focus = mobius_audio::hear::Focus::of(args.get(2).map_or("auto", String::as_str));
    let from = args.get(3).and_then(|v| v.parse().ok()).unwrap_or(0.0);
    let to = args.get(4).and_then(|v| v.parse().ok());
    let started = std::time::Instant::now();
    match mobius_audio::hear::analyze(&recording, from, to, focus, false) {
        Ok(report) => {
            for n in &report.notices {
                println!("- {n}");
            }
            println!("{}", serde_json::to_string(&report).unwrap_or_default());
            eprintln!("heard in {:.2} s", started.elapsed().as_secs_f64());
        }
        Err(e) => eprintln!("{e}"),
    }
}
