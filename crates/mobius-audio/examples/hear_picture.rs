//! Draws what audio.picture draws, as a PPM: `cargo run -p mobius-audio --example hear_picture -- <file> <out.ppm> [kind] [from] [to] [mark_from mark_to]`.
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let (Some(path), Some(out)) = (a.get(1), a.get(2)) else { return eprintln!("give a file and an output") };
    let Ok(bytes) = std::fs::read(path) else { return eprintln!("cannot read {path}") };
    let rec = match mobius_audio::hear::decode::read(&bytes, path) {
        Ok(r) => r,
        Err(e) => return eprintln!("{e}"),
    };
    let kind = mobius_audio::hear::picture::Kind::of(a.get(3).map_or("both", String::as_str));
    let num = |i: usize| a.get(i).and_then(|v| v.parse::<f64>().ok());
    let whole = rec.sound.left.len() as f64 / rec.sound.rate;
    let marks: Vec<_> = match (num(6), num(7)) {
        (Some(f), Some(t)) => vec![mobius_audio::hear::picture::Mark { from: f, to: t, label: "1".into() }],
        _ => Vec::new(),
    };
    let p = mobius_audio::hear::picture::draw(&rec.sound, kind, num(4).unwrap_or(0.0), num(5).unwrap_or(whole), &marks);
    let mut ppm = format!("P6\n{} {}\n255\n", p.width, p.height).into_bytes();
    ppm.extend_from_slice(&p.rgb);
    if let Err(e) = std::fs::write(out, ppm) {
        eprintln!("{e}");
    }
}
