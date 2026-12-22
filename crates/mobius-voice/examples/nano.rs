//! Chatterbox Nano by hand. `nano voice <model dir> <recording>…` describes each voice into `<recording>.nanovoice` (the
//! voice workflow makes the Studio voice's this way); `nano say <model dir> <voice> <out.wav> <seed> <text…>` reads a
//! line with its tags twice and prints how long each took; `nano check <model dir> <moonshine dir> <voice> <out.wav>
//! <seed> <text…>` reads it as Mobius does with listening back on, and prints the takes and slips; `nano lines <model
//! dir> <lines.txt> <out dir> <voice>…` reads every line in every voice on one thread, at 16 kHz, to be written down
//! and scored. The model dir holds the published `nano-*` files.
use mobius_voice::nano::{Nano, NanoFiles, SAMPLE_RATE};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let usage = "usage: nano voice <model dir> <recording>… | nano say <model dir> <voice> <out.wav> <seed> <text…> | nano check <model dir> <moonshine dir> <voice> <out.wav> <seed> <text…> | nano lines <model dir> <lines.txt> <out dir> <voice>…";
    let dir = std::path::PathBuf::from(a.get(2).ok_or(usage)?);
    let f = |n: &str| dir.join(n).to_string_lossy().into_owned();
    let files = NanoFiles {
        embeddings: f("nano-embeddings.f16"),
        language: f("nano-language.onnx"),
        before: f("nano-before.onnx"),
        step: f("nano-step.onnx"),
        after: f("nano-after.onnx"),
        tokenizer: f("nano-tokenizer.json"),
        encoder: Some(f("nano-speech_encoder_q4f16.onnx")),
    };
    let cores = std::thread::available_parallelism().map_or(2, std::num::NonZero::get);
    if a[1] == "check" {
        let ears = std::path::PathBuf::from(a.get(3).ok_or(usage)?);
        let m = |n: &str| ears.join(n).to_string_lossy().into_owned();
        let check = mobius_voice::MoonshineFiles { encoder: m("encoder_model.ort"), decoder: m("decoder_model_merged.ort"), tokens: m("tokens.txt") };
        let (voice, out, seed, text) = (a.get(4).ok_or(usage)?, a.get(5).ok_or(usage)?, a.get(6).ok_or(usage)?.parse()?, a.get(7..).ok_or(usage)?.join(" "));
        let mut listener = mobius_voice::Listener::new(cores);
        let how = mobius_voice::Delivery { seed: Some(seed), check: Some(check), ..mobius_voice::Delivery::default() };
        let t = std::time::Instant::now();
        let reply = listener.handle_speak(&text, mobius_voice::Voice::Nano(&files, voice), &how, out)?;
        eprintln!("{:.2} s, {reply}", t.elapsed().as_secs_f32());
        return Ok(());
    }
    let t = std::time::Instant::now();
    let mut nano = Nano::load(&files, if a[1] == "lines" { 1 } else { (cores / 2).clamp(1, 8) })?;
    eprintln!("loaded in {:.2} s", t.elapsed().as_secs_f32());
    if a[1] == "lines" {
        // Every line of a file in every voice, one seed a line: what a voice is judged on before it is offered.
        let lines = std::fs::read_to_string(a.get(3).ok_or(usage)?)?;
        let out = std::path::PathBuf::from(a.get(4).ok_or(usage)?);
        for voice in a.get(5..).ok_or(usage)? {
            let name = std::path::Path::new(voice).file_name().ok_or(usage)?.to_string_lossy().split('.').next().unwrap_or_default().to_owned();
            for (n, line) in lines.lines().filter(|l| !l.trim().is_empty()).enumerate() {
                let samples = nano.read(line, voice, 11 + n as u64, 1.0, &mobius_voice::voicebox::Tune::default())?;
                let sound = sherpa_onnx::LinearResampler::create(SAMPLE_RATE, 16_000).ok_or("resampler")?.resample(&samples, true);
                if !sherpa_onnx::write(&out.join(format!("{name}-{n}.wav")).to_string_lossy(), &sound, 16_000) {
                    return Err("could not write the sound".into());
                }
            }
        }
        return Ok(());
    }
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
