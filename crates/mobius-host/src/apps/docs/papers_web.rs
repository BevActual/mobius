//! Finding out what a paper is, so it can be cited (mobius_workspace::papers): from its DOI, a link, an open page in the
//! Browser, a PDF, or the words of its title. doi.org answers a DOI with the paper as CSL JSON (whoever registered it:
//! Crossref, DataCite, arXiv among them), and Crossref finds DOIs by title and author. Nothing is asked of either before
//! the person, or Mobius for them, asks for a paper.
use std::time::Duration;

use mobius_workspace::papers::{arxiv_in, cleaned, doi_in};
use serde_json::{Map, Value, json};

const MOST: u64 = 3 << 20;
/// How many papers a search by title offers.
const CHOICES: usize = 6;

pub const FIND: &str = "papers.find";
pub const ADD: &str = "papers.add";

pub fn is_paper_tool(name: &str) -> bool {
    name == FIND || name == ADD
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": FIND, "capability": "web.search", "resource_arg": "query",
            "description": "Find papers and books to cite: the person's own library first, then Crossref's records on the web. Search by title, author or DOI. A paper in the library has a key to cite it by.",
            "input_schema": { "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] } }),
        json!({ "name": ADD, "capability": "files.write",
            "description": "Add a paper to the person's library by its DOI or link (from papers.find; never one you recall), and get its key. Cite it in a document in docs/ as [@key] or [@key, p. 4], several as [@a; @b]. Put <!-- references: apa --> alone on a line where the reference list goes (or mla, chicago, harvard, ieee, vancouver, nature, ama, acs) and never write the list out: Docs makes it.",
            "input_schema": { "type": "object", "properties": { "paper": { "type": "string", "description": "A DOI or a web address." } }, "required": ["paper"] } }),
    ]
}

/// The services; a test puts its own in their place.
fn base(service: &str) -> String {
    let test = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_PAPERS_URL").ok()).flatten();
    match (test, service) {
        (Some(url), s) => format!("{}/{s}", url.trim_end_matches('/')),
        (None, "doi") => "https://doi.org".into(),
        (None, "csl") => "https://raw.githubusercontent.com/citation-style-language".into(),
        (None, "openalex") => "https://api.openalex.org".into(),
        (None, _) => "https://api.crossref.org".into(),
    }
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(6)
        .timeout_connect(Some(Duration::from_secs(8)))
        .timeout_global(Some(Duration::from_secs(20)))
        .user_agent("Mozilla/5.0 (compatible; Mobius)")
        .build()
        .into()
}

fn get(url: &str, accept: &str) -> Result<(u16, String), String> {
    let mut answer = agent().get(url).header("Accept", accept).call().map_err(|_| "the web did not answer".to_owned())?;
    let body = answer.body_mut().with_config().limit(MOST).read_to_string().map_err(|e| e.to_string())?;
    Ok((answer.status().as_u16(), body))
}

fn escaped(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// One file of the Citation Style Language project (`styles/apa.csl`), for `papers::fetch_styles_with`: asked for the first
/// time a style is used, and kept from then on.
pub fn style_file(path: &str) -> Result<String, String> {
    let (folder, file) = path.split_once('/').ok_or("not a style")?;
    let (status, body) = get(&format!("{}/{folder}/master/{file}", base("csl")), "application/xml,text/plain")?;
    if status == 200 { Ok(body) } else { Err(format!("the style could not be downloaded ({status})")) }
}

/// The paper a DOI names.
pub fn by_doi(doi: &str) -> Result<Value, String> {
    // The slash stays: what is after the prefix is the registrant's own and may hold anything.
    let path = doi.split('/').map(|p| escaped(p).replace('+', "%20")).collect::<Vec<_>>().join("/");
    let (status, body) = get(&format!("{}/{path}", base("doi")), "application/vnd.citationstyles.csl+json")?;
    if status == 404 {
        return Err(format!("there is no paper with the DOI {doi}"));
    }
    let said: Value = serde_json::from_str(&body).map_err(|_| "that DOI gave no details of a paper".to_owned())?;
    let mut paper = cleaned(&said).ok_or("that DOI gave no details of a paper")?;
    paper.insert("DOI".into(), doi.into());
    // A DOI is the paper's address: its publisher's own link would only repeat it.
    paper.remove("URL");
    Ok(paper.into())
}

/// Papers whose title and people match some words, best first, each with its DOI.
pub fn by_words(words: &str) -> Result<Vec<Value>, String> {
    let words: String = words.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect();
    let url = format!("{}/works?rows={CHOICES}&select=DOI,title,author,issued,container-title,type,publisher,volume,issue,page&query.bibliographic={}", base("crossref"), escaped(&words));
    let (status, body) = get(&url, "application/json")?;
    if status >= 400 {
        return Err(format!("the search answered {status}"));
    }
    let said: Value = serde_json::from_str(&body).map_err(|_| "the search gave no answer that can be read".to_owned())?;
    Ok(said["message"]["items"].as_array().into_iter().flatten().filter_map(cleaned).map(Value::Object).collect())
}

/// How many papers one answer of OpenAlex holds, and how many are read for one question at most.
const PAGE: usize = 100;
const READ: usize = 500;

/// Papers that hold some words, by a search written with AND, OR, brackets and quotes, closest first: how many there are, and
/// the first `most` with their abstracts. In titles and abstracts, or with `wide` in the full text too, where OpenAlex has
/// it. OpenAlex is open (CC0) and asks for no account; without one it answers about 100 searches a day.
pub fn search(query: &str, most: usize, wide: bool) -> Result<Value, String> {
    let query = query.trim();
    if query.is_empty() || query.len() > 4000 {
        return Err("say what to look for, in fewer words".into());
    }
    let most = most.clamp(1, READ);
    let (field, each) = (if wide { "search" } else { "search.title_and_abstract" }, most.min(PAGE));
    let (mut papers, mut total) = (vec![], 0);
    for page in 1..=most.div_ceil(each) {
        let url = format!("{}/works?{field}={}&per_page={each}&page={page}&select=id,doi,display_name,publication_year,abstract_inverted_index,is_retracted", base("openalex"), escaped(query));
        let (status, body) = get(&url, "application/json")?;
        if status == 429 || status == 402 {
            return Err("OpenAlex answers a limited number of searches a day without an account, and today's are used up. Try again tomorrow".into());
        }
        if status >= 400 {
            return Err(format!("OpenAlex answered {status}"));
        }
        let said: Value = serde_json::from_str(&body).map_err(|_| "OpenAlex gave no answer that can be read".to_owned())?;
        total = said["meta"]["count"].as_u64().unwrap_or(0) as usize;
        let list = said["results"].as_array().map(Vec::as_slice).unwrap_or_default();
        papers.extend(list.iter().filter_map(survey_paper));
        if list.len() < each || page * each >= total {
            break;
        }
    }
    Ok(json!({ "total": total, "papers": papers }))
}

fn survey_paper(work: &Value) -> Option<Value> {
    let title = work["display_name"].as_str().map(|t| t.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|t| !t.is_empty())?;
    let url = work["doi"].as_str().or_else(|| work["id"].as_str())?;
    Some(json!({ "title": title, "url": url, "year": work["publication_year"].as_i64(), "text": abstract_of(&work["abstract_inverted_index"]), "withdrawn": work["is_retracted"] == true }))
}

/// OpenAlex gives an abstract as each word with its places in it.
fn abstract_of(index: &Value) -> String {
    let mut words: Vec<(u64, &str)> = index.as_object().into_iter().flatten().flat_map(|(word, at)| at.as_array().into_iter().flatten().filter_map(move |n| Some((n.as_u64()?, word.as_str())))).collect();
    words.sort_unstable();
    words.into_iter().map(|(_, w)| w).collect::<Vec<_>>().join(" ")
}

/// Read in the page itself: what it says about the paper it shows, in the `citation_` tags publishers write for Google
/// Scholar, and otherwise in the ones every page has.
pub const PAGE_SCRIPT: &str = "(() => ({ url: location.href, title: document.title, tags: [...document.querySelectorAll('meta[content]')].map((m) => [(m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase(), (m.getAttribute('content') || '').slice(0, 1000)]).filter(([n]) => /^(citation_|dc\\.|dcterms\\.|prism\\.|og:(title|site_name)|article:published_time|author$)/.test(n)).slice(0, 400) }))()";

/// The same from a page's HTML, for a link that is not open.
fn page_said(url: &str, html: &str) -> Value {
    let low = html.to_ascii_lowercase();
    let title = low.find("<title").and_then(|at| Some(at + low[at..].find('>')? + 1)).and_then(|at| Some(&html[at..at + low[at..].find("</title")?])).map(crate::assistant::web::decode_entities).unwrap_or_default();
    let tags: Vec<Value> = low
        .match_indices("<meta")
        .filter_map(|(at, _)| {
            let tag = &html[at..at + tag_end(&html[at..])?];
            let name = attribute(tag, "name").or_else(|| attribute(tag, "property"))?.to_lowercase();
            Some(json!([name, attribute(tag, "content")?]))
        })
        .take(400)
        .collect();
    json!({ "url": url, "title": title.split_whitespace().collect::<Vec<_>>().join(" "), "tags": tags })
}

/// Where a tag ends: its `>`, not one inside quotes.
fn tag_end(tag: &str) -> Option<usize> {
    let mut quote = None;
    for (i, c) in tag.char_indices() {
        match (quote, c) {
            (None, '>') => return Some(i),
            (None, '"' | '\'') => quote = Some(c),
            (Some(q), c) if c == q => quote = None,
            _ => {}
        }
    }
    None
}

fn attribute(tag: &str, name: &str) -> Option<String> {
    let low = tag.to_ascii_lowercase();
    let at = low.match_indices(name).find(|(i, _)| low[..*i].ends_with(|c: char| c.is_ascii_whitespace()) && low[i + name.len()..].trim_start().starts_with('='))?.0;
    let rest = tag[at + name.len()..].trim_start().strip_prefix('=')?.trim_start();
    let value = match rest.chars().next()? {
        q @ ('"' | '\'') => rest[1..].split(q).next()?,
        _ => rest.split(|c: char| c.is_ascii_whitespace() || c == '/').next()?,
    };
    Some(crate::assistant::web::decode_entities(value))
}

/// The paper a page is about. Its DOI gives the full record; without one, what the page says of itself.
pub fn from_page(said: &Value) -> Result<Value, String> {
    let url = said["url"].as_str().unwrap_or_default();
    let tags: Vec<(&str, &str)> = said["tags"].as_array().into_iter().flatten().filter_map(|t| Some((t[0].as_str()?, t[1].as_str()?.trim()))).filter(|(_, v)| !v.is_empty()).collect();
    let first = |names: &[&str]| names.iter().find_map(|n| tags.iter().find(|(k, _)| k == n).map(|(_, v)| (*v).to_owned()));
    let doi = first(&["citation_doi", "prism.doi"]).as_deref().and_then(doi_in)
        .or_else(|| tags.iter().filter(|(k, _)| k.starts_with("dc.identifier")).find_map(|(_, v)| doi_in(v)))
        .or_else(|| doi_in(url))
        .or_else(|| arxiv_in(url).map(|id| format!("10.48550/arxiv.{id}")));
    let mut out = Map::new();
    let mut set = |key: &str, v: Option<String>| { if let Some(v) = v { out.insert(key.into(), v.into()); } };
    let paper = first(&["citation_title"]).is_some();
    let site = first(&["og:site_name"]);
    set("title", first(&["citation_title", "dc.title", "og:title"]).or_else(|| said["title"].as_str().map(str::to_owned).filter(|t| !t.trim().is_empty())));
    set("container-title", first(&["citation_journal_title", "citation_conference_title", "citation_inbook_title", "prism.publicationname"]).or(site));
    set("volume", first(&["citation_volume", "prism.volume"]));
    set("issue", first(&["citation_issue", "prism.number"]));
    set("publisher", first(&["citation_publisher", "dc.publisher"]));
    set("page", first(&["citation_firstpage"]).map(|a| match first(&["citation_lastpage"]) { Some(b) if b != a => format!("{a}-{b}"), _ => a }));
    set("URL", Some(url.split('#').next().unwrap_or(url).to_owned()));
    let people: Vec<Value> = tags.iter().filter(|(k, _)| *k == "citation_author" || (!paper && matches!(*k, "author" | "dc.creator"))).flat_map(|(_, v)| v.split(';')).map(str::trim).filter(|v| !v.is_empty() && !v.starts_with("http")).map(name_of).collect();
    out.insert("author".into(), people.into());
    if let Some(when) = first(&["citation_publication_date", "citation_date", "citation_online_date", "prism.publicationdate", "dc.date", "article:published_time"]) {
        out.insert("issued".into(), json!({ "raw": when }));
    }
    let kind = if tags.iter().any(|(k, _)| *k == "citation_conference_title") { "paper-conference" } else if tags.iter().any(|(k, _)| *k == "citation_journal_title") { "article-journal" } else if paper { "article" } else { "webpage" };
    out.insert("type".into(), kind.into());
    if kind == "webpage" {
        out.insert("accessed".into(), json!({ "raw": chrono::Local::now().format("%Y-%m-%d").to_string() }));
    }
    if let Some(doi) = doi {
        match by_doi(&doi) {
            Ok(found) => return Ok(found),
            // The record can't be had now: the page's own words still make a reference.
            Err(e) if !paper => return Err(e),
            Err(_) => { out.insert("DOI".into(), doi.into()); }
        }
    }
    cleaned(&Value::Object(out)).map(Value::Object).ok_or_else(|| "that page does not say what it is".into())
}

/// "Whittingham, M. Stanley" or "M. Stanley Whittingham", as pages write them.
fn name_of(said: &str) -> Value {
    if let Some((family, given)) = said.split_once(',') {
        return json!({ "family": family.trim(), "given": given.trim() });
    }
    match said.rsplit_once(' ') {
        // More than a few words is a group ("World Health Organization Expert Committee").
        Some((given, family)) if said.split_whitespace().count() <= 4 => json!({ "family": family, "given": given.trim() }),
        _ => json!({ "literal": said }),
    }
}

/// What the person typed or pasted: a DOI, an arXiv number or a link gives one paper; other words, papers to choose from.
pub fn look_up(said: &str) -> Result<Value, String> {
    let said = said.trim();
    if said.is_empty() {
        return Err("say which paper: its title, DOI or link".into());
    }
    if let Some(doi) = doi_in(said).or_else(|| arxiv_in(said).map(|id| format!("10.48550/arxiv.{id}"))) {
        return Ok(json!({ "paper": by_doi(&doi)? }));
    }
    if let Ok(address) = url::Url::parse(said)
        && matches!(address.scheme(), "http" | "https")
    {
        let (status, body) = get(address.as_str(), "text/html,application/xhtml+xml")?;
        if status >= 400 {
            return Err("that page did not let Mobius read it. Open it in the Browser, then cite it from there".into());
        }
        return Ok(json!({ "paper": from_page(&page_said(address.as_str(), &body))? }));
    }
    Ok(json!({ "choices": by_words(said)? }))
}

/// Letters and numbers alone, so that a colon or a small mark is no difference.
fn squeezed(s: &str) -> String {
    let mut out = String::new();
    let mut tag = false;
    for c in s.chars() {
        match c {
            '<' => tag = true,
            '>' if tag => tag = false,
            c if !tag && c.is_alphanumeric() => out.extend(c.to_lowercase()),
            _ => {}
        }
    }
    out
}

/// Whether two titles are one paper's: the same, or one with its subtitle.
fn same_title(a: &str, b: &str) -> bool {
    let (a, b) = (squeezed(a), squeezed(b));
    let (short, long) = if a.len() <= b.len() { (&a, &b) } else { (&b, &a) };
    // A withdrawn paper's record often says so before its title.
    short.chars().count() >= 8 && (long.starts_with(short.as_str()) || long.ends_with(short.as_str())) || a == b
}

/// Holds a paper of the library against the public records: `right`; `none`, no record has its DOI; `other`, its DOI is
/// another paper's (`is`: that one's title); `withdrawn` or `doubted`, by a notice registered about it; `unfound`, no DOI
/// and nothing by its title; `unknown`, no answer now.
pub fn held(paper: &Value) -> Value {
    let id = &paper["id"];
    let title = paper["title"].as_str().unwrap_or_default();
    let say = |state: &str| json!({ "id": id, "title": title, "state": state });
    let Some(doi) = paper["DOI"].as_str() else {
        let first = paper["author"][0]["family"].as_str().unwrap_or_default();
        return match by_words(&format!("{title} {first}")) {
            Ok(found) => match found.iter().find(|f| same_title(f["title"].as_str().unwrap_or_default(), title)) {
                Some(f) => f["DOI"].as_str().filter(|d| withdrawn(d) == Some("withdrawn")).map_or_else(|| say("right"), |_| say("withdrawn")),
                None => say("unfound"),
            },
            Err(_) => say("unknown"),
        };
    };
    match by_doi(doi) {
        Ok(found) => {
            let is = found["title"].as_str().unwrap_or_default();
            if !is.is_empty() && !title.is_empty() && !same_title(is, title) {
                let mut other = say("other");
                other["is"] = json!(is);
                return other;
            }
            say(withdrawn(doi).unwrap_or("right"))
        }
        Err(e) if e.starts_with("there is no paper") => say("none"),
        Err(_) => say("unknown"),
    }
}

/// What a notice about the paper says of it: Crossref keeps publishers' own and Retraction Watch's together.
fn withdrawn(doi: &str) -> Option<&'static str> {
    let url = format!("{}/works?rows=10&filter=updates:{}", base("crossref"), escaped(doi));
    let (status, body) = get(&url, "application/json").ok()?;
    let said: Value = serde_json::from_str(&body).ok().filter(|_| status == 200)?;
    let kinds: Vec<&str> = said["message"]["items"]
        .as_array()?
        .iter()
        .flat_map(|i| i["update-to"].as_array().into_iter().flatten())
        .filter(|u| u["DOI"].as_str().is_some_and(|d| d.eq_ignore_ascii_case(doi)))
        .filter_map(|u| u["type"].as_str())
        .collect();
    let any = |of: &[&str]| kinds.iter().any(|k| of.contains(&k.replace('-', "_").as_str()));
    if any(&["retraction", "withdrawal", "removal"]) { Some("withdrawn") } else { any(&["expression_of_concern"]).then_some("doubted") }
}

/// The paper a PDF is, by the DOI or arXiv number on its first pages. A paper without one is looked for by its first
/// lines, for the person to say which it is.
pub fn from_pdf(name: &str, bytes: &[u8]) -> Result<Value, String> {
    let read = mobius_workspace::reading::read_bytes(name, bytes, Some("1-2")).or_else(|_| mobius_workspace::reading::read_bytes(name, bytes, Some("1")));
    let lines: Vec<String> = read.map(|r| r.lines.iter().map(mobius_workspace::reading::Line::text).collect()).unwrap_or_default();
    let text = lines.join("\n");
    // A number there can be of a paper it cites, so the record's title must be on these pages too.
    let here = squeezed(&text);
    let first = &text[..text.find("\nReferences\n").unwrap_or(text.len())];
    if let Some(doi) = doi_in(first).or_else(|| arxiv_in(first).map(|id| format!("10.48550/arxiv.{id}")))
        && let Ok(paper) = by_doi(&doi)
    {
        let title = squeezed(paper["title"].as_str().unwrap_or_default());
        let start: String = title.chars().take(40).collect();
        if !start.is_empty() && here.contains(&start) {
            return Ok(json!({ "paper": paper }));
        }
    }
    let title: String = lines.iter().map(|l| l.trim()).filter(|l| l.chars().filter(|c| c.is_alphabetic()).count() > 8).take(3).collect::<Vec<_>>().join(" ");
    let stem = name.rsplit('/').next().unwrap_or(name);
    let stem = stem.strip_suffix(".pdf").or_else(|| stem.strip_suffix(".PDF")).unwrap_or(stem);
    let choices = by_words(if title.is_empty() { stem } else { &title }).unwrap_or_default();
    Ok(json!({ "choices": choices, "title": stem }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_paper_of_openalex_is_read_with_its_abstract() {
        let work = json!({ "id": "https://openalex.org/W1", "doi": null, "display_name": "Swings  in air", "publication_year": 2019, "is_retracted": false, "abstract_inverted_index": { "drag": [1, 4], "The": [0], "is": [2], "real": [3] } });
        assert_eq!(survey_paper(&work).unwrap(), json!({ "title": "Swings in air", "url": "https://openalex.org/W1", "year": 2019, "text": "The drag is real drag", "withdrawn": false }));
        assert_eq!(survey_paper(&json!({ "id": "https://openalex.org/W2", "display_name": null })), None);
        assert_eq!(abstract_of(&Value::Null), "");
    }

    #[test]
    fn a_title_is_known_by_its_words() {
        assert!(same_title("Growth of <i>E. coli</i> in air", "Growth of E. coli in Air"));
        assert!(same_title("Building better batteries", "Building Better Batteries: a review"));
        assert!(same_title("Building better batteries", "RETRACTED: Building better batteries"));
        assert!(!same_title("Building better batteries", "Lithium batteries and cathode materials"));
        assert!(!same_title("Cells", "Cells of the liver"));
    }

    #[test]
    fn a_page_says_what_paper_it_is() {
        let html = r#"<html><head><title>x</title><meta name="citation_title" content="Building better batteries"><meta name="citation_author" content="Armand, M."><meta name="citation_author" content="J.-M. Tarascon"><meta name="citation_journal_title" content="Nature"><meta name="citation_volume" content="451"><meta name="citation_firstpage" content="652"><meta name="citation_lastpage" content="657"><meta name="citation_publication_date" content="2008/02/07"></head></html>"#;
        let paper = from_page(&page_said("https://example.org/paper#s2", html)).unwrap();
        assert_eq!(paper["type"], "article-journal");
        assert_eq!(paper["author"], json!([{ "family": "Armand", "given": "M." }, { "family": "Tarascon", "given": "J.-M." }]));
        assert_eq!((paper["page"].as_str(), paper["URL"].as_str()), (Some("652-657"), Some("https://example.org/paper")));
        assert_eq!(paper["issued"], json!({ "date-parts": [[2008, 2, 7]] }));
    }

    #[test]
    fn a_page_that_is_not_a_paper_is_cited_as_a_page() {
        let html = r#"<title>Cell prices fall again</title><meta property="og:site_name" content="Grid News"><meta name="author" content="Grid News Desk Staff Reporting Team"><meta property="article:published_time" content="2026-03-04T10:00:00Z">"#;
        let page = from_page(&page_said("https://example.org/news", html)).unwrap();
        assert_eq!((page["type"].as_str(), page["title"].as_str(), page["container-title"].as_str()), (Some("webpage"), Some("Cell prices fall again"), Some("Grid News")));
        assert!(page["accessed"].is_object());
        assert_eq!(page["author"][0]["literal"], "Grid News Desk Staff Reporting Team");
    }
}
