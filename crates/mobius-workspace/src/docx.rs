//! Word documents (.docx) to and from Markdown, so a document goes to someone on Word and a Word file opens in Docs.
//! Only what Markdown can hold travels: headings, paragraphs, bold, italic, struck and code text, links, bulleted,
//! numbered and check lists, quotes, code blocks, tables, dividers and pictures. Anything else in a Word file (fonts,
//! colours, columns, headers) is left behind on the way in.
use std::collections::HashMap;
use std::io::{Cursor, Read, Write};

use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use quick_xml::events::Event as XmlEvent;
use quick_xml::name::QName;
use quick_xml::reader::Reader;

/// The most a Word file may be, and the most its unpacked parts may add up to (so a small file cannot unpack huge).
pub const MAX_DOCX: usize = 50 * 1024 * 1024;
const MAX_UNPACKED: u64 = 200 * 1024 * 1024;
/// Pictures are drawn at most this wide on the page: 6 inches, in EMU.
const MAX_PICTURE_EMU: u64 = 6 * 914_400;
const EMU_PER_PIXEL: u64 = 9_525;

pub(crate) fn esc(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            // Characters XML 1.0 cannot hold at all.
            c if (c as u32) < 0x20 && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}

/// The width and height of a PNG, JPEG or GIF in pixels, read from its header.
pub fn picture_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.len() >= 10 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        let w = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
        let h = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
        return (w > 0 && h > 0).then_some((w, h));
    }
    if bytes.starts_with(&[0xff, 0xd8]) {
        let mut i = 2;
        while i + 9 < bytes.len() {
            if bytes[i] != 0xff {
                i += 1;
                continue;
            }
            let marker = bytes[i + 1];
            let len = u16::from_be_bytes([bytes[i + 2], bytes[i + 3]]) as usize;
            // Start of frame (not DHT, JPG or DAC, which share the range).
            if (0xc0..=0xcf).contains(&marker) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                let h = u16::from_be_bytes([bytes[i + 5], bytes[i + 6]]) as u32;
                let w = u16::from_be_bytes([bytes[i + 7], bytes[i + 8]]) as u32;
                return (w > 0 && h > 0).then_some((w, h));
            }
            i += 2 + len;
        }
    }
    None
}

fn picture_ext(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8]) {
        Some("jpeg")
    } else if bytes.starts_with(b"GIF8") {
        Some("gif")
    } else {
        None
    }
}

// ---- Markdown to Word ----

#[derive(Default, Clone, Copy)]
struct Marks {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
}

struct ListAt {
    /// The numbering this list uses in numbering.xml; a numbered list gets its own so it starts again at 1.
    num: u32,
}

#[derive(Default)]
struct Para {
    style: Option<&'static str>,
    numbering: Option<(u32, usize)>,
    indent: usize,
    runs: String,
    border: bool,
}

struct Writer<'a> {
    body: String,
    para: Option<Para>,
    marks: Marks,
    link: Option<String>,
    lists: Vec<ListAt>,
    /// The first paragraph of a list item carries its bullet or number; later ones are only indented.
    item_starts: bool,
    quote: usize,
    code_block: bool,
    heading: Option<&'static str>,
    table: Option<(bool, bool)>,
    image: Option<(String, String)>,
    rels: Vec<(String, String, String)>,
    media: Vec<(String, Vec<u8>)>,
    nums: Vec<bool>,
    picture: &'a dyn Fn(&str) -> Option<Vec<u8>>,
    /// The paragraphs of the table cell being written, and the cells of its row.
    cell: String,
    row: String,
}

impl Writer<'_> {
    fn rel(&mut self, kind: &str, target: String) -> String {
        let id = format!("rId{}", self.rels.len() + 10);
        self.rels.push((id.clone(), kind.to_owned(), target));
        id
    }

    fn context_para(&self) -> Para {
        let mut p = Para { style: self.heading, ..Para::default() };
        if self.code_block {
            p.style = Some("Code");
        } else if self.quote > 0 && p.style.is_none() {
            p.style = Some("Quote");
        }
        if let Some(list) = self.lists.last() {
            if self.item_starts {
                p.numbering = Some((list.num, self.lists.len() - 1));
            } else {
                p.indent = self.lists.len();
            }
        }
        p
    }

    fn ensure(&mut self) -> &mut Para {
        if self.para.is_none() && self.context_para().numbering.is_some() {
            self.item_starts = false;
            let mut p = self.context_para();
            p.numbering = self.lists.last().map(|l| (l.num, self.lists.len() - 1));
            p.indent = 0;
            return self.para.insert(p);
        }
        let fresh = self.context_para();
        self.para.get_or_insert(fresh)
    }

    fn flush(&mut self) {
        let Some(p) = self.para.take() else { return };
        let mut ppr = String::new();
        if let Some(style) = p.style {
            ppr.push_str(&format!("<w:pStyle w:val=\"{style}\"/>"));
        }
        if let Some((num, level)) = p.numbering {
            ppr.push_str(&format!("<w:numPr><w:ilvl w:val=\"{}\"/><w:numId w:val=\"{num}\"/></w:numPr>", level.min(8)));
        }
        if p.border {
            ppr.push_str("<w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"BFBFBF\"/></w:pBdr>");
        }
        if p.indent > 0 {
            ppr.push_str(&format!("<w:ind w:left=\"{}\"/>", 720 * p.indent.min(8)));
        }
        let ppr = if ppr.is_empty() { String::new() } else { format!("<w:pPr>{ppr}</w:pPr>") };
        let p_xml = format!("<w:p>{ppr}{}</w:p>", p.runs);
        if self.table.is_some() {
            // Inside a cell: the cell writes it.
            self.cell.push_str(&p_xml);
        } else {
            self.body.push_str(&p_xml);
        }
    }

    fn run(&mut self, text: &str) {
        let m = self.marks;
        let head = self.table.is_some_and(|t| t.1);
        let mut rpr = String::new();
        if m.bold || head {
            rpr.push_str("<w:b/>");
        }
        if m.italic {
            rpr.push_str("<w:i/>");
        }
        if m.strike {
            rpr.push_str("<w:strike/>");
        }
        if m.code {
            rpr.push_str("<w:rStyle w:val=\"CodeChar\"/>");
        }
        if self.link.is_some() {
            rpr.push_str("<w:rStyle w:val=\"Hyperlink\"/>");
        }
        let rpr = if rpr.is_empty() { String::new() } else { format!("<w:rPr>{rpr}</w:rPr>") };
        let mut runs = String::new();
        for (i, part) in text.split('\t').enumerate() {
            if i > 0 {
                runs.push_str(&format!("<w:r>{rpr}<w:tab/></w:r>"));
            }
            if !part.is_empty() {
                runs.push_str(&format!("<w:r>{rpr}<w:t xml:space=\"preserve\">{}</w:t></w:r>", esc(part)));
            }
        }
        let link = self.link.clone();
        let p = self.ensure();
        match link {
            Some(id) => p.runs.push_str(&format!("<w:hyperlink r:id=\"{id}\">{runs}</w:hyperlink>")),
            None => p.runs.push_str(&runs),
        }
    }

    fn picture(&mut self, url: &str, alt: &str) {
        let bytes = (self.picture)(url);
        let Some((bytes, ext, (w, h))) = bytes.and_then(|b| Some((picture_ext(&b)?, picture_size(&b)?, b))).map(|(e, s, b)| (b, e, s)) else {
            if !alt.is_empty() {
                self.run(&format!("[{alt}]"));
            }
            return;
        };
        let n = self.media.len() + 1;
        let name = format!("image{n}.{ext}");
        self.media.push((name.clone(), bytes));
        let id = self.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", format!("media/{name}"));
        let (mut cx, mut cy) = (u64::from(w) * EMU_PER_PIXEL, u64::from(h) * EMU_PER_PIXEL);
        if cx > MAX_PICTURE_EMU {
            cy = cy * MAX_PICTURE_EMU / cx;
            cx = MAX_PICTURE_EMU;
        }
        let alt = esc(alt);
        let drawing = format!(
            "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{n}\" name=\"Picture {n}\" descr=\"{alt}\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{n}\" name=\"{name}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{id}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
        );
        self.ensure().runs.push_str(&drawing);
    }
}

/// A Markdown document as a Word file. `picture` gives the bytes of a picture the document links to (its address as
/// written), or none; a picture it cannot give is written as its description.
pub fn markdown_to_docx(markdown: &str, title: &str, picture: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    let mut w = Writer {
        body: String::new(),
        para: None,
        marks: Marks::default(),
        link: None,
        lists: Vec::new(),
        item_starts: false,
        quote: 0,
        code_block: false,
        heading: None,
        table: None,
        image: None,
        rels: Vec::new(),
        media: Vec::new(),
        nums: Vec::new(),
        picture,
        cell: String::new(),
        row: String::new(),
    };
    let options = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    for event in Parser::new_ext(markdown, options) {
        if let Some((_, alt)) = w.image.as_mut() {
            match event {
                Event::Text(t) | Event::Code(t) => {
                    alt.push_str(&t);
                    continue;
                }
                Event::End(TagEnd::Image) => {
                    let (url, alt) = w.image.take().unwrap_or_default();
                    w.picture(&url, &alt);
                    continue;
                }
                _ => continue,
            }
        }
        match event {
            Event::Start(Tag::Paragraph) => {
                if w.para.as_ref().is_some_and(|p| !p.runs.is_empty()) {
                    w.flush();
                }
                w.ensure();
            }
            Event::End(TagEnd::Paragraph) => w.flush(),
            Event::Start(Tag::Heading { level, .. }) => {
                w.flush();
                w.heading = Some(match level {
                    HeadingLevel::H1 => "Heading1",
                    HeadingLevel::H2 => "Heading2",
                    HeadingLevel::H3 => "Heading3",
                    HeadingLevel::H4 => "Heading4",
                    HeadingLevel::H5 => "Heading5",
                    HeadingLevel::H6 => "Heading6",
                });
                w.ensure();
            }
            Event::End(TagEnd::Heading(_)) => {
                w.flush();
                w.heading = None;
            }
            Event::Start(Tag::BlockQuote(_)) => {
                w.flush();
                w.quote += 1;
            }
            Event::End(TagEnd::BlockQuote(_)) => {
                w.flush();
                w.quote = w.quote.saturating_sub(1);
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                w.flush();
                w.code_block = true;
                let _ = matches!(kind, CodeBlockKind::Fenced(_));
            }
            Event::End(TagEnd::CodeBlock) => {
                w.flush();
                w.code_block = false;
            }
            Event::Start(Tag::List(first)) => {
                w.flush();
                let numbered = first.is_some();
                w.nums.push(numbered);
                w.lists.push(ListAt { num: w.nums.len() as u32 });
            }
            Event::End(TagEnd::List(_)) => {
                w.flush();
                w.lists.pop();
            }
            Event::Start(Tag::Item) => {
                w.flush();
                w.item_starts = true;
            }
            Event::End(TagEnd::Item) => {
                w.flush();
                w.item_starts = false;
            }
            Event::TaskListMarker(done) => w.run(if done { "☒ " } else { "☐ " }),
            Event::Start(Tag::Table(_)) => {
                w.flush();
                w.body.push_str("<w:tbl><w:tblPr><w:tblStyle w:val=\"TableGrid\"/><w:tblW w:w=\"0\" w:type=\"auto\"/></w:tblPr>");
                w.table = Some((true, false));
            }
            Event::End(TagEnd::Table) => {
                w.body.push_str("</w:tbl><w:p/>");
                w.table = None;
            }
            Event::Start(Tag::TableHead) => {
                w.row.clear();
                w.table = Some((true, true));
            }
            Event::End(TagEnd::TableHead) => {
                w.body.push_str(&format!("<w:tr><w:trPr><w:tblHeader/></w:trPr>{}</w:tr>", w.row));
                w.table = Some((true, false));
            }
            Event::Start(Tag::TableRow) => w.row.clear(),
            Event::End(TagEnd::TableRow) => w.body.push_str(&format!("<w:tr>{}</w:tr>", w.row)),
            Event::Start(Tag::TableCell) => w.cell.clear(),
            Event::End(TagEnd::TableCell) => {
                w.flush();
                let inner = if w.cell.is_empty() { "<w:p/>".to_owned() } else { std::mem::take(&mut w.cell) };
                w.row.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/></w:tcPr>{inner}</w:tc>"));
            }
            Event::Start(Tag::Emphasis) => w.marks.italic = true,
            Event::End(TagEnd::Emphasis) => w.marks.italic = false,
            Event::Start(Tag::Strong) => w.marks.bold = true,
            Event::End(TagEnd::Strong) => w.marks.bold = false,
            Event::Start(Tag::Strikethrough) => w.marks.strike = true,
            Event::End(TagEnd::Strikethrough) => w.marks.strike = false,
            Event::Start(Tag::Link { dest_url, .. }) => {
                let url = dest_url.to_string();
                // Only web and mail links go out: a link to another document of the workspace means nothing in Word.
                if url.starts_with("http://") || url.starts_with("https://") || url.starts_with("mailto:") {
                    let id = w.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", url);
                    w.link = Some(id);
                }
            }
            Event::End(TagEnd::Link) => w.link = None,
            Event::Start(Tag::Image { dest_url, .. }) => w.image = Some((dest_url.to_string(), String::new())),
            Event::Text(text) => {
                if w.code_block {
                    let mut lines = text.split('\n').peekable();
                    while let Some(line) = lines.next() {
                        if lines.peek().is_none() && line.is_empty() {
                            break;
                        }
                        w.run(line);
                        w.flush();
                    }
                } else {
                    w.run(&text);
                }
            }
            Event::Code(text) => {
                w.marks.code = true;
                w.run(&text);
                w.marks.code = false;
            }
            Event::SoftBreak => w.run(" "),
            Event::HardBreak => w.ensure().runs.push_str("<w:r><w:br/></w:r>"),
            Event::Rule => {
                w.flush();
                w.ensure().border = true;
                w.flush();
            }
            // HTML (Mobius's own notes in comments) and anything else stay behind.
            _ => {}
        }
    }
    w.flush();
    package(&w, title)
}

fn package(w: &Writer<'_>, title: &str) -> Result<Vec<u8>, String> {
    const NS: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"";
    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document {NS}><w:body>{}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>",
        w.body
    );
    let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering\" Target=\"numbering.xml\"/>");
    for (id, kind, target) in &w.rels {
        let external = if kind.ends_with("/hyperlink") { " TargetMode=\"External\"" } else { "" };
        rels.push_str(&format!("<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{external}/>", esc(target)));
    }
    rels.push_str("</Relationships>");
    let mut numbering = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:numbering xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">");
    for (abs, numbered) in [(0, false), (1, true)] {
        numbering.push_str(&format!("<w:abstractNum w:abstractNumId=\"{abs}\"><w:multiLevelType w:val=\"hybridMultilevel\"/>"));
        for level in 0..9 {
            let (fmt, text) = if numbered { ("decimal", format!("%{}.", level + 1)) } else { ("bullet", ["•", "◦", "▪"][level % 3].to_owned()) };
            numbering.push_str(&format!(
                "<w:lvl w:ilvl=\"{level}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{fmt}\"/><w:lvlText w:val=\"{text}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"360\"/></w:pPr></w:lvl>",
                720 * (level + 1)
            ));
        }
        numbering.push_str("</w:abstractNum>");
    }
    for (i, numbered) in w.nums.iter().enumerate() {
        let n = i + 1;
        let abs = usize::from(*numbered);
        let restart = if *numbered { "<w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"1\"/></w:lvlOverride>" } else { "" };
        numbering.push_str(&format!("<w:num w:numId=\"{n}\"><w:abstractNumId w:val=\"{abs}\"/>{restart}</w:num>"));
    }
    numbering.push_str("</w:numbering>");
    let mut types = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/><Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>");
    types.push_str("</Types>");
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>";
    let core = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>Mobius</dc:creator></cp:coreProperties>",
        esc(title)
    );

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut put = |name: &str, bytes: &[u8]| -> Result<(), String> {
        zip.start_file(name, opts).map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(|e| e.to_string())
    };
    put("[Content_Types].xml", types.as_bytes())?;
    put("_rels/.rels", root_rels.as_bytes())?;
    put("docProps/core.xml", core.as_bytes())?;
    put("word/document.xml", document.as_bytes())?;
    put("word/_rels/document.xml.rels", rels.as_bytes())?;
    put("word/styles.xml", STYLES.as_bytes())?;
    put("word/numbering.xml", numbering.as_bytes())?;
    for (name, bytes) in &w.media {
        put(&format!("word/media/{name}"), bytes)?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

const STYLES: &str = concat!(
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">",
    "<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"Calibri\" w:cs=\"Calibri\"/><w:sz w:val=\"22\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"160\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>",
    "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"360\" w:after=\"120\"/><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"40\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"heading 2\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"280\" w:after=\"100\"/><w:outlineLvl w:val=\"1\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading3\"><w:name w:val=\"heading 3\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:spacing w:before=\"240\" w:after=\"80\"/><w:outlineLvl w:val=\"2\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"26\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading4\"><w:name w:val=\"heading 4\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"3\"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading5\"><w:name w:val=\"heading 5\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"4\"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading6\"><w:name w:val=\"heading 6\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/><w:outlineLvl w:val=\"5\"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"BFBFBF\"/></w:pBdr><w:ind w:left=\"360\"/></w:pPr><w:rPr><w:i/><w:color w:val=\"595959\"/></w:rPr></w:style>",
    "<w:style w:type=\"paragraph\" w:styleId=\"Code\"><w:name w:val=\"Code\"/><w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F2F2\"/></w:pPr><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:sz w:val=\"20\"/></w:rPr></w:style>",
    "<w:style w:type=\"character\" w:styleId=\"CodeChar\"><w:name w:val=\"Code Char\"/><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F2F2F2\"/></w:rPr></w:style>",
    "<w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/><w:rPr><w:color w:val=\"0563C1\"/><w:u w:val=\"single\"/></w:rPr></w:style>",
    "<w:style w:type=\"table\" w:styleId=\"TableGrid\"><w:name w:val=\"Table Grid\"/><w:tblPr><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"BFBFBF\"/></w:tblBorders><w:tblCellMar><w:left w:w=\"108\" w:type=\"dxa\"/><w:right w:w=\"108\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style>",
    "</w:styles>"
);

// ---- Word to Markdown ----

/// A Word file read as Markdown, with the pictures it holds (each a name and its bytes, linked from the Markdown as
/// `<files>/<name>` with spaces written `%20`).
pub struct Imported {
    pub markdown: String,
    pub pictures: Vec<(String, Vec<u8>)>,
}

pub(crate) fn part(archive: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str, budget: &mut u64) -> Option<Vec<u8>> {
    let file = archive.by_name(name).ok()?;
    let size = file.size();
    if size > *budget {
        return None;
    }
    *budget -= size;
    let mut out = Vec::with_capacity(size as usize);
    file.take(size).read_to_end(&mut out).ok()?;
    Some(out)
}

pub(crate) fn local(name: QName<'_>) -> String {
    String::from_utf8_lossy(name.local_name().as_ref()).into_owned()
}

pub(crate) fn attr(e: &quick_xml::events::BytesStart<'_>, wanted: &str) -> Option<String> {
    // The prefix as written first (`w:val`), else the same local name under any prefix.
    let short = wanted.rsplit(':').next().unwrap_or(wanted).as_bytes();
    let all: Vec<_> = e.attributes().filter_map(Result::ok).collect();
    let found = all.iter().find(|a| a.key.as_ref() == wanted.as_bytes()).or_else(|| all.iter().find(|a| a.key.local_name().as_ref() == short))?;
    found.unescape_value().ok().map(|v| v.into_owned())
}

/// Relationship ids to their targets (a picture's place in the file, a link's address).
fn read_rels(xml: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Empty(e) | XmlEvent::Start(e) if local(e.name()) == "Relationship" => {
                if let (Some(id), Some(target)) = (attr(&e, "Id"), attr(&e, "Target")) {
                    out.insert(id, target);
                }
            }
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Style ids to the heading level they stand for (Title as 1), from their names (`heading 2`), which every language
/// of Word keeps in English.
fn read_heading_styles(xml: &[u8]) -> HashMap<String, usize> {
    let mut out = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut id: Option<String> = None;
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) if local(e.name()) == "style" => id = attr(&e, "w:styleId"),
            XmlEvent::Empty(e) if local(e.name()) == "name" => {
                if let (Some(i), Some(name)) = (id.as_ref(), attr(&e, "w:val")) {
                    let name = name.to_lowercase();
                    let level = if name == "title" { Some(1) } else { name.strip_prefix("heading ").and_then(|n| n.trim().parse::<usize>().ok()).filter(|n| (1..=6).contains(n)) };
                    if let Some(level) = level {
                        out.insert(i.clone(), level);
                    }
                }
            }
            XmlEvent::End(e) if local(e.name()) == "style" => id = None,
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    out
}

/// Numbering ids to whether each level is numbered (rather than bulleted).
fn read_numbering(xml: &[u8]) -> HashMap<String, Vec<bool>> {
    let mut abstracts: HashMap<String, Vec<bool>> = HashMap::new();
    let mut nums: HashMap<String, String> = HashMap::new();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let (mut abs, mut num, mut level): (Option<String>, Option<String>, usize) = (None, None, 0);
    while let Ok(event) = reader.read_event_into(&mut buf) {
        match event {
            XmlEvent::Start(e) => match local(e.name()).as_str() {
                "abstractNum" => abs = attr(&e, "w:abstractNumId"),
                "num" => num = attr(&e, "w:numId"),
                "lvl" => level = attr(&e, "w:ilvl").and_then(|l| l.parse().ok()).unwrap_or(0).min(8),
                _ => {}
            },
            XmlEvent::Empty(e) => match local(e.name()).as_str() {
                "numFmt" => {
                    if let Some(a) = abs.as_ref() {
                        let levels = abstracts.entry(a.clone()).or_insert_with(|| vec![false; 9]);
                        levels[level] = attr(&e, "w:val").is_some_and(|f| f != "bullet" && f != "none");
                    }
                }
                "abstractNumId" => {
                    if let (Some(n), Some(a)) = (num.as_ref(), attr(&e, "w:val")) {
                        nums.insert(n.clone(), a);
                    }
                }
                _ => {}
            },
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "abstractNum" => abs = None,
                "num" => num = None,
                _ => {}
            },
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    nums.into_iter().filter_map(|(n, a)| Some((n, abstracts.get(&a)?.clone()))).collect()
}

/// Markdown's own characters written so they read as text.
fn md_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\\' | '*' | '_' | '`' | '[' | ']' | '<' | '>' | '|' | '~') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[derive(Default, Clone, PartialEq)]
struct RunLook {
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
}

#[derive(Default)]
struct ParaIn {
    heading: Option<usize>,
    quote: bool,
    code: bool,
    list: Option<(String, usize)>,
    /// Pieces as (look, link, text-or-markdown, is-markdown already).
    pieces: Vec<(RunLook, Option<String>, String, bool)>,
}

impl ParaIn {
    fn text(&self) -> String {
        let mut out = String::new();
        let mut i = 0;
        while i < self.pieces.len() {
            let (look, link) = (self.pieces[i].0.clone(), self.pieces[i].1.clone());
            let mut joined = String::new();
            while i < self.pieces.len() && self.pieces[i].0 == look && self.pieces[i].1 == link {
                let (_, _, t, ready) = &self.pieces[i];
                joined.push_str(&if *ready || look.code || self.code { t.clone() } else { md_escape(t) });
                i += 1;
            }
            let piece = wrap(&joined, &look, self.code);
            match link {
                Some(url) => out.push_str(&format!("[{piece}]({})", url.replace(' ', "%20").replace(')', "%29"))),
                None => out.push_str(&piece),
            }
        }
        out
    }
}

fn wrap(text: &str, look: &RunLook, in_code: bool) -> String {
    if in_code || text.trim().is_empty() {
        return text.to_owned();
    }
    // Marks go inside the spaces around words, as Markdown needs.
    let lead = &text[..text.len() - text.trim_start().len()];
    let trail = &text[text.trim_end().len()..];
    let mut core = text.trim().to_owned();
    if look.code {
        let ticks = if core.contains('`') { "``" } else { "`" };
        return format!("{lead}{ticks}{core}{ticks}{trail}");
    }
    if look.strike {
        core = format!("~~{core}~~");
    }
    if look.italic {
        core = format!("*{core}*");
    }
    if look.bold {
        core = format!("**{core}**");
    }
    format!("{lead}{core}{trail}")
}

/// A Word file as Markdown. Pictures in it are named `<stem>-<n>.<ext>` and linked under `files` (the page's files
/// folder name, as it appears in a link).
pub fn docx_to_markdown(bytes: &[u8], files: &str) -> Result<Imported, String> {
    if bytes.len() > MAX_DOCX {
        return Err("that Word file is too big (50 MB at most)".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "that is not a Word file (.docx)".to_owned())?;
    let mut budget = MAX_UNPACKED;
    let document = part(&mut archive, "word/document.xml", &mut budget).ok_or("that is not a Word file (.docx)")?;
    let rels = part(&mut archive, "word/_rels/document.xml.rels", &mut budget).map(|x| read_rels(&x)).unwrap_or_default();
    let headings = part(&mut archive, "word/styles.xml", &mut budget).map(|x| read_heading_styles(&x)).unwrap_or_default();
    let numbering = part(&mut archive, "word/numbering.xml", &mut budget).map(|x| read_numbering(&x)).unwrap_or_default();

    let mut out: Vec<String> = Vec::new();
    let mut pictures: Vec<(String, Vec<u8>)> = Vec::new();
    let mut taken: HashMap<String, String> = HashMap::new();
    let mut reader = Reader::from_reader(document.as_slice());
    let mut buf = Vec::new();
    let mut para: Option<ParaIn> = None;
    let mut look = RunLook::default();
    let mut in_run_props = false;
    let mut in_text = false;
    let mut link: Option<String> = None;
    // Tables: rows of cells, each cell its paragraphs' text.
    let mut tables: Vec<Vec<Vec<String>>> = Vec::new();
    let mut cell: Option<Vec<String>> = None;
    let mut depth_skip = 0usize;
    let mut last_list: Option<String> = None;

    let finish_para = |p: ParaIn, out: &mut Vec<String>, tables: &mut [Vec<Vec<String>>], cell: &mut Option<Vec<String>>, last_list: &mut Option<String>| {
        let text = p.text();
        if let Some(c) = cell.as_mut().filter(|_| !tables.is_empty()) {
            if !text.trim().is_empty() {
                c.push(text.trim().replace('\n', " "));
            }
            return;
        }
        let line = if let Some(level) = p.heading {
            if text.trim().is_empty() {
                return;
            }
            format!("{} {}", "#".repeat(level), text.trim())
        } else if let Some((num, level)) = &p.list {
            let numbered = numbering.get(num).and_then(|l| l.get(*level)).copied().unwrap_or(false);
            format!("{}{} {}", "   ".repeat(*level), if numbered { "1." } else { "-" }, text.trim())
        } else if p.code {
            format!("```\n{text}\n```")
        } else if p.quote {
            if text.trim().is_empty() {
                return;
            }
            format!("> {}", text.trim())
        } else {
            if text.trim().is_empty() {
                *last_list = None;
                return;
            }
            text.trim().to_owned()
        };
        // List items sit together, unless a new list starts (another numbering at the outer level); everything else is
        // its own block.
        let together = match (&p.list, last_list.as_ref()) {
            (Some((num, level)), Some(root)) => *level > 0 || num == root,
            _ => false,
        };
        if !together && !out.is_empty() {
            out.push(String::new());
        }
        match &p.list {
            Some((num, 0)) => *last_list = Some(num.clone()),
            Some(_) => {}
            None => *last_list = None,
        }
        out.push(line);
    };

    loop {
        let event = reader.read_event_into(&mut buf).map_err(|_| "that Word file could not be read".to_owned())?;
        if depth_skip > 0 {
            match &event {
                XmlEvent::Start(_) => depth_skip += 1,
                XmlEvent::End(_) => depth_skip -= 1,
                XmlEvent::Eof => break,
                _ => {}
            }
            buf.clear();
            continue;
        }
        match event {
            XmlEvent::Start(e) => match local(e.name()).as_str() {
                // Deleted tracked changes, field codes and text boxes' fallbacks are not the document's words.
                "del" | "instrText" | "Fallback" | "footnoteReference" => depth_skip = 1,
                "p" => para = Some(ParaIn::default()),
                "rPr" => in_run_props = true,
                "r" => look = RunLook::default(),
                "t" => in_text = true,
                "hyperlink" => {
                    link = attr(&e, "r:id").and_then(|id| rels.get(&id).cloned()).filter(|u| u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:"));
                }
                "tbl" => tables.push(Vec::new()),
                "tr" => {
                    if let Some(t) = tables.last_mut() {
                        t.push(Vec::new());
                    }
                }
                "tc" => cell = Some(Vec::new()),
                _ => {}
            },
            XmlEvent::Empty(e) => match local(e.name()).as_str() {
                "pStyle" => {
                    if let (Some(p), Some(style)) = (para.as_mut(), attr(&e, "w:val")) {
                        let lower = style.to_lowercase();
                        p.heading = headings.get(&style).copied().or_else(|| lower.strip_prefix("heading").and_then(|n| n.parse().ok()).filter(|n| (1..=6).contains(n))).or_else(|| (lower == "title").then_some(1));
                        p.quote = lower.contains("quote");
                        p.code = lower == "code" || lower.contains("htmlpreformatted") || lower.contains("sourcecode");
                    }
                }
                "ilvl" => {
                    if let Some(p) = para.as_mut() {
                        let level = attr(&e, "w:val").and_then(|v| v.parse().ok()).unwrap_or(0usize).min(8);
                        p.list = Some((p.list.take().map(|l| l.0).unwrap_or_default(), level));
                    }
                }
                "numId" => {
                    if let (Some(p), Some(num)) = (para.as_mut(), attr(&e, "w:val")) {
                        let level = p.list.as_ref().map_or(0, |l| l.1);
                        // numId 0 means "no numbering".
                        p.list = (num != "0").then_some((num, level));
                    }
                }
                "b" if in_run_props => look.bold = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "i" if in_run_props => look.italic = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "strike" | "dstrike" if in_run_props => look.strike = attr(&e, "w:val").is_none_or(|v| v != "0" && v != "false"),
                "rStyle" if in_run_props => look.code = attr(&e, "w:val").is_some_and(|v| v.to_lowercase().contains("code") || v.to_lowercase().contains("verbatim")),
                "rFonts" if in_run_props => {
                    if attr(&e, "w:ascii").is_some_and(|f| ["consolas", "courier new", "courier", "menlo", "monaco", "cascadia code", "cascadia mono"].contains(&f.to_lowercase().as_str())) {
                        look.code = true;
                    }
                }
                "tab" if !in_run_props => {
                    if let Some(p) = para.as_mut() {
                        p.pieces.push((look.clone(), link.clone(), " ".into(), false));
                    }
                }
                "br" | "cr" => {
                    if let Some(p) = para.as_mut() {
                        p.pieces.push((RunLook::default(), None, if p.code { "\n".into() } else { "\\\n".into() }, true));
                    }
                }
                "blip" => {
                    let target = attr(&e, "r:embed").and_then(|id| rels.get(&id).cloned());
                    if let (Some(p), Some(target)) = (para.as_mut(), target) {
                        let inside = target.trim_start_matches('/');
                        let inside = if inside.starts_with("word/") { inside.to_owned() } else { format!("word/{inside}") };
                        let name = match taken.get(&inside) {
                            Some(n) => Some(n.clone()),
                            None => part(&mut archive, &inside, &mut budget).and_then(|b| {
                                let ext = picture_ext(&b)?;
                                let name = format!("picture-{}.{}", pictures.len() + 1, if ext == "jpeg" { "jpg" } else { ext });
                                pictures.push((name.clone(), b));
                                taken.insert(inside.clone(), name.clone());
                                Some(name)
                            }),
                        };
                        if let Some(name) = name {
                            p.pieces.push((RunLook::default(), None, format!("![]({}/{name})", files.replace(' ', "%20")), true));
                        }
                    }
                }
                _ => {}
            },
            XmlEvent::Text(t) if in_text => {
                if let Some(p) = para.as_mut() {
                    let text = t.decode().map(|c| c.into_owned()).unwrap_or_default();
                    p.pieces.push((look.clone(), link.clone(), text, false));
                }
            }
            // `&amp;` and the like arrive on their own.
            XmlEvent::GeneralRef(r) if in_text => {
                if let Some(p) = para.as_mut() {
                    let named = r.decode().map(|n| n.into_owned()).unwrap_or_default();
                    let text = match r.resolve_char_ref() {
                        Ok(Some(c)) => c.to_string(),
                        _ => match named.as_str() {
                            "amp" => "&".into(),
                            "lt" => "<".into(),
                            "gt" => ">".into(),
                            "quot" => "\"".into(),
                            "apos" => "'".into(),
                            _ => String::new(),
                        },
                    };
                    p.pieces.push((look.clone(), link.clone(), text, false));
                }
            }
            XmlEvent::End(e) => match local(e.name()).as_str() {
                "t" => in_text = false,
                "rPr" => in_run_props = false,
                "hyperlink" => link = None,
                "p" => {
                    if let Some(p) = para.take() {
                        finish_para(p, &mut out, &mut tables, &mut cell, &mut last_list);
                    }
                }
                "tc" => {
                    if let (Some(c), Some(row)) = (cell.take(), tables.last_mut().and_then(|t| t.last_mut())) {
                        row.push(c.join("<br>"));
                    }
                }
                "tbl" => {
                    if let Some(rows) = tables.pop() {
                        let table = table_markdown(&rows);
                        if !table.is_empty() {
                            if let Some(c) = cell.as_mut() {
                                // A table inside a cell: its words only.
                                c.push(rows.iter().flatten().cloned().collect::<Vec<_>>().join(" "));
                            } else {
                                if !out.is_empty() {
                                    out.push(String::new());
                                }
                                out.push(table);
                                last_list = None;
                            }
                        }
                    }
                }
                _ => {}
            },
            XmlEvent::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    let mut markdown = out.join("\n");
    // Code paragraphs that follow each other become one block.
    markdown = markdown.replace("\n```\n\n```\n", "\n");
    markdown.push('\n');
    Ok(Imported { markdown, pictures })
}

fn table_markdown(rows: &[Vec<String>]) -> String {
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return String::new();
    }
    let line = |cells: &[String]| {
        let mut all: Vec<String> = cells.iter().map(|c| c.replace('|', "\\|")).collect();
        all.resize(width, String::new());
        format!("| {} |", all.join(" | "))
    };
    // A heading row Word shows bold reads as plain headings.
    let head: Vec<String> = rows[0].iter().map(|c| c.strip_prefix("**").and_then(|c| c.strip_suffix("**")).filter(|c| !c.contains("**")).unwrap_or(c).to_owned()).collect();
    let mut out = vec![line(&head), format!("|{}", " --- |".repeat(width))];
    out.extend(rows[1..].iter().map(|r| line(r)));
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_part(docx: &[u8], name: &str) -> String {
        let mut a = zip::ZipArchive::new(Cursor::new(docx)).unwrap();
        let mut s = String::new();
        a.by_name(name).unwrap().read_to_string(&mut s).unwrap();
        s
    }

    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x03, 0x20, 0, 0, 0x01, 0x90, 8, 6, 0, 0, 0,
    ];

    #[test]
    fn a_document_goes_to_word_with_its_headings_marks_lists_quote_code_table_link_and_picture() {
        let md = "# Plan\n\nWe **ship** on *Friday* with ~~no~~ `cargo`.\n\n- one\n- two\n  1. nested\n\n1. first\n2. second\n\n- [x] done\n\n> Quoted & 2 < 3\n\n```\nfn a() {}\nlet b;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[site](https://example.com) and [doc](Other.md)\n\n---\n\n![a chart](Plan%20files/chart.png)\n";
        let docx = markdown_to_docx(md, "Plan", &|url| (url == "Plan%20files/chart.png").then(|| PNG_1X1.to_vec())).unwrap();
        let doc = read_part(&docx, "word/document.xml");
        assert!(doc.contains("<w:pStyle w:val=\"Heading1\"/></w:pPr><w:r><w:t xml:space=\"preserve\">Plan</w:t>"), "{doc}");
        assert!(doc.contains("<w:rPr><w:b/></w:rPr><w:t xml:space=\"preserve\">ship</w:t>"));
        assert!(doc.contains("<w:rPr><w:i/></w:rPr><w:t xml:space=\"preserve\">Friday</w:t>"));
        assert!(doc.contains("<w:strike/>") && doc.contains("CodeChar"));
        assert!(doc.contains("<w:numPr><w:ilvl w:val=\"1\"/>"), "the nested item is a level down");
        assert!(doc.contains("☒ "));
        assert!(doc.contains("<w:pStyle w:val=\"Quote\"/>"), "{doc}");
        assert!(doc.contains("Quoted &amp; 2 ") && doc.contains(">&lt;<"));
        assert_eq!(doc.matches("<w:pStyle w:val=\"Code\"/>").count(), 2, "one paragraph per line of code");
        assert!(doc.contains("<w:tbl>") && doc.contains("<w:tblHeader/>"));
        assert!(doc.contains("<w:hyperlink r:id=\"rId10\">"), "only the web link is a link");
        assert!(doc.contains(">doc</w:t>"), "a workspace link keeps its words");
        assert!(doc.contains("<w:bottom w:val=\"single\""), "the divider");
        assert!(doc.contains("<wp:extent cx=\"5486400\" cy=\"2743200\"/>"), "800x400 drawn 6 inches wide: {doc}");
        let rels = read_part(&docx, "word/_rels/document.xml.rels");
        assert!(rels.contains("Target=\"https://example.com\" TargetMode=\"External\"") && rels.contains("Target=\"media/image1.png\""));
        let numbering = read_part(&docx, "word/numbering.xml");
        assert!(numbering.contains("<w:num w:numId=\"3\"><w:abstractNumId w:val=\"1\"/><w:lvlOverride"), "the second numbered list starts at 1 again: {numbering}");
        assert!(read_part(&docx, "docProps/core.xml").contains("<dc:title>Plan</dc:title>"));
        assert!(!read_part(&docx, "word/document.xml").is_empty());
    }

    #[test]
    fn a_word_file_made_here_reads_back_as_the_same_markdown() {
        let md = "# Plan\n\nWe **ship** on *Friday*, see [site](https://example.com).\n\n- one\n- two\n   - nested\n\n1. first\n2. second\n\n> A quote\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![a chart](Plan%20files/chart.png)\n";
        let docx = markdown_to_docx(md, "Plan", &|_| Some(PNG_1X1.to_vec())).unwrap();
        let back = docx_to_markdown(&docx, "Imported files").unwrap();
        assert_eq!(
            back.markdown,
            "# Plan\n\nWe **ship** on *Friday*, see [site](https://example.com).\n\n- one\n- two\n   - nested\n\n1. first\n1. second\n\n> A quote\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![](Imported%20files/picture-1.png)\n"
        );
        assert_eq!(back.pictures.len(), 1);
        assert_eq!(back.pictures[0].0, "picture-1.png");
    }

    #[test]
    fn markdown_characters_in_a_word_file_stay_text_and_junk_is_refused() {
        let md = "Prices *in* 2026: 3 \\* 4 \\[x\\]\n";
        let docx = markdown_to_docx(md, "T", &|_| None).unwrap();
        let back = docx_to_markdown(&docx, "T files").unwrap();
        assert_eq!(back.markdown, "Prices *in* 2026: 3 \\* 4 \\[x\\]\n");
        assert!(docx_to_markdown(b"not a zip", "x").is_err());
        assert_eq!(picture_size(PNG_1X1), Some((800, 400)));
    }
}
