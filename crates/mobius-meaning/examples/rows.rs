//! Rows for the texts in a JSON list, to fit and check the sorter with: `rows <model folder> <texts.json>`.
fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let t = std::time::Instant::now();
    let words = mobius_meaning::words::Words::open(&std::path::Path::new(&args[1]).join("model.onnx"), &std::path::Path::new(&args[1]).join("tokenizer.json"))?;
    eprintln!("opened in {:?}", t.elapsed());
    let texts: Vec<String> = serde_json::from_str(&std::fs::read_to_string(&args[2]).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let t = std::time::Instant::now();
    let rows = texts.iter().map(|x| words.of(x)).collect::<Result<Vec<_>, _>>()?;
    eprintln!("{} texts, {:?} each", texts.len(), t.elapsed() / texts.len().max(1) as u32);
    println!("{}", serde_json::to_string(&rows).map_err(|e| e.to_string())?);
    Ok(())
}
