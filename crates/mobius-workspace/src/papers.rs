//! Papers the person can cite in Docs: the library, and what a citation and the reference list say in a chosen style.
//!
//! The library is one file, `workspace/papers/library.json`, in CSL JSON: what Zotero, Pandoc and others read and write
//! (`pandoc --citeproc --bibliography library.json`). A document cites a paper by its key, as Pandoc does, `[@smith2019]`
//! or `[@smith2019, p. 4; @jones2020]`, and holds its reference list as one line, `<!-- references: apa -->`. Neither
//! holds the words shown: they are worked out from the library each time, so they can't go out of date.
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use chrono::NaiveDate;
use citationberg::json::Item;
use citationberg::taxonomy::Locator;
use citationberg::{FontStyle, FontVariant, FontWeight, IndependentStyle, Locale, LocaleFile, TextDecoration, VerticalAlign};
mod bibtex;

use hayagriva::{BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest, ElemChild, ElemChildren, Formatting, LocatorPayload, SpecificLocator};
use serde_json::{Map, Value, json};

type Res<T> = Result<T, String>;

/// Where the library is, in the workspace.
pub const FOLDER: &str = "papers";
const FILE: &str = "library.json";
/// The most papers one library holds, and the largest file read into it.
const MAX_PAPERS: usize = 20_000;
pub const MAX_IMPORT: usize = 16 << 20;
/// How long a paper that was looked up is not asked about again. A paper can be withdrawn years later.
const SEEN_DAYS: i64 = 90;

/// The styles offered, first the one a new document starts with: its word in the file, its name, and its file at the
/// Citation Style Language project. Styles that cite in footnotes are not offered: a citation here stands in the text.
const STYLES: [(&str, &str, &str); 9] = [
    ("apa", "APA", "apa"),
    ("mla", "MLA", "modern-language-association"),
    ("chicago", "Chicago (author, date)", "chicago-author-date"),
    ("harvard", "Harvard", "harvard-cite-them-right"),
    ("ieee", "IEEE", "ieee"),
    ("vancouver", "Vancouver", "springer-vancouver-brackets"),
    ("nature", "Nature", "nature"),
    ("ama", "AMA", "american-medical-association"),
    ("acs", "ACS", "american-chemical-society"),
];

/// The styles to choose from, as `[{ id, name }]`.
#[must_use]
pub fn styles() -> Value {
    Value::Array(STYLES.iter().map(|(id, name, _)| json!({ "id": id, "name": name })).collect())
}

/// Gets one file of the Citation Style Language project, by its path there: `styles/apa.csl`, `locales/locales-en-US.xml`.
pub type Fetch = fn(&str) -> Res<String>;
static FETCH: OnceLock<Fetch> = OnceLock::new();

/// Says how a style is downloaded. The styles are not Mobius's to carry (CC BY-SA 3.0, THIRD_PARTY_NOTICES.md), so each
/// comes from the project that makes them the first time it is used, and is kept beside the workspace from then on.
pub fn fetch_styles_with(fetch: Fetch) {
    let _ = FETCH.set(fetch);
}

/// Where the downloaded styles are kept, beside the workspace.
const STYLES_FOLDER: &str = "citation-styles";
/// The words every style can fall back on ("and", "p.", the months).
const ENGLISH: &str = "en-US";

/// A style, and the words it writes in its language.
struct StyleRead {
    style: IndependentStyle,
    words: Vec<Locale>,
}

/// One of the project's files: the copy kept here or, the first time, downloaded and kept once it reads as it should.
fn kept<T>(folder: &Path, name: &str, fetch: Option<Fetch>, read: impl Fn(&str) -> Option<T>) -> Option<T> {
    let file = folder.join(name.rsplit('/').next().unwrap_or(name));
    if let Some(had) = fs::read_to_string(&file).ok().and_then(|text| read(&text)) {
        return Some(had);
    }
    let text = fetch?(name).ok()?;
    let new = read(&text)?;
    // Not kept, it is only downloaded again another time.
    let _ = write_whole(&file, &text);
    Some(new)
}

/// A style by its word in the file, read once for as long as Mobius runs. An unknown word gives the first one.
fn style_of(folder: &Path, id: &str, fetch: Option<Fetch>) -> Res<Arc<StyleRead>> {
    static READ: Mutex<BTreeMap<PathBuf, Arc<StyleRead>>> = Mutex::new(BTreeMap::new());
    let (_, name, file) = STYLES.iter().find(|(s, _, _)| s.eq_ignore_ascii_case(id.trim())).unwrap_or(&STYLES[0]);
    let at = folder.join(file);
    if let Some(read) = READ.lock().unwrap_or_else(PoisonError::into_inner).get(&at) {
        return Ok(read.clone());
    }
    // Nothing waits for the download but the document that asked.
    let got = || {
        let style = kept(folder, &format!("styles/{file}.csl"), fetch, |text| IndependentStyle::from_xml(text).ok())?;
        let words = |language: &str| kept(folder, &format!("locales/locales-{language}.xml"), fetch, |text| LocaleFile::from_xml(text).ok().map(Locale::from));
        let mut all = vec![words(ENGLISH)?];
        if let Some(own) = style.default_locale.as_ref().map(|l| l.0.clone()).filter(|l| l != ENGLISH && l.chars().all(|c| c.is_ascii_alphabetic() || c == '-')) {
            all.push(words(&own)?);
        }
        Some(StyleRead { style, words: all })
    };
    let read = Arc::new(got().ok_or_else(|| format!("the {} style is downloaded the first time it is used, and it could not be reached. Check your internet connection", name.split(" (").next().unwrap_or(name)))?);
    READ.lock().unwrap_or_else(PoisonError::into_inner).insert(at, read.clone());
    Ok(read)
}

/// A paper's fields as CSL names them. Anything else a service sends (its own ids, references, licences) is left out.
const TEXTS: [&str; 26] = [
    "title", "title-short", "container-title", "container-title-short", "collection-title", "publisher", "publisher-place", "event-title", "event-place", "volume", "issue", "number",
    "number-of-pages", "page", "edition", "chapter-number", "genre", "medium", "version", "DOI", "ISBN", "ISSN", "URL", "PMID", "abstract", "language",
];
const NAMES: [&str; 7] = ["author", "editor", "translator", "container-author", "collection-editor", "director", "composer"];
const DATES: [&str; 4] = ["issued", "accessed", "original-date", "event-date"];
/// CSL's kinds of thing to cite; anything else becomes `document`.
const KINDS: [&str; 26] = [
    "article", "article-journal", "article-magazine", "article-newspaper", "bill", "book", "broadcast", "chapter", "dataset", "document", "entry-dictionary", "entry-encyclopedia", "interview", "legislation",
    "manuscript", "motion_picture", "paper-conference", "patent", "post", "post-weblog", "report", "review", "software", "speech", "thesis", "webpage",
];

fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// One paper as the library keeps it, from CSL JSON as it comes (a service's answer, another program's file, a form):
/// only the fields above, each in the shape CSL gives it. `None` where nothing says what it is.
#[must_use]
pub fn cleaned(from: &Value) -> Option<Map<String, Value>> {
    let from = from.as_object()?;
    let mut out = Map::new();
    for key in TEXTS {
        // Crossref's own answers give titles as lists.
        let said = match from.get(key) {
            Some(Value::Array(a)) => a.first(),
            other => other,
        };
        let text = match said {
            Some(Value::String(s)) => one_line(s),
            Some(Value::Number(n)) => n.to_string(),
            _ => continue,
        };
        if !text.is_empty() {
            out.insert(key.into(), text.chars().take(if key == "abstract" { 6000 } else { 2000 }).collect::<String>().into());
        }
    }
    for key in NAMES {
        let people: Vec<Value> = from.get(key).and_then(Value::as_array).into_iter().flatten().take(500).filter_map(person).collect();
        if !people.is_empty() {
            out.insert(key.into(), people.into());
        }
    }
    for key in DATES {
        if let Some(date) = from.get(key).and_then(date) {
            out.insert(key.into(), date);
        }
    }
    if !out.contains_key("title") && !out.contains_key("URL") {
        return None;
    }
    if let Some(doi) = out.get("DOI").and_then(Value::as_str).and_then(doi_in) {
        out.insert("DOI".into(), doi.into());
    }
    let kind = from.get("type").and_then(Value::as_str).unwrap_or_default();
    let kind = match kind {
        "journal-article" => "article-journal",
        "proceedings-article" => "paper-conference",
        "posted-content" => "article",
        "book-chapter" | "book-section" => "chapter",
        "monograph" | "edited-book" | "reference-book" => "book",
        "dissertation" => "thesis",
        "report-component" => "report",
        k if KINDS.contains(&k) => k,
        _ => "document",
    };
    out.insert("type".into(), kind.into());
    // The paper's own file here ("Papers/Li-ion.pdf"), kept where CSL JSON lets a program keep its own things.
    if let Some(file) = from.get("custom").and_then(|c| c.get("file")).and_then(Value::as_str).filter(|f| !f.is_empty()) {
        out.insert("custom".into(), json!({ "file": file }));
    }
    Some(out)
}

fn person(from: &Value) -> Option<Value> {
    let text = |k: &str| from.get(k).and_then(Value::as_str).map(one_line).filter(|s| !s.is_empty());
    if let Some(name) = text("literal").or_else(|| text("name")) {
        return Some(json!({ "literal": name }));
    }
    let Some(family) = text("family") else { return text("given").map(|g| json!({ "literal": g })) };
    let mut out = Map::from_iter([("family".to_owned(), Value::from(family))]);
    for key in ["given", "non-dropping-particle", "dropping-particle", "suffix"] {
        if let Some(v) = text(key) {
            out.insert(key.into(), v.into());
        }
    }
    Some(out.into())
}

/// A date as year, month and day, as many as are known. Only a range's start is kept: the styles here show one date.
fn date(from: &Value) -> Option<Value> {
    let parts: Vec<i64> = match from.get("date-parts").and_then(|d| d.get(0)).and_then(Value::as_array) {
        Some(parts) => parts.iter().map_while(|p| p.as_i64().or_else(|| p.as_str()?.trim().parse().ok())).collect(),
        None => {
            let raw = from.as_str().or_else(|| from.get("raw").and_then(Value::as_str)).or_else(|| from.get("literal").and_then(Value::as_str))?;
            date_words(raw)
        }
    };
    let year = *parts.first().filter(|y| (-4000..=9999).contains(*y) && **y != 0)?;
    let mut out = vec![year];
    if let Some(month) = parts.get(1).filter(|m| (1..=12).contains(*m)) {
        out.push(*month);
        out.extend(parts.get(2).filter(|d| (1..=31).contains(*d)));
    }
    Some(json!({ "date-parts": [out] }))
}

/// "2019-04-02", "2019/4", "2 April 2019", "April 2019" or "2019" as year, month, day.
fn date_words(raw: &str) -> Vec<i64> {
    const MONTHS: [&str; 12] = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    let raw = raw.split('T').next().unwrap_or(raw);
    let parts: Vec<&str> = raw.split(|c: char| !c.is_alphanumeric()).filter(|p| !p.is_empty()).collect();
    let Some(at) = parts.iter().position(|p| p.len() == 4 && p.bytes().all(|b| b.is_ascii_digit())) else { return vec![] };
    let mut out = vec![parts[at].parse().unwrap_or(0)];
    let named = parts.iter().find_map(|p| MONTHS.iter().position(|m| p.to_ascii_lowercase().starts_with(m)));
    let numbers: Vec<i64> = parts.iter().enumerate().filter(|(i, _)| *i != at).filter_map(|(_, p)| p.parse().ok()).collect();
    if let Some(month) = named {
        out.push(month as i64 + 1);
        out.extend(numbers.first());
    } else if at == 0 {
        out.extend(numbers.iter().take(2));
    }
    out
}

/// The DOI in some words (a link, a page of text, "doi:10.1038/451652a"), without what the sentence put after it.
#[must_use]
pub fn doi_in(text: &str) -> Option<String> {
    let mut from = 0;
    while let Some(at) = text[from..].find("10.").map(|i| i + from) {
        from = at + 3;
        if text[..at].chars().next_back().is_some_and(|c| c.is_alphanumeric() || c == '.') {
            continue;
        }
        let rest = &text[at..];
        let Some(slash) = rest.find('/') else { continue };
        if !(7..=12).contains(&slash) || !rest[3..slash].bytes().all(|b| b.is_ascii_digit() || b == b'.') {
            continue;
        }
        let end = rest.find(|c: char| c.is_whitespace() || matches!(c, '"' | '<' | '>' | '?' | '#' | '&' | '|' | '{' | '}' | '\\')).unwrap_or(rest.len());
        let mut doi = rest[..end].replace("%2F", "/").replace("%2f", "/");
        // "(doi:10.1/x)." ends the sentence, not the DOI; a bracket opened inside it is its own (10.1016/S0(97)1-2).
        loop {
            let unopened = |open: char, close: char, doi: &str| doi.ends_with(close) && doi.matches(open).count() < doi.matches(close).count();
            if doi.ends_with(['.', ',', ';', ':', '\'', '’', '”']) || unopened('(', ')', &doi) || unopened('[', ']', &doi) {
                doi.pop();
            } else {
                break;
            }
        }
        for tail in ["/full", "/pdf", "/abstract", "/epdf", ".pdf"] {
            if let Some(d) = doi.strip_suffix(tail) {
                doi = d.to_owned();
            }
        }
        if doi.len() > slash + 1 {
            return Some(doi.to_lowercase());
        }
    }
    None
}

/// The arXiv number in some words ("arXiv:1706.03762v5", an arxiv.org link), without its version.
#[must_use]
pub fn arxiv_in(text: &str) -> Option<String> {
    let low = text.to_ascii_lowercase();
    for mark in ["arxiv.org/abs/", "arxiv.org/pdf/", "arxiv.org/html/", "arxiv:"] {
        for (at, _) in low.match_indices(mark) {
            let id: String = low[at + mark.len()..].trim_start().chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
            let id = id.trim_end_matches('.');
            if let Some((a, b)) = id.split_once('.')
                && a.len() == 4
                && (4..=5).contains(&b.len())
            {
                return Some(id.to_owned());
            }
        }
    }
    None
}

/// Letters and digits in lower case, accents off the Latin letters: what a key is made of, and what titles match by.
fn plain(s: &str) -> String {
    s.chars()
        .flat_map(char::to_lowercase)
        .filter_map(|c| match c {
            'à'..='å' | 'ā' | 'ă' | 'ą' => Some('a'),
            'ç' | 'ć' | 'č' => Some('c'),
            'è'..='ë' | 'ē' | 'ę' | 'ě' => Some('e'),
            'ì'..='ï' | 'ī' | 'ı' => Some('i'),
            'ñ' | 'ń' | 'ň' => Some('n'),
            'ò'..='ö' | 'ø' | 'ō' | 'ő' => Some('o'),
            'ù'..='ü' | 'ū' | 'ů' | 'ű' => Some('u'),
            'ý' | 'ÿ' => Some('y'),
            'š' | 'ś' | 'ş' => Some('s'),
            'ž' | 'ź' | 'ż' => Some('z'),
            'ł' => Some('l'),
            'ğ' => Some('g'),
            'ř' => Some('r'),
            c if c.is_alphanumeric() => Some(c),
            _ => None,
        })
        .collect()
}

fn year_of(paper: &Map<String, Value>) -> Option<i64> {
    paper.get("issued")?.get("date-parts")?.get(0)?.get(0)?.as_i64()
}

fn family_of(person: &Value) -> &str {
    person.get("family").or_else(|| person.get("literal")).and_then(Value::as_str).unwrap_or_default()
}

/// The key a new paper is cited by: "whittingham2004", with a letter after it where that one is taken.
fn new_key(paper: &Map<String, Value>, taken: impl Fn(&str) -> bool) -> String {
    let who = NAMES.iter().find_map(|k| paper.get(*k)?.get(0)).map(family_of).unwrap_or_default();
    let who = if who.is_empty() { paper.get("title").and_then(Value::as_str).unwrap_or_default().split_whitespace().find(|w| w.len() > 3).unwrap_or("paper") } else { who };
    let who: String = plain(who).chars().filter(char::is_ascii_alphanumeric).take(24).collect();
    let base = format!("{}{}", if who.is_empty() { "paper" } else { &who }, year_of(paper).map(|y| y.to_string()).unwrap_or_default());
    if !taken(&base) {
        return base;
    }
    let mut n = 0usize;
    loop {
        let after = if n < 26 { char::from(b'a' + n as u8).to_string() } else { format!("-{n}") };
        let key = format!("{base}{after}");
        if !taken(&key) {
            return key;
        }
        n += 1;
    }
}

/// Whether a key can stand in a document as it is.
fn key_ok(key: &str) -> bool {
    !key.is_empty() && key.len() <= 120 && key_end(key) == key.len()
}

/// Where a key at the start of `s` ends: letters, digits and `_ - : . / +` inside it.
fn key_end(s: &str) -> usize {
    let end = s.char_indices().find(|(_, c)| !(c.is_alphanumeric() || matches!(c, '_' | '-' | ':' | '.' | '/' | '+'))).map_or(s.len(), |(i, _)| i);
    s[..end].trim_end_matches(['-', ':', '.', '/', '+']).len()
}

/// Writes a file so that it is never there half written.
fn write_whole(file: &Path, text: &str) -> std::io::Result<()> {
    mobius_save::whole(file, text)
}

/// The person's papers.
#[derive(Debug)]
pub struct Papers {
    folder: PathBuf,
    /// The citation styles downloaded so far.
    styles: PathBuf,
    /// One change at a time: each reads the file, changes it and writes it whole.
    lock: Mutex<()>,
}

impl Papers {
    #[must_use]
    pub fn new(workspace: &Path) -> Self {
        Self { folder: workspace.join(FOLDER), styles: workspace.parent().unwrap_or(workspace).join(STYLES_FOLDER), lock: Mutex::new(()) }
    }

    fn read(&self) -> Res<Vec<Map<String, Value>>> {
        let text = match fs::read_to_string(self.folder.join(FILE)) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(e.to_string()),
        };
        // A file that can't be read is said so, never taken for an empty library and written over.
        let all: Vec<Value> = serde_json::from_str(&text).map_err(|_| "your papers could not be read: papers/library.json is not in order".to_owned())?;
        Ok(all.into_iter().filter_map(|v| if let Value::Object(o) = v { Some(o) } else { None }).collect())
    }

    fn write(&self, all: &[Map<String, Value>]) -> Res<()> {
        let text = serde_json::to_string_pretty(all).map_err(|e| e.to_string())?;
        write_whole(&self.folder.join(FILE), &text).map_err(|e| e.to_string())
    }

    fn change<T>(&self, with: impl FnOnce(&mut Vec<Map<String, Value>>) -> Res<T>) -> Res<T> {
        let _one = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let mut all = self.read()?;
        let out = with(&mut all)?;
        self.write(&all)?;
        Ok(out)
    }

    /// Every paper, the newest first.
    pub fn list(&self) -> Res<Value> {
        let mut all = self.read()?;
        all.reverse();
        Ok(Value::Array(all.into_iter().map(Value::Object).collect()))
    }

    /// Papers whose title, people, year, journal or key hold every word asked for.
    pub fn find(&self, words: &str) -> Res<Vec<Value>> {
        let wanted: Vec<String> = words.split_whitespace().map(plain).filter(|w| !w.is_empty()).collect();
        let hay = |p: &Map<String, Value>| {
            let people = NAMES.iter().filter_map(|k| p.get(*k)?.as_array()).flatten().map(family_of).collect::<Vec<_>>().join(" ");
            let text = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or_default();
            plain(&format!("{} {people} {} {} {}", text("title"), year_of(p).unwrap_or(0), text("container-title"), text("id")))
        };
        Ok(self.read()?.into_iter().rev().filter(|p| { let h = hay(p); wanted.iter().all(|w| h.contains(w)) }).map(Value::Object).collect())
    }

    /// Adds a paper, or gives back the one already here (the same DOI, or the same title and year). A file that came
    /// with it is kept on the one already here too.
    pub fn add(&self, paper: &Value) -> Res<Value> {
        let paper = cleaned(paper).ok_or("a paper needs a title")?;
        self.change(|all| put(all, paper, None).map(|(p, _)| p))
    }

    /// The person's own changes to a paper's details. Its key stays, so what cites it still does.
    pub fn edit(&self, id: &str, paper: &Value) -> Res<Value> {
        let mut next = cleaned(paper).ok_or("a paper needs a title")?;
        self.change(|all| {
            let at = all.iter().position(|p| p.get("id").and_then(Value::as_str) == Some(id)).ok_or("that paper is not there")?;
            next.insert("id".into(), id.into());
            all[at] = next.clone();
            Ok(Value::Object(next))
        })
    }

    /// What a document cites that is not in the library, and what is in it and was not looked up lately, by key, each once
    /// and in the document's order. A web page has no record to look up.
    pub fn to_look_up(&self, markdown: &str, today: NaiveDate) -> Res<(Vec<String>, Vec<String>)> {
        let mut keys: Vec<String> = vec![];
        for key in cites_in(markdown).iter().flat_map(|r| parts(&markdown[r.start + 1..r.end - 1])).map(|p| p.key) {
            if !keys.contains(&key) {
                keys.push(key);
            }
        }
        if keys.is_empty() {
            return Ok((vec![], vec![]));
        }
        let all = self.read()?;
        let (mut missing, mut unseen) = (vec![], vec![]);
        for key in keys {
            let Some(paper) = all.iter().find(|p| p.get("id").and_then(Value::as_str) == Some(&key)) else {
                missing.push(key);
                continue;
            };
            let seen = paper.get("custom").and_then(|c| c["seen"].as_str()?.parse::<NaiveDate>().ok()).is_some_and(|d| (today - d).num_days() < SEEN_DAYS);
            let page = paper.get("type").and_then(Value::as_str) == Some("webpage") && !paper.contains_key("DOI");
            if !seen && !page {
                unseen.push(key);
            }
        }
        Ok((missing, unseen))
    }

    /// These papers were looked up on `day`, or the person said to leave them: not asked about again for a while. What
    /// they say changes nothing else, and an edit to a paper's details clears it. `found`: they were found to be right,
    /// which a citation's card then says.
    pub fn looked(&self, ids: &[String], day: NaiveDate, found: bool) -> Res<Value> {
        self.change(|all| {
            for paper in all.iter_mut().filter(|p| p.get("id").and_then(Value::as_str).is_some_and(|id| ids.iter().any(|i| i == id))) {
                let own = paper.entry("custom").or_insert_with(|| json!({}));
                if own.is_object() {
                    own["seen"] = json!(day.to_string());
                    if found {
                        own["found"] = json!(true);
                    }
                }
            }
            Ok(json!({ "ok": true }))
        })
    }

    pub fn remove(&self, id: &str) -> Res<Value> {
        self.change(|all| {
            let before = all.len();
            all.retain(|p| p.get("id").and_then(Value::as_str) != Some(id));
            if all.len() == before { Err("that paper is not there".into()) } else { Ok(json!({ "ok": true })) }
        })
    }

    /// Papers from another program's file: BibTeX (`.bib`), RIS (`.ris`) or CSL JSON. Keys are kept where they can be,
    /// so a document written with them elsewhere finds its papers.
    pub fn import(&self, text: &str) -> Res<Value> {
        if text.len() > MAX_IMPORT {
            return Err("that file is too big to read".into());
        }
        let found = read_library(text)?;
        self.change(|all| {
            let (mut added, mut had) = (0, 0);
            for (key, paper) in found {
                if put(all, paper, key)?.1 { added += 1 } else { had += 1 }
            }
            Ok(json!({ "added": added, "had": had }))
        })
    }

    /// What each citation of a document shows, in its order, and the reference list, in a style.
    pub fn show(&self, cites: &[String], style: &str) -> Res<Shown> {
        shown(&self.read()?, cites, || style_of(&self.styles, style, FETCH.get().copied()))
    }

    /// A document's Markdown with its citations and reference list written out, for a copy that leaves Mobius. Each
    /// reference is a paragraph of its own; `mark` goes on the line above each (Word's hanging indent). An error where they
    /// can't be, as before a style's first download: a copy never goes out with `[@key]` in it unsaid.
    pub fn written_out(&self, markdown: &str, mark: &str) -> Res<String> {
        let found = cites_in(markdown);
        let list = list_in(markdown);
        if found.is_empty() && list.is_none() {
            return Ok(markdown.to_owned());
        }
        let sources: Vec<String> = found.iter().map(|r| markdown[r.start + 1..r.end - 1].to_owned()).collect();
        let style = list.as_ref().map_or(STYLES[0].0, |(_, s)| s.as_str());
        let said = self.show(&sources, style)?;
        let mut changes: Vec<(std::ops::Range<usize>, String)> = found.into_iter().zip(&said.cites).filter(|(_, c)| !c.runs.is_empty()).map(|(r, c)| (r, markdown_of(&c.runs))).collect();
        if let Some((at, _)) = list {
            let above = if mark.is_empty() { String::new() } else { format!("{mark}\n") };
            changes.push((at, said.list.iter().map(|e| format!("{above}{}", not_a_list(&markdown_of(&e.runs)))).collect::<Vec<_>>().join("\n\n")));
        }
        changes.sort_by_key(|(r, _)| r.start);
        let (mut out, mut from) = (String::with_capacity(markdown.len()), 0);
        for (r, words) in changes {
            out.push_str(&markdown[from..r.start]);
            out.push_str(&words);
            from = r.end;
        }
        out.push_str(&markdown[from..]);
        Ok(out)
    }
}

/// Puts a paper in the library unless it is there; says whether it was new.
fn put(all: &mut Vec<Map<String, Value>>, mut paper: Map<String, Value>, key: Option<String>) -> Res<(Value, bool)> {
    let doi = paper.get("DOI").and_then(Value::as_str);
    let title = plain(paper.get("title").and_then(Value::as_str).unwrap_or_default());
    let same = |p: &Map<String, Value>| {
        let theirs = p.get("DOI").and_then(Value::as_str);
        match (doi, theirs) {
            (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
            _ => if title.is_empty() { p.get("URL").is_some() && p.get("URL") == paper.get("URL") && !p.contains_key("title") }
                else { plain(p.get("title").and_then(Value::as_str).unwrap_or_default()) == title && year_of(p) == year_of(&paper) },
        }
    };
    if let Some(at) = all.iter().position(same) {
        if let Some(file) = paper.remove("custom") {
            let had = all[at].insert("custom".into(), file);
            for key in ["seen", "found"] {
                if let Some(kept) = had.as_ref().and_then(|c| c.get(key)) {
                    all[at]["custom"][key] = kept.clone();
                }
            }
        }
        return Ok((Value::Object(all[at].clone()), false));
    }
    if all.len() >= MAX_PAPERS {
        return Err(format!("a library holds {MAX_PAPERS} papers at most"));
    }
    let taken = |k: &str| all.iter().any(|p| p.get("id").and_then(Value::as_str) == Some(k));
    let id = key.filter(|k| key_ok(k) && !taken(k)).unwrap_or_else(|| new_key(&paper, taken));
    paper.insert("id".into(), id.into());
    all.push(paper.clone());
    Ok((Value::Object(paper), true))
}

/// Some words of a citation or a reference, in one look.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub italic: bool,
    pub bold: bool,
    pub underline: bool,
    pub small_caps: bool,
    /// `Some(true)` raised, `Some(false)` lowered.
    pub raised: Option<bool>,
    pub link: Option<String>,
}

impl Run {
    fn json(&self) -> Value {
        let mut out = Map::from_iter([("text".to_owned(), Value::from(self.text.as_str()))]);
        for (key, on) in [("italic", self.italic), ("bold", self.bold), ("underline", self.underline), ("smallCaps", self.small_caps), ("sup", self.raised == Some(true)), ("sub", self.raised == Some(false))] {
            if on {
                out.insert(key.into(), true.into());
            }
        }
        if let Some(link) = &self.link {
            out.insert("link".into(), link.as_str().into());
        }
        out.into()
    }
}

/// One citation as shown: its words (none where no paper of it is here), and the keys that are not in the library.
#[derive(Debug, Clone, Default)]
pub struct ShownCite {
    pub runs: Vec<Run>,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct Reference {
    pub id: String,
    pub runs: Vec<Run>,
}

#[derive(Debug, Clone, Default)]
pub struct Shown {
    pub cites: Vec<ShownCite>,
    pub list: Vec<Reference>,
    /// Lines after a reference's first stand in from the edge.
    pub hanging: bool,
}

impl Shown {
    #[must_use]
    pub fn json(&self) -> Value {
        let runs = |r: &[Run]| r.iter().map(Run::json).collect::<Vec<_>>();
        json!({
            "cites": self.cites.iter().map(|c| json!({ "runs": runs(&c.runs), "missing": c.missing })).collect::<Vec<_>>(),
            "list": self.list.iter().map(|r| json!({ "id": r.id, "runs": runs(&r.runs) })).collect::<Vec<_>>(),
            "hanging": self.hanging,
        })
    }
}

/// One paper in a citation: `@smith2019, p. 4`, `-@smith2019` for the year alone.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Part {
    before: String,
    key: String,
    year_only: bool,
    place: Option<(Locator, String)>,
    after: String,
}

/// What a citation cites, from the words between its brackets.
fn parts(source: &str) -> Vec<Part> {
    source
        .split(';')
        .filter_map(|piece| {
            let at = piece.find('@')?;
            let year_only = piece[..at].ends_with('-');
            let before = piece[..at].trim_end_matches('-').trim().to_owned();
            let rest = &piece[at + 1..];
            let end = key_end(rest);
            if end == 0 {
                return None;
            }
            let said = rest[end..].trim_start_matches([',', ' ']).trim();
            let (place, after) = place_of(said);
            Some(Part { before, key: rest[..end].to_owned(), year_only, place, after })
        })
        .collect()
}

/// "p. 4", "pp. 4-6", "ch. 2" or a bare "4", and what is said after it.
fn place_of(said: &str) -> (Option<(Locator, String)>, String) {
    const PLACES: [(&str, Locator); 18] = [
        ("pages", Locator::Page), ("page", Locator::Page), ("pp.", Locator::Page), ("p.", Locator::Page), ("chapter", Locator::Chapter), ("chap.", Locator::Chapter), ("ch.", Locator::Chapter), ("section", Locator::Section),
        ("sec.", Locator::Section), ("§", Locator::Section), ("figure", Locator::Figure), ("fig.", Locator::Figure), ("volume", Locator::Volume), ("vol.", Locator::Volume), ("paragraph", Locator::Paragraph), ("para.", Locator::Paragraph),
        ("line", Locator::Line), ("verse", Locator::Verse),
    ];
    let low = said.to_lowercase();
    let (kind, rest) = PLACES.iter().find(|(w, _)| low.starts_with(w)).map_or((Locator::Page, said), |(w, l)| (*l, said.get(w.len()..).unwrap_or_default().trim_start()));
    let end = rest.find([',', ' ']).unwrap_or(rest.len());
    let mut value = rest[..end].to_owned();
    if !value.chars().any(|c| c.is_ascii_digit()) && !value.chars().all(|c| "ivxlcIVXLC".contains(c)) || value.is_empty() {
        return (None, said.to_owned());
    }
    // "4, 9-11": more pages are more of the same place.
    let mut after = &rest[end..];
    while let Some(next) = after.strip_prefix(", ").filter(|n| n.starts_with(|c: char| c.is_ascii_digit())) {
        let stop = next.find([',', ' ']).unwrap_or(next.len());
        value.push_str(", ");
        value.push_str(&next[..stop]);
        after = &next[stop..];
    }
    (Some((kind, value.replace("--", "–"))), after.trim_start_matches(',').trim().to_owned())
}

/// The paper as the citation engine takes it: CSL's fields alone.
fn for_engine(paper: &Map<String, Value>) -> Option<Item> {
    let fields: BTreeMap<&String, &Value> = paper.iter().filter(|(k, _)| !matches!(k.as_str(), "custom" | "abstract" | "note")).collect();
    serde_json::from_value(json!(fields)).ok()
}

fn shown(all: &[Map<String, Value>], cites: &[String], style: impl FnOnce() -> Res<Arc<StyleRead>>) -> Res<Shown> {
    let asked: Vec<Vec<Part>> = cites.iter().map(|c| parts(c)).collect();
    // Only the papers this document cites are read for the engine.
    let mut items: BTreeMap<&str, Item> = BTreeMap::new();
    for paper in all {
        if let Some(id) = paper.get("id").and_then(Value::as_str)
            && asked.iter().flatten().any(|p| p.key == id)
            && let Some(item) = for_engine(paper)
        {
            items.insert(id, item);
        }
    }
    // With nothing to cite, no style is asked for, or downloaded.
    if !asked.iter().flatten().any(|p| items.contains_key(p.key.as_str())) {
        let cites = asked.iter().map(|want| ShownCite { runs: vec![], missing: want.iter().map(|p| p.key.clone()).collect() }).collect();
        return Ok(Shown { cites, ..Shown::default() });
    }
    let read = style()?;
    let (style, words) = (&read.style, read.words.as_slice());
    let mut driver: BibliographyDriver<'_, Item> = BibliographyDriver::new();
    let mut out: Vec<ShownCite> = vec![];
    let mut asks: Vec<usize> = vec![];
    for (n, want) in asked.iter().enumerate() {
        out.push(ShownCite { runs: vec![], missing: want.iter().filter(|p| !items.contains_key(p.key.as_str())).map(|p| p.key.clone()).collect() });
        let request: Vec<CitationItem<'_, Item>> = want
            .iter()
            .filter_map(|p| {
                let place = p.place.as_ref().map(|(kind, value)| SpecificLocator(*kind, LocatorPayload::Str(value)));
                Some(CitationItem::new(items.get(p.key.as_str())?, place, None, false, None))
            })
            .collect();
        if !request.is_empty() {
            asks.push(n);
            driver.citation(CitationRequest::new(request, style, None, words, None));
        }
    }
    // The engine gives up on some odd records with a panic: that is a refusal here, never a crash.
    let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| driver.finish(BibliographyRequest::new(style, None, words)))).map_err(|_| "one of these papers has details that could not be read".to_owned())?;
    for (n, cite) in asks.into_iter().zip(made.citations) {
        let mut runs = runs_of(&cite.citation);
        let before = asked[n].first().map(|p| p.before.as_str()).unwrap_or_default();
        let after = asked[n].last().map(|p| p.after.as_str()).unwrap_or_default();
        if let [only] = asked[n].as_slice()
            && only.year_only
            && let Some(year) = all.iter().find(|p| p.get("id").and_then(Value::as_str) == Some(only.key.as_str())).and_then(year_of)
        {
            year_alone(&mut runs, &year.to_string());
        }
        say_around(&mut runs, before, after);
        out[n].runs = runs;
    }
    let mut shown = Shown { cites: out, ..Shown::default() };
    if let Some(list) = made.bibliography {
        shown.hanging = list.hanging_indent;
        for item in list.items {
            let mut runs = vec![];
            if let Some(first) = item.first_field {
                runs = runs_of(&ElemChildren(vec![first]));
                if runs.last().is_some_and(|r| !r.text.ends_with(' ')) {
                    runs.push(Run { text: " ".into(), ..Run::default() });
                }
            }
            runs.extend(runs_of(&item.content));
            shown.list.push(Reference { id: item.key, runs: joined(runs) });
        }
    }
    Ok(shown)
}

/// A citation without its author, for a sentence that names them ("Whittingham (2004) showed"). What stands before the
/// year goes, so a letter after it and a page stay; a style that shows no year (a number, MLA) is left as it is.
fn year_alone(runs: &mut Vec<Run>, year: &str) {
    let Some((n, at)) = runs.iter().enumerate().find_map(|(n, r)| r.text.find(year).map(|at| (n, at))) else { return };
    let opens = runs[0].text.chars().next().filter(|c| matches!(c, '(' | '['));
    runs.drain(..n);
    runs[0].text = format!("{}{}", opens.map(String::from).unwrap_or_default(), &runs[0].text[at..]);
}

/// The person's own words in a citation, "see" before it and what follows the page, inside its brackets.
fn say_around(runs: &mut Vec<Run>, before: &str, after: &str) {
    let word = |text: String| Run { text, ..Run::default() };
    if !before.is_empty()
        && let Some(first) = runs.first_mut()
    {
        match first.text.strip_prefix(['(', '[']) {
            Some(rest) => first.text = format!("{}{before} {rest}", &first.text[..1]),
            None => runs.insert(0, word(format!("{before} "))),
        }
    }
    if !after.is_empty()
        && let Some(last) = runs.last_mut()
    {
        match last.text.strip_suffix([')', ']']) {
            Some(rest) => last.text = format!("{rest}, {after}{}", &last.text[last.text.len() - 1..]),
            None => runs.push(word(format!(", {after}"))),
        }
    }
}

fn runs_of(from: &ElemChildren) -> Vec<Run> {
    fn walk(from: &ElemChildren, out: &mut Vec<Run>) {
        let run = |text: &str, f: &Formatting, link: Option<String>| Run {
            text: text.to_owned(),
            italic: f.font_style == FontStyle::Italic,
            bold: f.font_weight == FontWeight::Bold,
            underline: f.text_decoration == TextDecoration::Underline,
            small_caps: f.font_variant == FontVariant::SmallCaps,
            raised: match f.vertical_align {
                VerticalAlign::Sup => Some(true),
                VerticalAlign::Sub => Some(false),
                _ => None,
            },
            link,
        };
        for child in &from.0 {
            match child {
                ElemChild::Text(t) => out.push(run(&t.text, &t.formatting, None)),
                ElemChild::Link { text, url } => out.push(run(&text.text, &text.formatting, Some(url.clone()))),
                ElemChild::Markup(m) => out.push(run(m, &Formatting::default(), None)),
                ElemChild::Elem(e) => {
                    // A part on a line of its own in the style still needs a space here.
                    if e.display.is_some() && out.last().is_some_and(|r| !r.text.ends_with(' ')) {
                        out.push(Run { text: " ".into(), ..Run::default() });
                    }
                    walk(&e.children, out);
                }
                ElemChild::Transparent { .. } => {}
            }
        }
    }
    let mut out = vec![];
    walk(from, &mut out);
    joined(out.into_iter().flat_map(titled).collect())
}

/// Titles come with their own small marks (`CO<sub>2</sub>`, `<i>E. coli</i>`), from Crossref above all.
fn titled(run: Run) -> Vec<Run> {
    if !run.text.contains('<') {
        return vec![Run { text: unescaped(&run.text), ..run }];
    }
    let (mut out, mut now, mut rest) = (vec![], run.clone(), run.text.as_str());
    while let Some(at) = rest.find('<') {
        let Some(end) = rest[at..].find('>').map(|e| at + e) else { break };
        let tag = rest[at + 1..end].to_ascii_lowercase();
        let (close, name) = tag.strip_prefix('/').map_or((false, tag.as_str()), |n| (true, n));
        let name = name.split_whitespace().next().unwrap_or_default().trim_end_matches('/');
        let known = matches!(name, "i" | "em" | "b" | "strong" | "sub" | "sup" | "scp" | "span" | "p" | "br") || name.starts_with("jats:") || name.starts_with("mml:");
        if !known {
            out.push(Run { text: unescaped(&rest[..=at]), ..now.clone() });
            rest = &rest[at + 1..];
            continue;
        }
        out.push(Run { text: unescaped(&rest[..at]), ..now.clone() });
        match name {
            // Italic inside an italic title stands upright, as the styles ask.
            "i" | "em" => now.italic = if close { run.italic } else { !run.italic },
            "b" | "strong" => now.bold = if close { run.bold } else { true },
            "sub" => now.raised = if close { run.raised } else { Some(false) },
            "sup" => now.raised = if close { run.raised } else { Some(true) },
            "scp" => now.small_caps = if close { run.small_caps } else { true },
            _ => {}
        }
        rest = &rest[end + 1..];
    }
    out.push(Run { text: unescaped(rest), ..now });
    out
}

fn unescaped(s: &str) -> String {
    if s.contains('&') { s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&") } else { s.to_owned() }
}

fn joined(runs: Vec<Run>) -> Vec<Run> {
    let mut out: Vec<Run> = vec![];
    for run in runs.into_iter().filter(|r| !r.text.is_empty()) {
        match out.last_mut() {
            Some(last) if (Run { text: String::new(), ..last.clone() }) == (Run { text: String::new(), ..run.clone() }) => last.text.push_str(&run.text),
            _ => out.push(run),
        }
    }
    out
}

/// Runs as Docs' Markdown.
fn markdown_of(runs: &[Run]) -> String {
    let mut out = String::new();
    for run in runs {
        let mut words = String::new();
        for c in run.text.chars() {
            if matches!(c, '\\' | '*' | '_' | '`' | '[' | ']' | '<' | '>' | '^' | '~' | '$' | '=' | '+' | '{' | '#') {
                words.push('\\');
            }
            words.push(c);
        }
        // Marks can't touch a space inside, so spaces at the ends stay out of them.
        let core = words.trim();
        if core.is_empty() {
            out.push_str(&words);
            continue;
        }
        let lead = &words[..words.len() - words.trim_start().len()];
        let tail = &words[words.trim_end().len()..];
        let mut core = core.to_owned();
        if let Some(up) = run.raised.filter(|_| !core.contains(' ')) {
            let m = if up { '^' } else { '~' };
            core = format!("{m}{core}{m}");
        }
        if run.italic {
            core = format!("*{core}*");
        }
        if run.bold {
            core = format!("**{core}**");
        }
        if let Some(link) = &run.link {
            core = format!("[{core}](<{}>)", link.replace(['<', '>'], ""));
        }
        out.push_str(lead);
        out.push_str(&core);
        out.push_str(tail);
    }
    out
}

/// "1. Whittingham" at a line's start would be read as a numbered list, whose numbers are not these.
fn not_a_list(words: &str) -> String {
    let digits = words.bytes().take_while(u8::is_ascii_digit).count();
    if digits > 0 && words[digits..].starts_with('.') { format!("{}\\{}", &words[..digits], &words[digits..]) } else { words.to_owned() }
}

/// How a citation's words can start: with a key, or with one of the few words people put before one. So
/// "[mail @sam]" stays what it is.
fn starts_cite(inside: &str) -> bool {
    let low = inside.trim_start().to_lowercase();
    let low = ["see also ", "see ", "e.g., ", "e.g. ", "cf. "].iter().find_map(|w| low.strip_prefix(w)).unwrap_or(&low).trim_start();
    let key = low.strip_prefix('-').unwrap_or(low).strip_prefix('@');
    key.is_some_and(|k| key_end(k) > 0)
}

/// Every citation in a document, brackets and all, outside code. The window finds them the same way (doc-cite.ts).
#[must_use]
pub fn cites_in(markdown: &str) -> Vec<std::ops::Range<usize>> {
    let mut out = vec![];
    let mut fence: Option<&str> = None;
    let mut line_at = 0;
    for line in markdown.split_inclusive('\n') {
        let start = line.trim_start();
        let mark = ["```", "~~~"].into_iter().find(|m| start.starts_with(m));
        match (fence, mark) {
            (None, Some(m)) => fence = Some(m),
            (Some(open), Some(m)) if open == m => fence = None,
            (None, None) => {
                let bytes = line.as_bytes();
                let mut i = 0;
                while i < bytes.len() {
                    match bytes[i] {
                        b'\\' => i += 2,
                        b'`' => {
                            let ticks = bytes[i..].iter().take_while(|b| **b == b'`').count();
                            let after = i + ticks;
                            i = line[after..].find(&"`".repeat(ticks)).map_or(after, |e| after + e + ticks);
                        }
                        b'[' => {
                            let end = line[i + 1..].find(['[', ']', '\n']).map(|e| i + 1 + e).filter(|e| bytes[*e] == b']');
                            if let Some(end) = end
                                && !matches!(bytes.get(end + 1), Some(b'(' | b'['))
                                && starts_cite(&line[i + 1..end])
                            {
                                out.push(line_at + i..line_at + end + 1);
                                i = end;
                            }
                            i += 1;
                        }
                        _ => i += 1,
                    }
                }
            }
            _ => {}
        }
        line_at += line.len();
    }
    out
}

/// The line a document's reference list stands at, and its style.
fn list_in(markdown: &str) -> Option<(std::ops::Range<usize>, String)> {
    let mut at = 0;
    for line in markdown.split_inclusive('\n') {
        let bare = line.trim_end();
        if let Some(style) = bare.strip_prefix("<!-- references:").and_then(|r| r.strip_suffix("-->")) {
            return Some((at..at + bare.len(), style.trim().to_owned()));
        }
        at += line.len();
    }
    None
}

/// Papers in another program's file, each with the key it had there.
fn read_library(text: &str) -> Res<Vec<(Option<String>, Map<String, Value>)>> {
    let text = text.trim_start_matches('\u{feff}').trim();
    let found: Vec<(Option<String>, Map<String, Value>)> = if text.starts_with(['[', '{']) {
        let all: Value = serde_json::from_str(text).map_err(|_| "that file could not be read".to_owned())?;
        let items = all.get("items").cloned().unwrap_or(all);
        let items = if let Value::Array(a) = items { a } else { vec![items] };
        items.iter().filter_map(|v| Some((v.get("id").and_then(Value::as_str).map(str::to_owned), cleaned(v)?))).collect()
    } else if text.starts_with("TY  -") || text.contains("\nTY  -") {
        read_ris(text)
    } else {
        read_bibtex(text)?
    };
    if found.is_empty() { Err("no papers were found in that file".into()) } else { Ok(found) }
}

fn read_ris(text: &str) -> Vec<(Option<String>, Map<String, Value>)> {
    let mut out = vec![];
    let mut now = Map::new();
    let mut pages = (String::new(), String::new());
    for line in text.lines() {
        let (Some(tag), Some(value)) = (line.get(..2), line.get(2..).and_then(|r| r.trim_start().strip_prefix('-')).map(str::trim)) else { continue };
        let name = |v: &str| match v.split_once(',') {
            Some((family, given)) => json!({ "family": family.trim(), "given": given.trim() }),
            None => json!({ "literal": v }),
        };
        let mut set = |key: &str, v: Value| { now.entry(key).or_insert(v); };
        match tag {
            "TY" => {
                now = Map::new();
                pages = Default::default();
                now.insert("type".into(), match value { "JOUR" | "JFULL" => "article-journal", "BOOK" | "EBOOK" => "book", "CHAP" | "ECHAP" => "chapter", "CONF" | "CPAPER" => "paper-conference", "THES" => "thesis", "RPRT" => "report", "ELEC" | "BLOG" => "webpage", "NEWS" => "article-newspaper", "MGZN" => "article-magazine", "DATA" => "dataset", "PAT" => "patent", _ => "document" }.into());
            }
            "TI" | "T1" => set("title", value.into()),
            "T2" | "JO" | "JF" | "JA" | "BT" => set("container-title", value.into()),
            "AU" | "A1" | "ED" | "A2" => {
                let key = if matches!(tag, "AU" | "A1") { "author" } else { "editor" };
                if let Some(a) = now.entry(key).or_insert_with(|| json!([])).as_array_mut() {
                    a.push(name(value));
                }
            }
            "PY" | "Y1" | "DA" => set("issued", json!({ "raw": value })),
            "VL" => set("volume", value.into()),
            "IS" => set("issue", value.into()),
            "SP" => pages.0 = value.to_owned(),
            "EP" => pages.1 = value.to_owned(),
            "PB" => set("publisher", value.into()),
            "CY" => set("publisher-place", value.into()),
            "DO" => set("DOI", value.into()),
            "UR" => set("URL", value.into()),
            "SN" => set(if now_is_book(value) { "ISBN" } else { "ISSN" }, value.into()),
            "AB" | "N2" => set("abstract", value.into()),
            "ER" => {
                if !pages.0.is_empty() {
                    now.insert("page".into(), if pages.1.is_empty() || pages.0.contains('-') { pages.0.clone() } else { format!("{}-{}", pages.0, pages.1) }.into());
                }
                out.extend(cleaned(&Value::Object(std::mem::take(&mut now))).map(|p| (None, p)));
            }
            _ => {}
        }
    }
    out
}

/// An ISBN has ten or thirteen digits, an ISSN eight.
fn now_is_book(number: &str) -> bool {
    number.chars().filter(char::is_ascii_digit).count() > 8
}

fn read_bibtex(text: &str) -> Res<Vec<(Option<String>, Map<String, Value>)>> {
    use biblatex::{Bibliography, ChunksExt, EntryType};
    let book = Bibliography::parse(text).map_err(|e| format!("that file could not be read: {e}"))?;
    Ok(book
        .iter()
        .filter_map(|e| {
            let text = |keys: &[&str]| keys.iter().find_map(|k| e.get(k)).map(|c| c.format_verbatim()).filter(|s| !s.trim().is_empty());
            let mut out = Map::new();
            let mut set = |key: &str, v: Option<String>| { if let Some(v) = v { out.insert(key.into(), v.into()); } };
            set("title", text(&["title"]).map(|t| match text(&["subtitle"]) { Some(s) => format!("{t}: {s}"), None => t }));
            set("container-title", text(&["journaltitle", "journal", "booktitle", "maintitle"]));
            set("volume", text(&["volume"]));
            set("issue", text(&["number", "issue"]));
            set("page", text(&["pages"]).map(|p| p.replace("--", "-").replace('–', "-")));
            set("publisher", text(&["publisher", "institution", "school", "organization"]));
            set("publisher-place", text(&["location", "address"]));
            set("edition", text(&["edition"]));
            set("DOI", text(&["doi"]).or_else(|| text(&["eprint"]).filter(|_| text(&["archiveprefix", "eprinttype"]).is_some_and(|a| a.eq_ignore_ascii_case("arxiv"))).map(|id| format!("10.48550/arxiv.{id}"))));
            set("URL", text(&["url"]));
            set("ISBN", text(&["isbn"]));
            set("ISSN", text(&["issn"]));
            set("abstract", text(&["abstract"]));
            let kind = match &e.entry_type {
                EntryType::Article => "article-journal",
                EntryType::Book | EntryType::MvBook | EntryType::Collection | EntryType::Proceedings | EntryType::Booklet | EntryType::Manual => "book",
                EntryType::InBook | EntryType::InCollection => "chapter",
                EntryType::InProceedings => "paper-conference",
                EntryType::Thesis | EntryType::PhdThesis | EntryType::MastersThesis => "thesis",
                EntryType::Report | EntryType::TechReport => "report",
                EntryType::Online => "webpage",
                EntryType::Patent => "patent",
                EntryType::Dataset => "dataset",
                EntryType::Software => "software",
                _ => "document",
            };
            out.insert("type".into(), kind.into());
            let people = |found: Vec<biblatex::Person>| -> Value {
                found.into_iter().map(|p| {
                    if p.given_name.is_empty() && p.prefix.is_empty() { json!({ "literal": p.name }) } else { json!({ "family": p.name, "given": p.given_name, "non-dropping-particle": p.prefix, "suffix": p.suffix }) }
                }).collect()
            };
            if let Ok(a) = e.author() {
                out.insert("author".into(), people(a));
            }
            if let Ok(eds) = e.editors() {
                out.insert("editor".into(), people(eds.into_iter().flat_map(|(p, _)| p).collect()));
            }
            // BibTeX's month is on its own: "2019" and "apr".
            if let Some(year) = text(&["date"]).or_else(|| text(&["year"])) {
                let raw = match text(&["month"]).filter(|m| !m.chars().all(|c| c.is_ascii_digit())) { Some(m) if year.len() == 4 => format!("{m} {year}"), _ => year };
                out.insert("issued".into(), json!({ "raw": raw }));
            }
            Some((Some(e.key.clone()), cleaned(&Value::Object(out))?))
        })
        .collect())
}

#[cfg(test)]
pub(crate) mod tests;
