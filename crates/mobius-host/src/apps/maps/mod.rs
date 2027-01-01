//! Maps: the streets it shows, fetched a tile at a time as they are looked at and kept on this computer, the world's cities
//! that come with it, and looking up a place by name. docs/design/maps.md says what each source allows.
//! Nothing is asked of the web before a street map is on screen or somebody searches it.
use std::io::Read;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use serde_json::{Value, json};

mod find;
#[cfg(test)]
mod tests;
pub use find::cities;

pub const FIND: &str = "maps.find";
/// One tile is some tens of kilobytes; a city's middle is under two megabytes.
const MOST: u64 = 6 << 20;
/// The streets change slowly: a tile is asked for again after a month, and the old one serves until the new one is here.
const FRESH: Duration = Duration::from_secs(30 * 24 * 3600);
/// Kept at most: beyond this the ones not looked at for longest go.
const KEEP: u64 = 400 << 20;
/// The tiles' deepest zoom. Closer in, the window draws the same tile larger.
pub const DEEPEST: u32 = 14;

pub fn is_map_tool(name: &str) -> bool {
    name == FIND
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": FIND, "capability": "web.search", "resource_arg": "query",
        "description": "Where a place is, for a map in maps/: its latitude and longitude. Give a city, an address, or a name with its city (\"Louvre, Paris\"). The world's cities come with Mobius; anything else is looked up at OpenStreetMap. Say which one you took when several fit. Never write a position you recall.",
        "input_schema": { "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] } })]
}

pub fn starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"places\": []\n}\n".to_owned()
}

/// Where the streets come from; a test puts its own in their place.
fn base(service: &str) -> String {
    let test = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_MAPS_URL").ok()).flatten();
    match (test, service) {
        (Some(url), s) => format!("{}/{s}", url.trim_end_matches('/')),
        (None, "tiles") => "https://tiles.openfreemap.org/planet".into(),
        (None, _) => "https://nominatim.openstreetmap.org/search".into(),
    }
}

/// The streets on this computer, and the way to more.
pub struct Streets {
    dir: PathBuf,
    agent: ureq::Agent,
    /// The address of a tile, which carries the week the map was made, and when it was asked for.
    address: Mutex<Option<(String, Instant)>>,
    /// The last time the web did not answer: for a few seconds after it nothing is asked, so a computer with no internet isn't kept waiting for each tile.
    away: Mutex<Option<Instant>>,
    found: Mutex<find::Found>,
    written: Mutex<u64>,
}

impl Streets {
    pub fn new(dir: PathBuf) -> Self {
        let agent = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(4)
            .timeout_connect(Some(Duration::from_secs(6)))
            .timeout_global(Some(Duration::from_secs(20)))
            .user_agent(concat!("Mobius/", env!("CARGO_PKG_VERSION"), " (desktop app)"))
            .build()
            .into();
        Self { dir, agent, address: Mutex::default(), away: Mutex::default(), found: Mutex::default(), written: Mutex::new(0) }
    }

    fn get(&self, url: &str) -> Result<(u16, Vec<u8>), String> {
        const NO_WEB: &str = "The map’s streets can’t be reached.";
        if self.away.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_secs(5)) {
            return Err(NO_WEB.into());
        }
        let asked = self.agent.get(url).call().and_then(|mut answer| Ok((answer.status().as_u16(), answer.body_mut().with_config().limit(MOST).read_to_vec()?)));
        match asked {
            Ok(got) => {
                *self.away.lock().unwrap() = None;
                Ok(got)
            }
            Err(_) => {
                *self.away.lock().unwrap() = Some(Instant::now());
                Err(NO_WEB.into())
            }
        }
    }

    /// Where a tile is this week. The service makes the map anew each week and names it in the address.
    fn address(&self) -> Result<String, String> {
        let mut known = self.address.lock().unwrap();
        if let Some((url, at)) = known.as_ref() && at.elapsed() < Duration::from_secs(24 * 3600) {
            return Ok(url.clone());
        }
        let (status, body) = self.get(&base("tiles"))?;
        let said: Value = serde_json::from_slice(&body).unwrap_or_default();
        let url = said["tiles"][0].as_str().filter(|u| status == 200 && u.contains("{z}") && (u.starts_with("https://") || u.starts_with("http://127.0.0.1"))).ok_or("The map’s streets can’t be reached.")?;
        *known = Some((url.to_owned(), Instant::now()));
        Ok(url.to_owned())
    }

    /// One tile, as the window draws it. Empty where the map has nothing (open sea).
    pub fn tile(&self, z: u32, x: u32, y: u32) -> Result<Vec<u8>, String> {
        if z > DEEPEST || x >= 1 << z || y >= 1 << z {
            return Err("there is no such tile".into());
        }
        let file = self.dir.join(z.to_string()).join(x.to_string()).join(format!("{y}.pbf"));
        let kept = std::fs::read(&file).ok();
        let old = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_none_or(|t| t > FRESH);
        if let Some(bytes) = &kept && !old {
            return Ok(bytes.clone());
        }
        let fetched = self.address().and_then(|url| {
            let url = url.replace("{z}", &z.to_string()).replace("{x}", &x.to_string()).replace("{y}", &y.to_string());
            match self.get(&url)? {
                (200, bytes) => unpacked(bytes),
                (204 | 404, _) => Ok(Vec::new()),
                (status, _) => Err(format!("The map’s streets can’t be reached ({status}).")),
            }
        });
        match (fetched, kept) {
            (Ok(bytes), _) => {
                // A tile that could not be kept is only asked for again.
                if let Some(folder) = file.parent() && std::fs::create_dir_all(folder).is_ok() && std::fs::write(&file, &bytes).is_ok() {
                    self.tidy(bytes.len() as u64);
                }
                Ok(bytes)
            }
            (Err(_), Some(bytes)) => Ok(bytes),
            (Err(why), None) => Err(why),
        }
    }

    /// Every fifty megabytes, a look at how much is kept; the oldest go once it is too much.
    fn tidy(&self, more: u64) {
        let mut written = self.written.lock().unwrap();
        *written += more;
        if *written < 50 << 20 {
            return;
        }
        *written = 0;
        drop_oldest(&self.dir, KEEP);
    }

    /// How much is kept, and letting go of it (Settings and the map's own menu).
    pub fn kept(&self) -> u64 {
        files(&self.dir).iter().map(|f| f.2).sum()
    }
    pub fn forget(&self) -> Result<(), String> {
        if self.dir.exists() { std::fs::remove_dir_all(&self.dir).map_err(|e| e.to_string()) } else { Ok(()) }
    }

    pub fn tool(&self, args: &Value) -> Result<Value, String> {
        let words = args["query"].as_str().unwrap_or_default();
        let found = self.find(words)?;
        if found.is_empty() {
            return Ok(Value::String(format!("Nothing found for \u{201c}{words}\u{201d}. Try it with its city or country.")));
        }
        let lines = found.iter().map(|p| {
            let within = p["where"].as_str().filter(|w| !w.is_empty()).map(|w| format!(" ({w})")).unwrap_or_default();
            format!("{}: lat {}, lon {}{within}", p["name"].as_str().unwrap_or_default(), p["lat"], p["lon"])
        });
        Ok(Value::String(lines.collect::<Vec<_>>().join("\n")))
    }
}

/// Tiles come packed (gzip), and not always with a header that says so.
fn unpacked(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if !bytes.starts_with(&[0x1f, 0x8b]) {
        return Ok(bytes);
    }
    let mut out = Vec::new();
    flate2::read::GzDecoder::new(&bytes[..]).take(MOST * 4).read_to_end(&mut out).map_err(|_| "a part of the map could not be read".to_owned())?;
    Ok(out)
}

fn files(dir: &std::path::Path) -> Vec<(SystemTime, PathBuf, u64)> {
    let mut all = Vec::new();
    let mut folders = vec![dir.to_owned()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_dir() { folders.push(entry.path()) } else { all.push((meta.modified().unwrap_or(SystemTime::UNIX_EPOCH), entry.path(), meta.len())) }
        }
    }
    all
}

fn drop_oldest(dir: &std::path::Path, keep: u64) {
    let mut all = files(dir);
    let mut size: u64 = all.iter().map(|f| f.2).sum();
    if size <= keep {
        return;
    }
    all.sort();
    // Down to four fifths, so it isn't done again at the next tile.
    for (_, file, len) in all {
        if size <= keep / 5 * 4 { break }
        if std::fs::remove_file(file).is_ok() { size -= len }
    }
}
