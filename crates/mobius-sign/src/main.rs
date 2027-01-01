//! `mobius-sign <version> <file>`: writes `<file>.sig`, which the updater reads.
//!
//! The key and its password come only from the environment, MOBIUS_UPDATE_KEY and MOBIUS_UPDATE_KEY_PASSWORD (empty if it
//! has none): arguments are seen by every program on the computer, and written into logs. `--any-key` signs with a key
//! that is not Mobius's, to try this out.
use std::path::Path;
use std::process::ExitCode;

use mobius_sign::{Whose, sign};

fn main() -> ExitCode {
    let mut words: Vec<String> = std::env::args().skip(1).collect();
    let any = words.iter().position(|w| w == "--any-key").map(|at| words.remove(at)).is_some();
    let [version, file] = words.as_slice() else {
        eprintln!("mobius-sign <version> <file>, with the key in MOBIUS_UPDATE_KEY");
        return ExitCode::from(2);
    };
    let Some(key) = std::env::var("MOBIUS_UPDATE_KEY").ok().filter(|k| !k.is_empty()) else {
        eprintln!("MOBIUS_UPDATE_KEY is not set.");
        return ExitCode::from(2);
    };
    let password = std::env::var("MOBIUS_UPDATE_KEY_PASSWORD").unwrap_or_default();
    match sign(Path::new(file), version, &key, &password, if any { &Whose::Anyones } else { &Whose::Mobius }) {
        Ok(to) => {
            println!("signed for the updater: {}", to.display());
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("Not signed: {why}");
            ExitCode::FAILURE
        }
    }
}
