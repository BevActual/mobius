//! Which of some photos fit some words best, to check finding with: `photos <model folder> <words> <width>x<height>:<raw rgb file>...`.
fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let at = std::path::Path::new(&args[1]);
    let t = std::time::Instant::now();
    let (look, asked) = (mobius_meaning::photos::Look::open(&at.join("vision_model_quantized.onnx"))?, mobius_meaning::photos::Asked::open(&at.join("text_model_quantized.onnx"), &at.join("tokenizer.json"))?);
    eprintln!("opened in {:?}", t.elapsed());
    let words = args[2].split('|').map(|w| asked.of(w).map(|r| (w, r))).collect::<Result<Vec<_>, _>>()?;
    let t = std::time::Instant::now();
    for photo in &args[3..] {
        let (size, file) = photo.split_once(':').ok_or("a size and a file")?;
        let (w, h) = size.split_once('x').and_then(|(w, h)| Some((w.parse().ok()?, h.parse().ok()?))).ok_or("a size")?;
        let row = look.of(&std::fs::read(file).map_err(|e| e.to_string())?, w, h)?;
        println!("{file} {}", words.iter().map(|(w, r)| format!("{w}={:.3}", mobius_meaning::alike(&row, r))).collect::<Vec<_>>().join(" "));
    }
    eprintln!("{:?} each", t.elapsed() / (args.len() - 3).max(1) as u32);
    Ok(())
}
