//! Mobius filling in a PDF's form (docs/design/pdf-app.md, round 3): `pdf.fill` takes the answers for a PDF's fields
//! by name and hands them to the PDF app, which puts them in the fields shown dashed until the person keeps or
//! discards them. Nothing is written here: the PDF is only changed by the window (pdf-lib), and only after Keep.
use serde_json::{Map, Value, json};

pub const FILL: &str = "pdf.fill";
/// The most fields one fill gives, and the longest answer.
const MAX_FIELDS: usize = 500;
const MAX_VALUE: usize = 4000;

pub fn is_pdf_tool(name: &str) -> bool {
    name == FILL
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": FILL, "capability": "files.read", "resource_arg": "path", "resource_folder": "pdf/",
        "description": "Fill in a PDF form: give each field's answer by the field's name, as the PDF's field list shows it (text for text fields, true or false for a checkbox, one of the listed choices for a choice or radio field). The answers show in the PDF app, dashed, for the person to keep or discard; leave out fields you do not know rather than guess, and never sign for the person.",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "The PDF: pdf/<folder>/<name>.pdf." },
            "values": { "type": "object", "description": "Field name to answer.", "additionalProperties": { "type": ["string", "boolean"] } } },
            "required": ["path", "values"] } })]
}

/// The PDF's path inside PDF's folder (its workspace path less `pdf/`) and the answers, checked.
pub fn fill_of(args: &Value) -> Result<(String, Map<String, Value>), String> {
    let path = args.get("path").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty()).ok_or("Say which PDF: pdf/<folder>/<name>.pdf.")?;
    let inner = path.strip_prefix("pdf/").unwrap_or(path);
    if !inner.to_ascii_lowercase().ends_with(".pdf") || inner.matches('/').count() != 1 || inner.split('/').any(|p| p.is_empty() || p == "..") {
        return Err(format!("{path} is not a PDF in the PDF app: PDFs are pdf/<folder>/<name>.pdf."));
    }
    let values = args.get("values").and_then(Value::as_object).ok_or("Give the answers as values: { field name: answer }.")?;
    if values.is_empty() {
        return Err("No answers were given.".into());
    }
    if values.len() > MAX_FIELDS {
        return Err(format!("At most {MAX_FIELDS} fields at a time."));
    }
    let mut out = Map::new();
    for (name, value) in values {
        let v = match value {
            Value::String(s) if s.chars().count() <= MAX_VALUE => Value::String(s.clone()),
            Value::String(_) => return Err(format!("The answer for {name} is too long.")),
            Value::Bool(b) => Value::Bool(*b),
            Value::Number(n) => Value::String(n.to_string()),
            _ => return Err(format!("The answer for {name} must be text, or true or false.")),
        };
        out.insert(name.clone(), v);
    }
    Ok((inner.to_owned(), out))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_the_path_and_the_answers() {
        let (path, values) = fill_of(&json!({ "path": "pdf/Papers/Lease.pdf", "values": { "tenant": "Ana", "pets": false, "rooms": 2 } })).unwrap();
        assert_eq!(path, "Papers/Lease.pdf");
        assert_eq!(values["rooms"], json!("2"));
        assert_eq!(values["pets"], json!(false));
        assert!(fill_of(&json!({ "path": "docs/a.md", "values": { "a": "b" } })).is_err());
        assert!(fill_of(&json!({ "path": "pdf/../x.pdf", "values": { "a": "b" } })).is_err());
        assert!(fill_of(&json!({ "path": "pdf/Papers/Lease.pdf", "values": {} })).is_err());
        assert!(fill_of(&json!({ "path": "pdf/Papers/Lease.pdf", "values": { "a": [1] } })).is_err());
    }
}
