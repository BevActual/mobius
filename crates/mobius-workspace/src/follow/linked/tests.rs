use super::*;

struct Desk {
    dir: tempfile::TempDir,
    sheets: Sheets,
}

impl Desk {
    fn new() -> Desk {
        let dir = tempfile::tempdir().unwrap();
        let sheets = Sheets::new(dir.path().join("work"), dir.path().join("store"));
        Desk { dir, sheets }
    }
    fn put(&self, path: &str, text: &str) {
        let file = self.dir.path().join("work").join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    fn link(&self, asked: &Value) -> Value {
        source(&self.sheets, asked).unwrap()
    }
    fn held(&self, from: &Value, text: &str) -> Value {
        // A file written by another program is read again.
        let sheets = Sheets::new(self.dir.path().join("work"), self.dir.path().join("store"));
        held(&self.dir.path().join("work"), &sheets, from, text)
    }
}

const COSTS: &str = "sheets/P2 budget/Costs.csv";

#[test]
fn a_number_from_a_sheet_keeps_up_with_its_cell() {
    let d = Desk::new();
    d.put(COSTS, "Item,Qty,Cost\nPacks,10,9000\nPaint,2,40\nTotal,,=SUM(C2:C3)\n");
    let total = d.link(&json!({ "path": COSTS, "at": "C4" }));
    assert_eq!(total, json!({ "path": COSTS, "at": "C4", "row": "Total", "col": "Cost", "was": "9040" }));
    assert!(d.held(&total, "$9,040")["to"].is_null());
    // A cost changes and a row is put in: the total is one lower, and says something else.
    d.put(COSTS, "Item,Qty,Cost\nPacks,10,9500\nPaint,2,40\nTape,1,12.5\nTotal,,=SUM(C2:C4)\n");
    let now = d.held(&total, "$9,040");
    assert_eq!((now["to"].as_str(), &now["source"]["row"]), (Some("$9,552.50"), &json!(5)));
    // Its column renamed is still its place; its sheet gone is gone.
    d.put(COSTS, "Item,Qty,Price\nPacks,10,9000\nPaint,2,40\nTotal,,=SUM(C2:C3)\n");
    assert!(d.held(&total, "9,040")["to"].is_null() && d.held(&total, "9,040")["gone"].is_null());
    d.put(COSTS, "Name,Price\nAna,3\n");
    assert_eq!(d.held(&total, "9,040"), json!({ "gone": true }));
    for path in ["sheets/../../secret/a.csv", "docs/a.md", "notebooks/../a.ipynb"] {
        assert_eq!(d.held(&json!({ "path": path, "at": "A1", "near": "" }), "1"), json!({ "gone": true }));
    }
}

#[test]
fn a_number_a_notebook_printed_keeps_up_with_the_next_run() {
    let d = Desk::new();
    let book = |id: &str, text: &str| json!({ "cells": [{ "id": "a", "outputs": [] }, { "id": id, "outputs": [{ "output_type": "stream", "text": ["Fit done\n", text] }] }] }).to_string();
    let path = "notebooks/Lab/Pendulum.ipynb";
    d.put(path, &book("fit", "g = 9.4712 ± 0.2314 m/s2"));
    let line = "g = 9.4712 ± 0.2314 m/s2";
    let g = d.link(&json!({ "path": path, "cell": "fit", "line": line, "start": 4 }));
    let off = d.link(&json!({ "path": path, "cell": "fit", "line": line, "start": 13 }));
    assert_eq!((g["near"].as_str(), g["was"].as_str(), off["near"].as_str(), off["was"].as_str()), (Some("g ="), Some("9.4712"), Some("g = # ±"), Some("0.2314")));
    assert!(d.held(&g, "9.47")["to"].is_null());
    d.put(path, &book("other", "g = 9.8012 ± 0.0311 m/s2"));
    assert_eq!((d.held(&g, "9.47")["to"].as_str(), d.held(&off, "0.23")["to"].as_str()), (Some("9.80"), Some("0.03")));
    assert_eq!(d.held(&g, "9.47")["source"], json!({ "in": "notebook", "path": "Lab/Pendulum.ipynb", "title": "Pendulum", "day": null }));
    d.put(path, &book("fit", "no numbers"));
    assert_eq!(d.held(&g, "9.47"), json!({ "gone": true }));
}

#[test]
fn a_new_number_is_written_as_the_old_one_was() {
    let as_ = |said, was, now| written_as(said, was, now);
    assert_eq!(as_("9.80", "9.8032", "9.4711"), "9.47");
    assert_eq!(as_("10", "10", "12.5"), "12.5");
    assert_eq!(as_("10", "9.8", "12.5"), "12");
    assert_eq!(as_("$9,000", "9000", "1250000"), "$1,250,000");
    assert_eq!(as_("12%", "0.12", "0.145"), "14.5%");
    assert_eq!(as_("12%", "0.123", "0.158"), "16%");
    assert_eq!(as_("−3.2", "-3.2", "4.1"), "4.1");
    assert_eq!(as_("3.2", "3.2", "-4.1"), "-4.1");
    assert_eq!(as_("-$90", "-90", "-120"), "-$120");
    assert_eq!(as_("6.8e-6", "6.81e-6", "0.0000123"), "1.2e-5");
    assert_eq!(as_("5 kg", "5", "7"), "7 kg");
    assert_eq!(as_("On track", "On track", "Late"), "Late");
}

#[test]
fn a_document_says_which_of_its_numbers_moved_and_leaves_without_its_links() {
    let d = Desk::new();
    d.put(COSTS, "Item,Cost\nPacks,9500\n");
    let md = "# Plan\n\nPacks cost **<!-- from: {\"path\":\"sheets/P2 budget/Costs.csv\",\"at\":\"B2\",\"row\":\"Packs\",\"col\":\"Cost\",\"was\":\"9000\"} -->$9,000<!-- /from -->** in all.\n\n```\n<!-- from: {} -->1<!-- /from -->\n```\n";
    let found = moved(&d.dir.path().join("work"), &d.sheets, md);
    assert_eq!(found.len(), 1);
    assert_eq!((found[0]["words"].as_str(), found[0]["to"].as_str(), found[0]["text"].as_str()), (Some("$9,000"), Some("$9,500"), Some("Packs cost **$9,000** in all.")));
    assert!(plain(md).starts_with("# Plan\n\nPacks cost **$9,000** in all.\n"));
    assert_eq!(plain("<!-- picture: center; from sheets/Budget/Costs.csv F2%7Ccolumn 0 x1 -->\n![Costs](c.png)\n"), "<!-- picture: center -->\n![Costs](c.png)\n");
    assert_eq!(plain("a\n\n<!-- picture: width 45; from notebooks/Lab/Fit.ipynb a 0 x1 -->\n![Fit](f.png)\n\n<!-- picture: from notebooks/Lab/Fit.ipynb a 0 x1 -->\n![Fit](f.png)\n"), "a\n\n<!-- picture: width 45 -->\n![Fit](f.png)\n\n![Fit](f.png)\n");
    assert_eq!(plain("a <!-- from: broken"), "a <!-- from: broken");
}
