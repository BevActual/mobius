//! Looks over a notebook (docs/agent/notebook.md): lines that would run together, cells that are not ones, and files,
//! databases and workbooks its cells read that are not there. How the file is read is in
//! apps/desktop/src/apps/code/code-notebook.ts.

use crate::apps::{Changed, looked::{self, Found, list, quoted, words}};
use serde_json::Value;

pub fn after_change(c: &Changed) -> Option<String> {
    let beside = c.root.join(c.path.rsplit_once('/').map_or("", |(dir, _)| dir));
    let there = |what: What, name: &str| match what {
        What::File => beside.join(name).exists(),
        What::Database => ["sqlite", "list.json"].iter().any(|ext| c.root.join("databases").join(format!("{name}.{ext}")).is_file()),
        What::Workbook => c.root.join("sheets").join(name).is_dir(),
    };
    looked::json(c, "a notebook", |nb| look(nb, &there))
}

#[derive(Clone, Copy, PartialEq)]
enum What {
    File,
    Database,
    Workbook,
}

fn look(nb: &Value, there: &dyn Fn(What, &str) -> bool) -> Found {
    let mut f = Found::default();
    if !nb["cells"].is_array() {
        f.wrong("There is no cells list, so it does not open as a notebook.");
        return f;
    }
    looked::ids(nb, &[("cells", "cell")], &mut f);
    if nb["nbformat"].as_f64() != Some(4.0) {
        f.wrong("nbformat has to be 4 (and nbformat_minor 5), or Jupyter does not open it.");
    }
    let mut written = String::new();
    for cell in list(nb, "cells") {
        let who = format!("Cell {}", words(cell, "id"));
        let kind = words(cell, "cell_type");
        if !["markdown", "code", "raw"].contains(&kind) {
            f.wrong(format!("{who}: cell_type can't be {}; use markdown or code.", quoted(kind)));
        }
        let source = match &cell["source"] {
            Value::String(s) => s.clone(),
            Value::Array(lines) => {
                // Each line carries its own end: without it, two lines of code become one.
                if let Some(at) = lines.iter().rev().skip(1).rev().position(|l| l.as_str().is_some_and(|l| !l.ends_with('\n'))) {
                    let line = lines[at].as_str().unwrap_or("");
                    f.wrong(format!("{who}: the line {} does not end in \\n, so it runs on into the next. Every line but the last ends in \\n.", quoted(line)));
                }
                lines.iter().filter_map(Value::as_str).collect()
            }
            _ => {
                f.wrong(format!("{who} has no source, so it is empty."));
                continue;
            }
        };
        if kind != "code" { continue; }
        if let Some(chart) = cell["metadata"]["mobius"].get("chart") {
            looked::one_of(chart, "kind", &["column", "line", "area"], &who, &mut f);
            if words(chart, "x").is_empty() || list(chart, "y").is_empty() {
                f.wrong(format!("{who}: its chart needs x, a column, and y, a list of columns."));
            }
        }
        if let Some(rest) = source.trim_start().strip_prefix("%%sql") {
            let of = rest.lines().next().unwrap_or("").trim();
            match of.strip_prefix("sheet:").map(str::trim) {
                Some(book) if !there(What::Workbook, book) => f.wrong(format!("{who} reads the workbook {}, which is not in Sheets.", quoted(book))),
                None if of.is_empty() => f.wrong(format!("{who} does not say which database it asks: write %%sql and its name.")),
                None if !there(What::Database, of) => f.wrong(format!("{who} asks the database {}, which is not in Database.", quoted(of))),
                _ => {}
            }
            continue;
        }
        for name in read_by(&source) {
            // An earlier cell, or this one, may be what makes it.
            if !there(What::File, &name) && !written.contains(&name) && source.matches(name.as_str()).count() < 2 {
                f.open(format!("{who} reads {name}, which is not in the notebook's folder."));
            }
        }
        written.push_str(&source);
    }
    f
}

/// The plain file names a cell reads with pandas or opens to read.
fn read_by(source: &str) -> Vec<String> {
    let mut out = Vec::new();
    for call in ["read_csv(", "read_excel(", "read_json(", "readFileSync(", "open("] {
        for (i, _) in source.match_indices(call) {
            let rest = source[i + call.len()..].trim_start();
            let Some(mark) = rest.chars().next().filter(|c| matches!(c, '\'' | '"')) else { continue };
            let Some((name, after)) = rest[1..].split_once(mark) else { continue };
            let writes = call == "open(" && after.split(')').next().is_some_and(|a| a.contains(['w', 'a', 'x']) && a.contains(['\'', '"']));
            if !writes && !name.contains("://") && !name.starts_with(['/', '~']) && !name.contains(['{', ':']) && !name.is_empty() {
                out.push(name.to_owned());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::example;
    use serde_json::json;

    #[test]
    fn what_the_guide_shows_passes() {
        assert_eq!(look(&example(include_str!("../../../../../docs/agent/notebook.md")), &|_, _| true), Found::default());
    }

    #[test]
    fn lines_that_run_together_and_what_is_not_there_are_told() {
        let code = |id: &str, source: Value| json!({ "id": id, "cell_type": "code", "metadata": {}, "execution_count": null, "outputs": [], "source": source });
        let nb = json!({ "nbformat": 4, "cells": [
            code("a", json!(["import pandas as pd", "df = pd.read_csv('sales.csv')"])),
            code("b", json!(["%%sql shop\n", "SELECT 1"])),
            code("c", json!("with open('out.csv', 'w') as f:\n    f.write('a')\n")),
            code("d", json!("pd.read_csv(\"out.csv\")")),
            code("e", json!("pd.read_csv('https://example.com/a.csv')")),
            { "id": "f", "cell_type": "text", "source": [] },
        ] });
        let found = look(&nb, &|_, _| false);
        assert_eq!(found.open, ["Cell a reads sales.csv, which is not in the notebook's folder."]);
        assert_eq!(found.wrong.len(), 3, "{found:?}");
        assert!(found.wrong[0].contains("\"import pandas as pd\" does not end in \\n") && found.wrong[1].contains("the database \"shop\"") && found.wrong[2].contains("can't be \"text\""), "{found:?}");
    }
}
