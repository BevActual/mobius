use super::*;
use serde_json::json;

const SQL: &str = "%%sql sheet:Pendulum\nSELECT Length, Squared FROM Lengths WHERE Length > 0.25;";

fn notebook(cells: &[(&str, &str, Value)]) -> String {
    json!({ "nbformat": 4, "nbformat_minor": 5, "metadata": { "kernelspec": { "name": "python3" } },
        "cells": cells.iter().map(|(id, code, outputs)| json!({ "id": id, "cell_type": "code", "metadata": {}, "execution_count": 1, "source": code, "outputs": outputs })).collect::<Vec<_>>() }).to_string()
}

struct Desk { _dir: tempfile::TempDir, ws: PathBuf, sheets: Sheets, papers: mobius_workspace::papers::Papers, kernels: Notebooks }
impl Desk {
    fn new(cells: &[(&str, &str, Value)]) -> Desk {
        let dir = tempfile::tempdir().unwrap();
        let ws = dir.path().join("workspace");
        let put = |p: &str, t: &str| { let f = ws.join(p); std::fs::create_dir_all(f.parent().unwrap()).unwrap(); std::fs::write(f, t).unwrap(); };
        put("sheets/Pendulum/Lengths.csv", "Length,Time,Squared\n0.2,0.9,=B2^2\n0.3,1.1,=B3^2\n0.4,1.3,=B4^2\n");
        put("notebooks/Lab/Fit.ipynb", &notebook(cells));
        put("notebooks/Lab/readings.csv", "a\n1\n2\n");
        put("notebooks/Lab/swing.py", "import json\ndef g(n):\n    return 9.8 + n\n");
        put("notebooks/Lab/unused.csv", "private\n");
        put("papers/library.json", &json!([{ "id": "nelson1986", "type": "article-journal", "title": "The pendulum", "author": [{ "family": "Nelson", "given": "R." }], "issued": { "date-parts": [[1986]] } }, { "id": "other", "type": "book", "title": "Not cited" }]).to_string());
        Desk { sheets: Sheets::new(&ws, dir.path().join("kept")), papers: mobius_workspace::papers::Papers::new(&ws), kernels: Notebooks::default(), ws, _dir: dir }
    }
    fn repeat(&self) -> Repeat<'_> {
        Repeat { workspace: self.ws.clone(), sheets: &self.sheets, papers: &self.papers, kernels: &self.kernels }
    }
}
fn paper(number: &str) -> String {
    format!("# Gravity\n\nIt is <!-- from: {{\"path\":\"notebooks/Lab/Fit.ipynb\",\"cell\":\"c\",\"near\":\"g =\",\"was\":\"{number}\"}} -->{number}<!-- /from --> m/s² [@nelson1986].\n\nThe longest was <!-- from: {{\"path\":\"sheets/Pendulum/Lengths.csv\",\"at\":\"A4\",\"row\":\"\",\"col\":\"Length\",\"was\":\"0.4\"}} -->0.4<!-- /from --> m.\n")
}
const CODE: &str = "import swing\nn = len(open('readings.csv').read().split()) - 3\nprint('g =', swing.g(n))";

#[test]
fn the_folder_holds_what_the_paper_stands_on_and_nothing_else() {
    let d = Desk::new(&[("a", SQL, json!([])), ("c", CODE, json!([]))]);
    let plan = d.repeat().plan(&paper("9.8")).unwrap();
    assert_eq!((&plan["notebooks"], &plan["sheets"], &plan["papers"], &plan["numbers"]), (&json!(["Fit"]), &json!(["Pendulum"]), &json!(1), &json!(2)));
    assert_eq!(plan["files"], json!(["readings.csv", "swing.py"]));
    assert_eq!(plan["needs"]["packages"], json!([]), "{plan}");
    assert!(plan["needs"]["python"].as_str().unwrap().starts_with('3'));

    let saved = d.repeat().save(&paper("9.8"), "Gravity", vec![("Gravity.docx".into(), b"word".to_vec())], Some("Tried.")).unwrap();
    let at = d.ws.join(saved["saved"].as_str().unwrap());
    let mut names: Vec<String> = std::fs::read_dir(&at).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    names.sort();
    assert_eq!(names, ["Fit.ipynb", "Gravity.docx", "README.md", "data", "mobius_tables.py", "readings.csv", "references.bib", "swing.py"]);
    // The values worked out, not the formulas.
    assert!(std::fs::read_to_string(at.join("data/Pendulum/Lengths.csv")).unwrap().starts_with("Length,Time,Squared\n0.2,0.9,0.81\n"));
    let book = std::fs::read_to_string(at.join("Fit.ipynb")).unwrap();
    assert!(book.contains("from mobius_tables import sheet_sql") && !book.contains("%%sql"));
    let bib = std::fs::read_to_string(at.join("references.bib")).unwrap();
    assert!(bib.contains("@article{nelson1986") && !bib.contains("Not cited"));
    assert!(std::fs::read_to_string(at.join("README.md")).unwrap().contains("Tried."));
    // Another time it stands beside the first, and nothing half made is left.
    assert_eq!(d.repeat().save(&paper("9.8"), "Gravity", vec![], None).unwrap()["name"], "Gravity 2");
    assert_eq!(std::fs::read_dir(d.ws.join("Exports")).unwrap().count(), 2);
}

#[test]
fn it_is_tried_in_an_empty_folder_and_its_numbers_and_figures_held_against_what_comes_out() {
    let d = Desk::new(&[("a", SQL, json!([])), ("c", CODE, json!([]))]);
    assert_eq!(d.repeat().check(&paper("9.8"), "t").unwrap(), json!({ "ok": true, "numbers": 2, "differ": [], "figures": 0, "redrawn": 0 }));
    let got = d.repeat().check(&paper("9.5"), "t").unwrap();
    assert_eq!((&got["numbers"], &got["differ"][0]["was"], &got["differ"][0]["now"]), (&json!(1), &json!("9.5"), &json!("9.8")));
    // A figure that was there when it was kept and isn't drawn now.
    let withed = format!("{}\n![Fit](<Paper files/f.png>)\n<!-- picture: width 50; from notebooks/Lab/Fit.ipynb c 0 x1 -->\n", paper("9.8"));
    assert_eq!(d.repeat().check(&withed, "t").unwrap()["redrawn"], 1);
    // What isn't in the folder isn't found, however it is asked for.
    let d = Desk::new(&[("c", "name = 'un' + 'used.csv'\nprint('g =', len(open(name).read()))", json!([]))]);
    let got = d.repeat().check(&paper("8"), "t").unwrap();
    assert_eq!((&got["error"]["name"], &got["error"]["cell"]), (&json!("FileNotFoundError"), &json!(1)));
}

#[test]
fn what_others_wont_have_is_said() {
    let rows = json!([{ "output_type": "execute_result", "data": { "application/vnd.dataresource+json": { "schema": { "fields": [{ "name": "id" }, { "name": "city" }] }, "data": [{ "id": 1, "city": "Oslo, NO" }, { "id": 2, "city": null }], "total": 9 } } }]);
    let d = Desk::new(&[("a", "%%sql shop\nSELECT * FROM orders", rows), ("c", "import a_package_nobody_has\nopen('/etc/hostname')\nopen('../Other/x.csv')", json!([]))]);
    std::fs::create_dir_all(d.ws.join("notebooks/Other")).unwrap();
    std::fs::write(d.ws.join("notebooks/Other/x.csv"), "x").unwrap();
    let plan = d.repeat().plan(&paper("1")).unwrap();
    let notes = plan["notes"].to_string();
    for says in ["Only the first 2 of 9 rows of a query on shop", "Fit reads ../Other/x.csv, which is outside", "a_package_nobody_has isn’t installed"] {
        assert!(notes.contains(says), "{says}: {notes}");
    }
    assert!(!Path::new("/etc/hostname").is_file() || notes.contains("Fit reads /etc/hostname"));
    let folder = d.repeat().folder(&paper("1")).unwrap();
    let (_, From::Made(rows)) = folder.files.iter().find(|f| f.0 == "data/Fit shop query 1.csv").unwrap() else { panic!() };
    assert_eq!(String::from_utf8_lossy(rows), "id,city\n1,\"Oslo, NO\"\n2,\n");
}

/// The helper beside a notebook answers a query as Mobius did (data/sheet_sql.rs).
#[test]
fn the_helper_reads_sheets_as_sql_cells_do() {
    let d = Desk::new(&[]);
    std::fs::write(d.ws.join("sheets/Pendulum/Odd.csv"), "x,,b,b\n,,,\n1,2,007,1_0\n-3.5,n/a,,1e3\n").unwrap();
    let here = tempfile::tempdir().unwrap();
    std::fs::write(here.path().join(TABLES_FILE), TABLES).unwrap();
    let all = d.sheets.values("Pendulum").unwrap();
    for (sheet, rows) in &all {
        let f = here.path().join(format!("data/Pendulum/{sheet}.csv"));
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(f, csv(rows)).unwrap();
    }
    for q in ["SELECT * FROM Odd", "SELECT * FROM lengths ORDER BY Squared DESC", "SELECT COUNT(*) AS n, SUM(\"Length\") AS s FROM \"Lengths!A1:B3\"", "SELECT * FROM [Odd!B3:D4]", "SELECT 'Odd!A1:B2' AS t, x FROM Odd"] {
        let ours = crate::data::sheet_sql::query(&all, q, 100, std::time::Duration::from_secs(5)).unwrap();
        let code = format!("import json, mobius_tables\nt = mobius_tables.sheet_sql('Pendulum', {})\nprint(json.dumps({{'columns': t.columns, 'rows': [[r[c] for c in t.columns] for r in t]}}))", python(q));
        let got = d.kernels.run_in(here.path(), "h", Lang::Python, &code);
        let theirs: Value = serde_json::from_str(got["stdout"].as_str().unwrap()).unwrap_or_else(|_| panic!("{got}"));
        assert_eq!((&theirs["columns"], &theirs["rows"]), (&ours["columns"], &ours["rows"]), "{q}");
    }
}
