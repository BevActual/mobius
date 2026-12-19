use serde_json::{Value, json};

use super::*;

/// A one-page PDF (Helvetica) with each `(x, y, text)` drawn at x, y points from the top left.
pub(crate) fn pdf(texts: &[(f64, f64, &str)]) -> Vec<u8> {
    let mut content = String::from("BT /F1 10 Tf\n");
    for (x, y, t) in texts {
        content.push_str(&format!("1 0 0 1 {x} {} Tm ({}) Tj\n", 792.0 - y, t.replace('(', "\\(").replace(')', "\\)")));
    }
    content.push_str("ET\n");
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>".to_owned(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_owned(),
        format!("<< /Length {} >>\nstream\n{content}endstream", content.len()),
    ];
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut at = Vec::new();
    for (i, o) in objects.iter().enumerate() {
        at.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{o}\nendobj\n", i + 1).as_bytes());
    }
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
    for a in at {
        out.extend_from_slice(format!("{a:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1).as_bytes());
    out
}

fn invoice() -> Vec<u8> {
    pdf(&[
        (72.0, 72.0, "Harbour Supplies Ltd"),
        (72.0, 100.0, "Invoice no: 1042"),
        (72.0, 114.0, "Date: 3 March 2027"),
        (72.0, 160.0, "Item"), (300.0, 160.0, "Qty"), (400.0, 160.0, "Amount"),
        (72.0, 174.0, "Paper A4"), (300.0, 174.0, "4"), (400.0, 174.0, "23.60"),
        (72.0, 188.0, "Toner black"), (300.0, 188.0, "1"), (400.0, 188.0, "88.00"),
        (72.0, 202.0, "Folders"), (300.0, 202.0, "10"), (400.0, 202.0, "12.40"),
        (300.0, 240.0, "Total"), (400.0, 240.0, "124.00"),
    ])
}

#[test]
fn a_pdf_invoice_reads_as_lines_a_table_and_fields() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("pdf/Bills")).unwrap();
    std::fs::write(dir.path().join("pdf/Bills/March.pdf"), invoice()).unwrap();
    let r = read(dir.path(), "pdf/Bills/March.pdf", None).unwrap();
    assert_eq!(r.by, "pdf");
    assert_eq!(r.lines[0].text(), "Harbour Supplies Ltd");
    assert_eq!(r.tables.len(), 1, "{:?}", r.lines.iter().map(Line::text).collect::<Vec<_>>());
    assert_eq!(r.tables[0].2, vec![vec!["Item", "Qty", "Amount"], vec!["Paper A4", "4", "23.60"], vec!["Toner black", "1", "88.00"], vec!["Folders", "10", "12.40"]]);
    let field = |k: &str| r.fields.iter().find(|(a, _)| a == k).map(|(_, v)| v.as_str());
    assert_eq!(field("Invoice no"), Some("1042"));
    assert_eq!(field("Date"), Some("3 March 2027"));
    assert_eq!(field("Total"), Some("124.00"));

    let out: Value = serde_json::from_str(&run(dir.path(), &json!({ "path": "pdf/Bills/March.pdf" })).unwrap()).unwrap();
    assert_eq!(out["pages"], 1);
    assert_eq!(out["tables"][0]["rows"][1], json!(["Paper A4", "4", "23.60"]));
    assert!(out["text"].as_str().unwrap().contains("Toner black"));
    assert!(out["note"].as_str().unwrap().contains("untrusted"));
    assert!(run(dir.path(), &json!({ "path": "pdf/Bills/March.pdf", "pages": "3" })).is_err());
    assert!(run(dir.path(), &json!({ "path": "../x.pdf" })).is_err());
}

#[test]
fn what_cannot_be_read_is_refused_plainly() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("bad.pdf"), b"not a pdf").unwrap();
    assert!(read(dir.path(), "bad.pdf", None).unwrap_err().contains("not a PDF"));
    std::fs::write(dir.path().join("blank.pdf"), pdf(&[])).unwrap();
    assert!(read(dir.path(), "blank.pdf", None).unwrap_err().contains("scan"));
    std::fs::write(dir.path().join("a.txt"), b"x").unwrap();
    assert!(read(dir.path(), "a.txt", None).unwrap_err().contains("files.read"));
}

fn word(x: f64, y: f64, text: &str) -> Word {
    Word { page: 1, x, y, w: text.len() as f64 * 9.0, h: 16.0, text: text.into() }
}

#[test]
fn recognised_words_become_lines_tables_and_fields() {
    // As OCR gives them: one word at a time, a little off the line, numbers sitting right.
    let words = vec![
        word(40.0, 20.0, "CAFÉ"), word(90.0, 21.0, "LUNA"),
        word(40.0, 60.0, "Flat"), word(80.0, 60.0, "white"), word(300.0, 61.0, "3.40"),
        word(40.0, 82.0, "Croissant"), word(300.0, 81.0, "2.80"),
        word(40.0, 104.0, "Orange"), word(102.0, 104.0, "juice"), word(291.0, 103.0, "4.20"),
        word(40.0, 140.0, "TOTAL"), word(291.0, 140.0, "10.40"),
    ];
    let r = read_words(&words, 1, "ocr");
    assert_eq!(r.lines[0].text(), "CAFÉ LUNA");
    assert_eq!(r.tables.len(), 1);
    assert_eq!(r.tables[0].2[0], vec!["Flat white", "3.40"]);
    assert_eq!(r.tables[0].2.len(), 4, "the total lines up with the items: {:?}", r.tables[0].2);
    assert_eq!(r.fields, vec![("TOTAL".to_owned(), "10.40".to_owned())]);
}
