//! A document's shape: what goes wrong in Markdown that a person sees once it is laid out.
use super::{Finding, Severity};

fn cells(line: &str) -> usize {
    let t = line.trim();
    let t = t.strip_prefix('|').unwrap_or(t);
    let t = t.strip_suffix('|').unwrap_or(t);
    // A `|` written as `\|` is part of a cell.
    t.replace("\\|", "").split('|').count()
}

fn is_rule(line: &str) -> bool {
    let t = line.trim().trim_matches('|');
    !t.is_empty() && t.split('|').all(|c| {
        let c = c.trim();
        c.len() >= 3 && c.trim_matches(':').chars().all(|x| x == '-')
    })
}

fn finding(kind: &'static str, severity: Severity, said: String, fix: &str) -> Finding {
    Finding { page: 0, kind, severity, ids: Vec::new(), said, fix: fix.into(), at: None }
}

pub fn check(markdown: &str, exists: &dyn Fn(&str) -> bool) -> Vec<Finding> {
    let mut out = Vec::new();
    let lines: Vec<&str> = markdown.lines().collect();
    let mut fenced = false;
    let mut last_level = 0usize;
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let t = line.trim();
        if t.starts_with("```") || t.starts_with("~~~") {
            fenced = !fenced;
            i += 1;
            continue;
        }
        if fenced {
            i += 1;
            continue;
        }
        let hashes = t.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&hashes) && (t.len() == hashes || t[hashes..].starts_with(' ')) {
            let words = t[hashes..].trim();
            if words.is_empty() {
                out.push(finding("empty-heading", Severity::Problem, format!("Line {}: a heading with no words.", i + 1), "Give it words or remove it."));
            }
            if last_level > 0 && hashes > last_level + 1 {
                out.push(finding("heading-skip", Severity::Note, format!("Line {}: “{}” jumps from a level {last_level} heading to level {hashes}, so the outline skips a level.", i + 1, words), "Use the next level down."));
            }
            last_level = hashes;
        }
        // A table: a header, its rule, then rows.
        if t.contains('|') && lines.get(i + 1).is_some_and(|n| is_rule(n)) {
            let want = cells(t);
            let start = i;
            i += 2;
            while i < lines.len() && lines[i].contains('|') && !lines[i].trim().is_empty() {
                let got = cells(lines[i]);
                if got != want {
                    out.push(finding("ragged-table", Severity::Problem, format!("Line {}: this table row has {got} cell{} but the table (from line {}) has {want} columns, so it shows out of line.", i + 1, if got == 1 { "" } else { "s" }, start + 1), "Give every row the same number of cells."));
                }
                i += 1;
            }
            continue;
        }
        // Pictures kept beside the document.
        let mut rest = line;
        while let Some(at) = rest.find("![") {
            rest = &rest[at + 2..];
            let Some(close) = rest.find("](") else { break };
            let after = &rest[close + 2..];
            let Some(end) = after.find(')') else { break };
            let src = after[..end].split_whitespace().next().unwrap_or("").trim_matches(['<', '>']);
            let remote = src.contains("://") || src.starts_with("data:");
            if !src.is_empty() && !remote && !exists(src) {
                out.push(finding("missing-picture", Severity::Problem, format!("Line {}: the picture {src} is not there, so it shows as a broken picture.", i + 1), "Point it at a picture in the document's folder, or remove it."));
            }
            rest = &after[end..];
        }
        if t.split_whitespace().count() > 250 {
            out.push(finding("long-paragraph", Severity::Note, format!("Line {}: one paragraph of {} words, hard to read in one block.", i + 1, t.split_whitespace().count()), "Break it into shorter paragraphs."));
        }
        i += 1;
    }
    out
}
