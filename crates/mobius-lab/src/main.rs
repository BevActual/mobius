//! `mobius-lab`: answers one line of JSON with one line of JSON until its input ends, which is when Mobius does.
use std::io::{BufRead, Write};

fn main() {
    let mut look = mobius_lab::look::Look::default();
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { return };
        if writeln!(out, "{}", look.answer(&line)).and_then(|()| out.flush()).is_err() {
            return;
        }
    }
}
