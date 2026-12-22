//! The voice designer by hand: `design <model dir> <out.wav> <seed> <description> <line>`.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let [_, dir, out, seed, describe, line] = a.as_slice() else { return Err("usage: design <model dir> <out.wav> <seed> <description> <line>".into()) };
    let f = |n: &str| format!("{dir}/design-{n}");
    let files = mobius_voice::design::DesignFiles { text: f("text.onnx"), speaker: f("speaker.onnx"), detail: f("detail.onnx"), sound: f("sound.onnx"), tokenizer: f("tokenizer.json") };
    let cores = std::thread::available_parallelism().map_or(2, std::num::NonZero::get);
    let t = std::time::Instant::now();
    let samples = mobius_voice::design::design(&files, describe, line, seed.parse()?, cores.min(8))?;
    #[allow(clippy::cast_precision_loss)]
    let seconds = samples.len() as f32 / 24_000.0;
    eprintln!("{:.1} s for {seconds:.1} s of sound", t.elapsed().as_secs_f32());
    if sherpa_onnx::write(out, &samples, 24_000) { Ok(()) } else { Err("could not write the sound".into()) }
}
