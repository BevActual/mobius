//! Calls from the window about PDFs.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn pdf_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // PDF: files kept as bytes in `pdf/<folder>/<file>.pdf`; the window reads and writes them whole (pdf.js shows
            // them, pdf-lib changes them). Saving is refused when the file changed since it was read.
            ("pdf", "readBytes") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.pdfs.read_bytes(path).unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                None => json!({ "ok": false, "message": "a PDF is needed" }),
            }),
            ("pdf", "saveBytes") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(data)) => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) => match self.pdfs.save_bytes(path, &bytes, args.get(2).and_then(Value::as_u64)) {
                        Ok(v) => {
                            (self.emit)("mobius:pdf-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    None => json!({ "ok": false, "message": "that PDF could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a PDF and its bytes are needed" }),
            }),
            ("pdf", "addBytes") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(folder), Some(name), Some(data)) => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) if bytes.starts_with(b"%PDF") || bytes.windows(4).take(1024).any(|w| w == b"%PDF") => match self.pdfs.add_bytes(folder, name, &bytes) {
                        Ok(v) => {
                            (self.emit)("mobius:pdf-changed", json!({ "path": v["path"], "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    Some(_) => json!({ "ok": false, "message": format!("{name} is not a PDF.") }),
                    None => json!({ "ok": false, "message": "that PDF could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a folder, a name and the PDF are needed" }),
            }),
            // Mobius's answers for a PDF's fields (pdf.fill), handed over once: the window shows them dashed.
            // Save as PDF from Docs, Notes, Sheets and Slides: the window's page as printed, kept in the PDF app's Saved folder.
            ("pdf", "fromWindow") => Ok(self.pdf_from_window(args.first().and_then(Value::as_str).unwrap_or(""))),
            ("pdf", "takeFill") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.pdf_fills.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(path).map_or(Value::Null, |values| json!({ "path": path, "values": values })),
                None => Value::Null,
            }),
            ("pdf", _) => Ok(self.notes_call(&self.pdfs, "mobius:pdf-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
