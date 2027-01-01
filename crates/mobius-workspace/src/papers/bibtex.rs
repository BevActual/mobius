//! Papers written out as BibTeX, for a folder others can repeat (docs/guide/a-folder-others-can-repeat.md): the keys are
//! those the document cites, so a paper built from its Markdown or LaTeX finds them.
use serde_json::Value;

use super::{Papers, Res, cites_in, parts, year_of};

/// Letters LaTeX would take for its own marks.
fn safe(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut tag = false;
    for c in s.chars() {
        match c {
            '<' => tag = true,
            '>' if tag => tag = false,
            _ if tag => {}
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => { out.push('\\'); out.push(c); }
            '\\' => out.push_str("\\textbackslash{}"),
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            _ => out.push(c),
        }
    }
    out
}

fn people(v: &Value) -> String {
    let name = |p: &Value| {
        let of = |k: &str| p[k].as_str().map(safe).filter(|s| !s.trim().is_empty());
        if let Some(whole) = of("literal") {
            // A group's name in braces, so that "and" in it does not make two people of it.
            return Some(format!("{{{whole}}}"));
        }
        let family = [of("non-dropping-particle"), of("dropping-particle"), of("family")].into_iter().flatten().collect::<Vec<_>>().join(" ");
        (!family.is_empty()).then(|| [Some(family), of("suffix"), of("given")].into_iter().flatten().collect::<Vec<_>>().join(", "))
    };
    v.as_array().into_iter().flatten().filter_map(name).collect::<Vec<_>>().join(" and ")
}

/// One paper as a BibTeX entry.
fn entry(paper: &Value) -> String {
    let text = |k: &str| match &paper[k] { Value::String(s) => s.trim().to_owned(), Value::Number(n) => n.to_string(), _ => String::new() };
    let kind = match paper["type"].as_str().unwrap_or_default() {
        "article-journal" | "article-magazine" | "article-newspaper" => "article",
        "book" => "book",
        "chapter" => "incollection",
        "paper-conference" => "inproceedings",
        "thesis" => "phdthesis",
        "report" => "techreport",
        _ => "misc",
    };
    let holder = match kind { "article" => "journal", "incollection" | "inproceedings" => "booktitle", _ => "howpublished" };
    let by = match kind { "phdthesis" => "school", "techreport" => "institution", _ => "publisher" };
    let mut lines = vec![];
    // The title's own capitals are kept.
    let mut set = |k: &str, v: String, whole: bool| if !v.is_empty() { lines.push(if whole { format!("  {k} = {{{{{v}}}}}") } else { format!("  {k} = {{{v}}}") }); };
    set("title", safe(&text("title")), true);
    set("author", people(&paper["author"]), false);
    set("editor", people(&paper["editor"]), false);
    set("year", paper.as_object().and_then(year_of).map(|y| y.to_string()).unwrap_or_default(), false);
    set(holder, safe(&text("container-title")), false);
    set("volume", safe(&text("volume")), false);
    set("number", safe(&text("issue")), false);
    set("pages", safe(&text("page")).replace(['–', '-'], "--").replace("----", "--"), false);
    set(by, safe(&text("publisher")), false);
    set("edition", safe(&text("edition")), false);
    set("isbn", text("ISBN"), false);
    set("doi", text("DOI"), false);
    set("url", if text("DOI").is_empty() { text("URL").replace(['{', '}'], "") } else { String::new() }, false);
    format!("@{kind}{{{},\n{}\n}}\n", paper["id"].as_str().unwrap_or("paper"), lines.join(",\n"))
}

impl Papers {
    /// The papers a document cites, as BibTeX in the order they come, and how many there are.
    pub fn cited_bibtex(&self, markdown: &str) -> Res<(String, usize)> {
        let mut keys: Vec<String> = vec![];
        for key in cites_in(markdown).iter().flat_map(|r| parts(&markdown[r.start + 1..r.end - 1])).map(|p| p.key) {
            if !keys.contains(&key) {
                keys.push(key);
            }
        }
        if keys.is_empty() {
            return Ok((String::new(), 0));
        }
        let all = self.list()?;
        let found: Vec<String> = keys.iter().filter_map(|k| all.as_array()?.iter().find(|p| p["id"] == k.as_str()).map(entry)).collect();
        Ok((found.join("\n"), found.len()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_paper_is_written_and_read_back_the_same() {
        let p = json!({ "id": "nelson1986", "type": "article-journal", "title": "The pendulum: Rich physics & <i>more</i>", "author": [{ "family": "Nelson", "given": "Robert A." }, { "family": "Berg", "given": "A.", "non-dropping-particle": "van den" }, { "literal": "Science and Co" }], "issued": { "date-parts": [[1986, 2]] }, "container-title": "American Journal of Physics", "volume": "54", "issue": "2", "page": "112-121", "DOI": "10.1119/1.14703" });
        let text = entry(&p);
        assert!(text.starts_with("@article{nelson1986,\n  title = {{The pendulum: Rich physics \\& more}},\n  author = {Nelson, Robert A. and van den Berg, A. and {Science and Co}},\n  year = {1986},\n"), "{text}");
        assert!(text.contains("  pages = {112--121},\n") && text.contains("doi = {10.1119/1.14703}"));
        let (key, back) = super::super::read_bibtex(&text).unwrap().remove(0);
        assert_eq!(key.as_deref(), Some("nelson1986"));
        assert_eq!((&back["title"], &back["page"], &back["volume"]), (&json!("The pendulum: Rich physics & more"), &json!("112-121"), &json!("54")));
        assert_eq!(back["author"].as_array().unwrap().len(), 3);
    }
}
