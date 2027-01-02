//! A phone service made up for tests and for trying a line by hand, on this computer only.
//!
//! `fake-phone-service <user> <password> [port]` says where it listens, then takes lines:
//! `call <number> <name, _ for a space> <turn>...` calls the line. Each turn is a WAV file (16 bits, one channel), or
//! a number of milliseconds of a plain tone, and is said once Mobius has finished talking. It answers with how long
//! each answer took to begin (`waited <ms>`) and `over`. With FAKE_PHONE_KEEP it keeps what the caller heard there.
use mobius_line::fake::Fake;
use mobius_line::sip::Caller;
use mobius_line::{Heard, RATE, g711::at_rate};
use std::io::{BufRead, Write};
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(30);

fn wav(path: &str) -> Option<Vec<i16>> {
    let b = std::fs::read(path).ok()?;
    let rate = u32::from_le_bytes(b.get(24..28)?.try_into().ok()?);
    let data = b.windows(4).position(|w| w == b"data")? + 8;
    let sound: Vec<i16> = b.get(data..)?.chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]])).collect();
    Some(at_rate(&sound, rate, RATE))
}

fn turn(said: &str) -> Option<Vec<i16>> {
    let Ok(ms) = said.parse::<u32>() else { return wav(said) };
    #[allow(clippy::cast_possible_truncation)]
    Some((0..ms.min(60_000) * 8).map(|i| ((f64::from(i) * 0.5).sin() * 6000.0) as i16).collect())
}

fn keep(at: usize, sound: &[i16]) {
    let Some(dir) = std::env::var_os("FAKE_PHONE_KEEP") else { return };
    let bytes: Vec<u8> = sound.iter().flat_map(|s| s.to_le_bytes()).collect();
    let n = u32::try_from(bytes.len()).unwrap_or(0);
    let head = [&b"RIFF"[..], &(36 + n).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes(), &[1, 0, 1, 0], &RATE.to_le_bytes(), &(RATE * 2).to_le_bytes(), &[2, 0, 16, 0], b"data", &n.to_le_bytes()].concat();
    let _ = std::fs::write(std::path::Path::new(&dir).join(format!("heard-{at}.wav")), [head, bytes].concat());
}

fn say(line: &str) {
    println!("{line}");
    let _ = std::io::stdout().flush();
}

fn call(fake: &Fake, words: &[&str]) -> Option<()> {
    let caller = Caller { number: (*words.first()?).replace("hidden", ""), name: words.get(1)?.replace('_', " ").trim().to_owned() };
    let mut call = match fake.call(&caller) {
        Ok(c) => c,
        Err(code) => { say(&format!("refused {code}")); return Some(()) }
    };
    for (i, said) in words[2..].iter().enumerate() {
        let Heard::Words(w) = call.hear(PATIENCE, PATIENCE) else { break };
        say(&format!("waited {}", call.paused.as_millis()));
        keep(i, &w);
        call.say(&turn(said)?, false);
    }
    // The goodbye, and then until it is hung up.
    if let Heard::Words(w) = call.hear(PATIENCE, PATIENCE) {
        say(&format!("waited {}", call.paused.as_millis()));
        keep(words.len() - 2, &w);
    }
    let _ = call.hear(Duration::from_secs(3), PATIENCE);
    call.hang_up();
    say("over");
    Some(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (Some(user), Some(password)) = (args.first(), args.get(1)) else {
        eprintln!("fake-phone-service <user> <password> [port]");
        std::process::exit(2);
    };
    let fake = match Fake::start_at(args.get(2).and_then(|p| p.parse().ok()).unwrap_or(0), user, password) {
        Ok(f) => f,
        Err(e) => { eprintln!("{e}"); std::process::exit(1) }
    };
    say(&format!("at {}", fake.server()));
    // Ends with whoever started it.
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let words: Vec<&str> = line.split_whitespace().collect();
        if words.first() != Some(&"call") || call(&fake, &words[1..]).is_none() {
            say("unknown");
        }
    }
}
