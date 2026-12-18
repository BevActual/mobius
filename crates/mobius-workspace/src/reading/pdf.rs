//! A PDF's words and where they sit, from its own text (pdf-extract, which reads the page's drawing instructions).
use pdf_extract::{MediaBox, OutputDev, OutputError, Transform};

use super::Word;

/// Gathers characters into words, page by page, in a top-left frame.
struct Words {
    page: u32,
    height: f64,
    out: Vec<Word>,
    /// The word being read: its text, box, and where its last character ended.
    current: Option<(String, f64, f64, f64, f64)>,
}

impl Words {
    fn flush(&mut self) {
        if let Some((text, x, y, end, size)) = self.current.take()
            && !text.trim().is_empty()
        {
            self.out.push(Word { page: self.page, x, y, w: (end - x).max(0.0), h: size, text });
        }
    }
}

impl OutputDev for Words {
    fn begin_page(&mut self, page_num: u32, media_box: &MediaBox, _art: Option<(f64, f64, f64, f64)>) -> Result<(), OutputError> {
        self.page = page_num;
        self.height = media_box.ury - media_box.lly;
        Ok(())
    }

    fn end_page(&mut self) -> Result<(), OutputError> {
        self.flush();
        Ok(())
    }

    fn output_character(&mut self, trm: &Transform, width: f64, _spacing: f64, font_size: f64, ch: &str) -> Result<(), OutputError> {
        // Where the character's baseline starts, with y from the top, and its size on the page.
        let (x, base) = (trm.m31, self.height - trm.m32);
        let (sx, sy) = (font_size * trm.m11 + font_size * trm.m21, font_size * trm.m12 + font_size * trm.m22);
        let size = (sx * sy).abs().sqrt().max(0.1);
        let end = x + width * size;
        if ch.chars().all(char::is_whitespace) {
            self.flush();
            return Ok(());
        }
        let joins = self.current.as_ref().is_some_and(|(_, _, y, last, s)| {
            let top = base - size * 0.8;
            (top - y).abs() < s.max(size) * 0.5 && x - last < size * 0.15 && x - last > -size * 0.5
        });
        if !joins {
            self.flush();
            self.current = Some((String::new(), x, base - size * 0.8, end, size));
        }
        if let Some(cur) = self.current.as_mut() {
            cur.0.push_str(ch);
            cur.3 = end.max(cur.3);
        }
        Ok(())
    }

    fn begin_word(&mut self) -> Result<(), OutputError> {
        Ok(())
    }

    fn end_word(&mut self) -> Result<(), OutputError> {
        Ok(())
    }

    fn end_line(&mut self) -> Result<(), OutputError> {
        self.flush();
        Ok(())
    }
}

fn load(bytes: &[u8]) -> Result<pdf_extract::Document, String> {
    let mut doc = pdf_extract::Document::load_mem(bytes).map_err(|_| "that is not a PDF that can be read".to_owned())?;
    if doc.is_encrypted() {
        // Many PDFs are "encrypted" with an empty password only to stop changes; those still open.
        doc.decrypt("").map_err(|_| "that PDF is locked with a password".to_owned())?;
    }
    Ok(doc)
}

pub fn page_count(bytes: &[u8]) -> Result<u32, String> {
    let doc = load(bytes)?;
    Ok(u32::try_from(doc.get_pages().len()).unwrap_or(u32::MAX))
}

/// The words of pages `from` to `to` (from 1). A PDF the reader trips over is a refusal, never a crash.
pub fn words(bytes: &[u8], from: u32, to: u32) -> Result<Vec<Word>, String> {
    let doc = load(bytes)?;
    let run = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut w = Words { page: 0, height: 0.0, out: Vec::new(), current: None };
        for page in from..=to {
            if pdf_extract::output_doc_page(&doc, &mut w, page).is_err() {
                continue;
            }
            w.flush();
        }
        w.out
    }));
    run.map_err(|_| "that PDF could not be read".to_owned())
}
