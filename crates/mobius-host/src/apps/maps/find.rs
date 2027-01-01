//! Finding a place: among the cities that come with Mobius (Natural Earth, public domain), then, once somebody has asked for
//! it by pressing Enter, at OpenStreetMap's Nominatim. Its rules: at most one search a second, none while typing, answers
//! kept, and a name for the program that asks.
use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{Streets, base};

const CITIES: &str = include_str!("cities.tsv");
/// How many are offered.
const CHOICES: usize = 8;

/// What has been looked up since Mobius was opened, and when last.
#[derive(Default)]
pub struct Found {
    answers: HashMap<String, Vec<Value>>,
    last: Option<Instant>,
}

/// The cities as they come: a line each, biggest first. Name, region, country, latitude, longitude, people, time zone.
pub fn cities() -> &'static str {
    CITIES
}

/// Small letters with no accents, as far as names of places need it.
pub fn plain(words: &str) -> String {
    words.chars().flat_map(char::to_lowercase).map(|c| match c {
        'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'ç' | 'ć' | 'č' => 'c',
        'é' | 'è' | 'ê' | 'ë' | 'ē' | 'ę' | 'ě' => 'e',
        'í' | 'ì' | 'î' | 'ï' | 'ī' | 'ı' => 'i',
        'ñ' | 'ń' | 'ň' => 'n',
        'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ø' | 'ō' | 'ő' => 'o',
        'ú' | 'ù' | 'û' | 'ü' | 'ū' | 'ů' | 'ű' => 'u',
        'ş' | 'š' | 'ś' | 'ș' => 's',
        'ž' | 'ź' | 'ż' => 'z',
        'ý' | 'ÿ' => 'y',
        'ğ' => 'g',
        'ł' => 'l',
        'ţ' | 'ț' | 'ť' => 't',
        'ř' => 'r',
        'ď' | 'đ' => 'd',
        c => c,
    }).filter(|c| c.is_alphanumeric() || *c == ' ').collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The cities that words name in full: "Paris", or "Paris, Texas" with what it is in after a comma.
pub fn in_cities(words: &str) -> Vec<Value> {
    let mut parts = words.split(',').map(plain).filter(|p| !p.is_empty());
    let Some(name) = parts.next() else { return Vec::new() };
    let within: Vec<String> = parts.collect();
    CITIES.lines().filter_map(|l| {
        let c: Vec<&str> = l.split('\t').collect();
        let fits = plain(c[0]) == name && within.iter().all(|w| [c[1], c[2]].iter().any(|p| plain(p) == *w) || (plain(c[2]) == "united states of america" && ["usa", "us", "united states"].contains(&w.as_str())));
        fits.then(|| place(c[0], &[c[1], c[2]].iter().filter(|p| !p.is_empty()).copied().collect::<Vec<_>>().join(", "), c[3].parse().ok()?, c[4].parse().ok()?, "city"))?
    }).take(CHOICES).collect()
}

fn place(name: &str, within: &str, lat: f64, lon: f64, kind: &str) -> Option<Value> {
    (name.len() > 1 && lat.abs() <= 90.0 && lon.abs() <= 180.0).then(|| json!({ "name": name, "where": within, "lat": lat, "lon": lon, "kind": kind }))
}

/// Nominatim's answer: a name of its own, or the first part of its address, and the rest after it.
pub fn read(body: &[u8]) -> Vec<Value> {
    let said: Value = serde_json::from_slice(body).unwrap_or_default();
    said.as_array().into_iter().flatten().filter_map(|p| {
        let whole = p["display_name"].as_str()?;
        let parts: Vec<&str> = whole.split(", ").collect();
        let own = p["name"].as_str().filter(|n| !n.is_empty());
        // An address starts with its number, which says little without its street.
        let first = own.map(str::to_owned).unwrap_or_else(|| if parts[0].chars().all(|c| c.is_ascii_digit() || c == '-') && parts.len() > 1 { format!("{} {}", parts[0], parts[1]) } else { parts[0].to_owned() });
        let rest = parts.iter().skip(if own.is_none() && first != parts[0] { 2 } else { 1 }).filter(|s| **s != first).copied().collect::<Vec<_>>().join(", ");
        place(&first, &rest, p["lat"].as_str()?.parse().ok()?, p["lon"].as_str()?.parse().ok()?, p["type"].as_str().unwrap_or("place"))
    }).take(CHOICES).collect()
}

impl Streets {
    /// A place somebody asked for. A city that comes with Mobius is not asked of the web.
    pub fn find(&self, words: &str) -> Result<Vec<Value>, String> {
        let words = words.trim();
        let known = in_cities(words);
        if words.is_empty() || !known.is_empty() {
            return Ok(known);
        }
        self.look_up(words)
    }

    /// The same at OpenStreetMap, whatever the cities say.
    pub fn look_up(&self, words: &str) -> Result<Vec<Value>, String> {
        let words: String = words.trim().chars().take(200).collect();
        let mut found = self.found.lock().unwrap();
        if let Some(had) = found.answers.get(&words.to_lowercase()) {
            return Ok(had.clone());
        }
        // Held while waiting, so two searches at once are a second apart as well.
        if let Some(rest) = found.last.and_then(|t| Duration::from_millis(1100).checked_sub(t.elapsed())) {
            std::thread::sleep(rest);
        }
        let asked: String = url::form_urlencoded::byte_serialize(words.as_bytes()).collect();
        let got = self.get(&format!("{}?format=jsonv2&limit={CHOICES}&q={asked}", base("search")));
        found.last = Some(Instant::now());
        match got {
            Ok((200, body)) => {
                let places = read(&body);
                found.answers.insert(words.to_lowercase(), places.clone());
                Ok(places)
            }
            _ => Err("The search can’t be reached.".into()),
        }
    }
}
