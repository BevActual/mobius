//! Speaks with Chatterbox Nano: nano_say <model dir> <voice wav or .nanovoice> <out.wav> <seed> <text>...
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let a: Vec<String> = std::env::args().collect();
    let dir = std::path::PathBuf::from(&a[1]);
    let f = |n: &str| dir.join("onnx").join(n).to_string_lossy().into_owned();
    let files = mobius_voice::nano::NanoFiles {
        embed: f("embed_tokens_fp16.onnx"),
        lm: f("language_model_q4f16.onnx"),
        decoder: std::env::var("NANO_DECODER").unwrap_or_else(|_| f("conditional_decoder_q4.onnx")),
        tokenizer: dir.join("tokenizer.json").to_string_lossy().into_owned(),
        encoder: Some(f("speech_encoder_q4f16.onnx")),
    };
    let t = std::time::Instant::now();
    let mut nano = mobius_voice::nano::Nano::load(&files, 4)?;
    eprintln!("load {:.2} s", t.elapsed().as_secs_f32());
    let t = std::time::Instant::now();
    nano.voice(&a[2])?;
    eprintln!("voice {:.2} s", t.elapsed().as_secs_f32());
    let seed: u64 = a[4].parse()?;
    let text = a[5..].join(" ");
    for round in 0..std::env::var("NANO_ROUNDS").ok().and_then(|v| v.parse().ok()).unwrap_or(2) {
        let t = std::time::Instant::now();
        let samples = nano.speak(&text, &a[2], seed)?;
        let secs = samples.len() as f32 / 24000.0;
        eprintln!("round {round}: {:.2} s for {:.2} s of audio", t.elapsed().as_secs_f32(), secs);
        if round == 0 {
            write_wav(&a[3], &samples)?;
        }
    }
    Ok(())
}

fn write_wav(path: &str, s: &[f32]) -> std::io::Result<()> {
    let mut b = Vec::with_capacity(44 + s.len() * 2);
    let n = (s.len() * 2) as u32;
    b.extend_from_slice(b"RIFF"); b.extend_from_slice(&(36 + n).to_le_bytes()); b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes()); b.extend_from_slice(&1u16.to_le_bytes()); b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&24000u32.to_le_bytes()); b.extend_from_slice(&48000u32.to_le_bytes()); b.extend_from_slice(&2u16.to_le_bytes()); b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data"); b.extend_from_slice(&n.to_le_bytes());
    for x in s { b.extend_from_slice(&((x.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()); }
    std::fs::write(path, b)
}
