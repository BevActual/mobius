//! Chatterbox Nano by hand. `nano voice <model dir> <recording>…` describes each voice into `<recording>.nanovoice` (the
//! voice workflow makes the Studio voice's this way); `nano say <model dir> <voice> <out.wav> <seed> <text…>` reads a
//! line with its tags twice and prints how long each took. The model dir holds `onnx/` and `tokenizer.json`.
use mobius_voice::nano::{Nano, NanoFiles, SAMPLE_RATE};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let usage = "usage: nano voice <model dir> <recording>… | nano say <model dir> <voice> <out.wav> <seed> <text…>";
    let dir = std::path::PathBuf::from(a.get(2).ok_or(usage)?);
    let f = |n: &str| dir.join("onnx").join(n).to_string_lossy().into_owned();
    let files = NanoFiles {
        embed: f("embed_tokens_fp16.onnx"),
        lm: f("language_model_q4f16.onnx"),
        decoder: f("conditional_decoder_q4.onnx"),
        tokenizer: dir.join("tokenizer.json").to_string_lossy().into_owned(),
        encoder: Some(f("speech_encoder_q4f16.onnx")),
    };
    let cores = std::thread::available_parallelism().map_or(2, std::num::NonZero::get);
    let t = std::time::Instant::now();
    let mut nano = Nano::load(&files, (cores / 2).clamp(1, 8))?;
    eprintln!("loaded in {:.2} s", t.elapsed().as_secs_f32());
    if a[1] == "voice" {
        for recording in a.get(3..).filter(|r| !r.is_empty()).ok_or(usage)? {
            let t = std::time::Instant::now();
            nano.voice(recording)?;
            eprintln!("{recording}: described in {:.2} s", t.elapsed().as_secs_f32());
        }
        return Ok(());
    }
    let voice = a.get(3).ok_or(usage)?;
    nano.voice(voice)?;
    let (out, seed, text) = (a.get(4).ok_or(usage)?, a.get(5).ok_or(usage)?.parse()?, a.get(6..).ok_or(usage)?.join(" "));
    for round in 0..2 {
        let t = std::time::Instant::now();
        let tune: mobius_voice::voicebox::Tune = std::env::var("NANO_TUNE").ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let samples = nano.read(&text, voice, seed, 1.0, &tune)?;
        #[allow(clippy::cast_precision_loss)]
        let seconds = samples.len() as f32 / SAMPLE_RATE as f32;
        eprintln!("round {round}: {:.2} s for {seconds:.2} s of sound", t.elapsed().as_secs_f32());
        if round == 0 && !sherpa_onnx::write(out, &samples, SAMPLE_RATE) {
            return Err("could not write the sound".into());
        }
    }
    Ok(())
}
