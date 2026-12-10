//! Passwords' security check (Apps lead; docs/apps/browse-and-find.md#passwords): which passwords are weak, used
//! for more than one entry, or found in known data breaches. Everything is worked out here, in Mobius's own process;
//! the window is told only which entries need attention and why, never a password.
//!
//! Breaches are looked up only when the person asks, through Have I Been Pwned's free Pwned Passwords range API with
//! k-anonymity: only the first five characters of each password's SHA-1 go out, padded answers come back, and the
//! match is made here. The service never learns a password or even its whole hash.

use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::time::Duration;
use zeroize::Zeroizing;

type Res<T> = Result<T, String>;

/// Where the range API lives; tests point it elsewhere with `MOBIUS_PWNED_URL`.
pub const PWNED_URL: &str = "https://api.pwnedpasswords.com/range/";

/// Passwords seen so often they are weak whatever their length (the start of every breach list).
const COMMON: &[&str] = &[
    "123456", "123456789", "12345678", "password", "qwerty", "qwerty123", "1q2w3e4r", "111111", "12345", "1234567", "1234567890",
    "123123", "abc123", "password1", "password123", "iloveyou", "000000", "admin", "welcome", "letmein", "monkey", "dragon",
    "sunshine", "football", "baseball", "princess", "qwertyuiop", "passw0rd", "starwars", "trustno1", "superman", "master",
    "hello123", "login", "changeme", "secret", "zaq12wsx", "asdfghjkl", "michael", "shadow",
];

/// About how many bits of guessing a password takes: its length times the bits of the kinds of characters it uses,
/// less for runs of one character and for straight sequences ("abcd", "4321"). A list of the commonest scores 0.
pub fn strength_bits(password: &str) -> f64 {
    let lower = password.to_lowercase();
    if password.is_empty() || COMMON.contains(&lower.as_str()) {
        return 0.0;
    }
    let (mut l, mut u, mut d, mut s, mut o) = (false, false, false, false, false);
    for c in password.chars() {
        match c {
            'a'..='z' => l = true,
            'A'..='Z' => u = true,
            '0'..='9' => d = true,
            c if c.is_ascii() => s = true,
            _ => o = true,
        }
    }
    let pool = [(l, 26.0), (u, 26.0), (d, 10.0), (s, 33.0), (o, 100.0)].iter().filter(|(on, _)| *on).map(|(_, n)| n).sum::<f64>();
    // A character that repeats the one before, or continues a straight run, adds little.
    let chars: Vec<char> = password.chars().collect();
    let mut counted = 0.0;
    for (i, c) in chars.iter().enumerate() {
        let step = i.checked_sub(1).map(|p| *c as i64 - chars[p] as i64);
        counted += match step {
            Some(0) => 0.25,
            Some(1 | -1) if i >= 2 && (chars[i - 1] as i64 - chars[i - 2] as i64) == step.unwrap_or(0) => 0.25,
            _ => 1.0,
        };
    }
    counted * pool.log2()
}

/// Weak: under 50 bits (about ten characters of letters and digits), or one of the commonest.
pub const WEAK_BITS: f64 = 50.0;

/// A password's SHA-1 in upper-case hex, as the range API writes it.
pub fn sha1_hex(password: &str) -> Zeroizing<String> {
    let digest = Sha1::digest(password.as_bytes());
    Zeroizing::new(digest.iter().map(|b| format!("{b:02X}")).collect())
}

/// How often each hash shows up in known breaches, asking the range API once per five-character prefix. `fetch`
/// gives the API's answer for a prefix (lines of `SUFFIX:COUNT`).
pub fn breach_counts(hashes: &[Zeroizing<String>], mut fetch: impl FnMut(&str) -> Res<String>) -> Res<HashMap<String, u64>> {
    let mut by_prefix: HashMap<&str, Vec<&str>> = HashMap::new();
    for h in hashes {
        if h.len() == 40 {
            by_prefix.entry(&h[..5]).or_default().push(&h[5..]);
        }
    }
    let mut found = HashMap::new();
    for (prefix, suffixes) in by_prefix {
        let answer = fetch(prefix)?;
        for line in answer.lines() {
            let Some((suffix, count)) = line.trim().split_once(':') else { continue };
            let count: u64 = count.trim().parse().unwrap_or(0);
            if count > 0 && suffixes.iter().any(|s| s.eq_ignore_ascii_case(suffix)) {
                found.insert(format!("{prefix}{}", suffix.to_ascii_uppercase()), count);
            }
        }
    }
    Ok(found)
}

/// The range API's answer for one prefix, padded so its size says nothing about the prefix.
pub fn fetch_range(prefix: &str) -> Res<String> {
    if prefix.len() != 5 || !prefix.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("that is not a hash prefix".into());
    }
    let base = std::env::var("MOBIUS_PWNED_URL").unwrap_or_else(|_| PWNED_URL.to_owned());
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(Duration::from_secs(30))).build().into();
    let mut response = agent.get(&format!("{base}{prefix}")).header("User-Agent", "Mobius-Passwords").header("Add-Padding", "true").call().map_err(|_| "the breach check could not be reached".to_owned())?;
    if !response.status().is_success() {
        return Err(format!("the breach check answered {}", response.status().as_u16()));
    }
    response.body_mut().with_config().limit(4 * 1024 * 1024).read_to_string().map_err(|_| "the breach check's answer could not be read".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn common_short_and_repeated_passwords_are_weak_and_long_mixed_ones_are_not() {
        assert_eq!(strength_bits("Password"), 0.0);
        assert!(strength_bits("tulip7") < WEAK_BITS);
        assert!(strength_bits("aaaaaaaaaaaaaaaa") < WEAK_BITS);
        assert!(strength_bits("abcdefghijklmnop") < WEAK_BITS);
        assert!(strength_bits("q7#Lm2!vRt9z") > WEAK_BITS);
        assert!(strength_bits("velvet-orbit-canyon-maple") > WEAK_BITS);
    }

    #[test]
    fn only_prefixes_are_asked_and_matches_are_made_here() {
        let hashes = [sha1_hex("password"), sha1_hex("q7#Lm2!vRt9z"), sha1_hex("password")];
        assert_eq!(hashes[0].as_str(), "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8");
        let mut asked = Vec::new();
        let found = breach_counts(&hashes, |prefix| {
            asked.push(prefix.to_owned());
            Ok(if prefix == "5BAA6" { "1E4C9B93F3F0682250B6CF8331B7EE68FD8:52256179\r\n0000000000000000000000000000000000A:0\r\n".into() } else { "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:3\r\n".into() })
        }).unwrap();
        asked.sort();
        assert_eq!(asked.len(), 2, "one question per prefix");
        assert!(asked.iter().all(|p| p.len() == 5));
        assert_eq!(found.get("5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8"), Some(&52_256_179));
        assert_eq!(found.len(), 1);
        assert!(fetch_range("5baa6/../x").is_err());
    }
}
