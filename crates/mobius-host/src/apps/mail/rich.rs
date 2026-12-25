//! A message written with a little Markdown (**bold**, *italic*, [links](https://…), lists, headings) goes out with
//! an HTML part beside its plain text, so it reads formatted in the other person's mail app, as Superhuman and
//! Gmail send it. Plain writing stays plain text only. Nothing the writer typed as HTML is passed through: it is
//! shown as the characters typed.

use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};

/// The HTML for `body`, or None when it uses no formatting (a reply's quote alone is not formatting).
pub fn rich_html(body: &str) -> Option<String> {
    let options = Options::ENABLE_STRIKETHROUGH;
    let formatted = Parser::new_ext(body, options).any(|e| {
        matches!(
            e,
            Event::Start(Tag::Strong | Tag::Emphasis | Tag::Strikethrough | Tag::Link { .. } | Tag::List(_) | Tag::Heading { .. } | Tag::CodeBlock(_)) | Event::Code(_)
        )
    });
    if !formatted {
        return None;
    }
    let mut out = String::from("<div style=\"font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:14px;line-height:1.5\">");
    // A link whose address is not the web or mail is written as its text only.
    let mut links: Vec<bool> = Vec::new();
    for event in Parser::new_ext(body, options) {
        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph => out.push_str("<p style=\"margin:0 0 1em\">"),
                Tag::Heading { level, .. } => out.push_str(&format!("<{level}>")),
                Tag::BlockQuote(_) => out.push_str("<blockquote style=\"margin:0 0 1em;padding-left:1em;border-left:2px solid #ccc;color:#555\">"),
                Tag::CodeBlock(_) => out.push_str("<pre style=\"font-family:monospace\">"),
                Tag::List(Some(1)) => out.push_str("<ol>"),
                Tag::List(Some(n)) => out.push_str(&format!("<ol start=\"{n}\">")),
                Tag::List(None) => out.push_str("<ul>"),
                Tag::Item => out.push_str("<li>"),
                Tag::Emphasis => out.push_str("<em>"),
                Tag::Strong => out.push_str("<strong>"),
                Tag::Strikethrough => out.push_str("<s>"),
                Tag::Link { link_type, dest_url, .. } => {
                    let url = dest_url.trim();
                    let lower = url.to_ascii_lowercase();
                    let ok = matches!(link_type, LinkType::Inline | LinkType::Autolink | LinkType::Email | LinkType::Reference | LinkType::Shortcut | LinkType::Collapsed)
                        && (lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:") || (link_type == LinkType::Email && url.contains('@')));
                    if ok {
                        let href = if link_type == LinkType::Email && !lower.starts_with("mailto:") { format!("mailto:{url}") } else { url.to_owned() };
                        out.push_str(&format!("<a href=\"{}\">", escape(&href)));
                    }
                    links.push(ok);
                }
                _ => {}
            },
            Event::End(tag) => match tag {
                TagEnd::Paragraph => out.push_str("</p>"),
                TagEnd::Heading(level) => out.push_str(&format!("</{level}>")),
                TagEnd::BlockQuote(_) => out.push_str("</blockquote>"),
                TagEnd::CodeBlock => out.push_str("</pre>"),
                TagEnd::List(true) => out.push_str("</ol>"),
                TagEnd::List(false) => out.push_str("</ul>"),
                TagEnd::Item => out.push_str("</li>"),
                TagEnd::Emphasis => out.push_str("</em>"),
                TagEnd::Strong => out.push_str("</strong>"),
                TagEnd::Strikethrough => out.push_str("</s>"),
                TagEnd::Link => {
                    if links.pop().unwrap_or(false) {
                        out.push_str("</a>");
                    }
                }
                _ => {}
            },
            Event::Text(t) | Event::Html(t) | Event::InlineHtml(t) => out.push_str(&escape(&t)),
            Event::Code(t) => out.push_str(&format!("<code style=\"font-family:monospace\">{}</code>", escape(&t))),
            // Lines stay as they were written: mail is read line by line.
            Event::SoftBreak | Event::HardBreak => out.push_str("<br>"),
            Event::Rule => out.push_str("<hr>"),
            _ => {}
        }
    }
    out.push_str("</div>");
    Some(out)
}

/// The plain text that goes beside (or instead of) the HTML: the words as they read, without Markdown's marks.
/// Formatted writing loses its marks (a link reads "text (address)", lists keep "- " and "1. ", quotes "> ");
/// plain writing goes as written, but for the backslashes the formatted message box puts before a typed `*` or `_`.
pub fn plain_text(body: &str) -> String {
    if rich_html(body).is_none() {
        return unescape(body);
    }
    let mut w = Plain::default();
    let mut links: Vec<(String, usize)> = Vec::new();
    let mut lists: Vec<Option<u64>> = Vec::new();
    for event in Parser::new_ext(body, Options::ENABLE_STRIKETHROUGH) {
        match event {
            Event::Start(tag) => match tag {
                Tag::Paragraph | Tag::Heading { .. } | Tag::CodeBlock(_) => w.block(),
                Tag::BlockQuote(_) => {
                    w.block();
                    w.quotes += 1;
                }
                Tag::List(start) => {
                    if lists.is_empty() { w.block() } else { w.need(1) }
                    lists.push(start);
                }
                Tag::Item => {
                    w.need(1);
                    let indent = "  ".repeat(lists.len().saturating_sub(1));
                    let mark = match lists.last_mut() {
                        Some(Some(n)) => {
                            *n += 1;
                            format!("{}. ", *n - 1)
                        }
                        _ => "- ".to_owned(),
                    };
                    w.text(&format!("{indent}{mark}"));
                    // A loose item's own paragraph goes on the item's line.
                    w.item_open = true;
                }
                Tag::Link { dest_url, .. } => links.push((dest_url.to_string(), w.out.len())),
                _ => {}
            },
            Event::End(tag) => match tag {
                TagEnd::BlockQuote(_) => w.quotes = w.quotes.saturating_sub(1),
                TagEnd::List(_) => {
                    lists.pop();
                }
                TagEnd::Link => {
                    if let Some((url, from)) = links.pop() {
                        let words = w.out.get(from..).unwrap_or("").trim().to_owned();
                        let shown = url.strip_prefix("mailto:").unwrap_or(&url).to_owned();
                        let bare = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")).unwrap_or(&url);
                        if !url.is_empty() && words != shown && words != url && words != bare {
                            w.text(&format!(" ({shown})"));
                        }
                    }
                }
                _ => {}
            },
            Event::Text(t) | Event::Code(t) | Event::Html(t) | Event::InlineHtml(t) => {
                for (i, piece) in t.split('\n').enumerate() {
                    if i > 0 {
                        w.need(1);
                    }
                    if !piece.is_empty() {
                        // The signature's line keeps its space ("-- "), as mail apps look for it.
                        w.text(if piece == "--" && w.at_line_start() { "-- " } else { piece });
                    }
                }
            }
            Event::SoftBreak | Event::HardBreak => w.need(1),
            Event::Rule => {
                w.block();
                w.text("----");
            }
            _ => {}
        }
    }
    w.out.trim_end().to_owned()
}

/// Writes lines with the quote marks in front, and one blank line between blocks.
#[derive(Default)]
struct Plain {
    out: String,
    quotes: usize,
    /// Before the next words: 1 a new line, 2 a blank line between.
    pending: u8,
    /// The quote depth the blank line belongs to.
    blank_quotes: usize,
    item_open: bool,
}

impl Plain {
    fn block(&mut self) {
        if self.item_open {
            return;
        }
        if !self.out.is_empty() && self.pending < 2 {
            self.pending = 2;
            self.blank_quotes = self.quotes;
        }
    }
    fn need(&mut self, n: u8) {
        if !self.out.is_empty() && self.pending < n {
            self.pending = n;
        }
    }
    fn at_line_start(&self) -> bool {
        self.pending > 0 || self.out.is_empty()
    }
    fn text(&mut self, t: &str) {
        let fresh = self.at_line_start();
        if self.pending == 2 {
            self.out.push('\n');
            self.out.push_str(&">".repeat(self.blank_quotes.min(self.quotes)));
        }
        if self.pending > 0 {
            self.out.push('\n');
        }
        if fresh && self.quotes > 0 {
            self.out.push_str(&"> ".repeat(self.quotes));
        }
        self.pending = 0;
        self.item_open = false;
        self.out.push_str(t);
    }
}

/// `\*` back to `*`: Markdown's escapes for punctuation, as a reader would see them.
fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\'
            && let Some(&n) = chars.peek()
            && n.is_ascii_punctuation()
        {
            out.push(n);
            chars.next();
            continue;
        }
        out.push(c);
    }
    out
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_writing_and_a_quote_stay_plain() {
        assert_eq!(rich_html("Hi Rui,\n\nThursday works.\n\n> Could you send the headcount?"), None);
        assert_eq!(rich_html("2 * 3 = 6, and a_b_c"), None);
    }

    #[test]
    fn formatting_goes_out_as_html_with_lines_kept_and_nothing_typed_as_html_passed_through() {
        let html = rich_html("Hi **Rui**,\nsee *this*:\n\n- one\n- [two](https://x.example/a?b=1&c=2)\n\n<script>alert(1)</script>\n\nA [bad](javascript:alert(1)) link").unwrap();
        assert!(html.contains("Hi <strong>Rui</strong>,<br>see <em>this</em>:"));
        assert!(html.contains("<ul><li>one</li><li><a href=\"https://x.example/a?b=1&amp;c=2\">two</a></li></ul>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!html.contains("javascript:"));
        assert!(html.contains("A bad link"));
        assert!(rich_html("1. first\n2. second").unwrap().contains("<ol><li>first</li><li>second</li></ol>"));
    }
    #[test]
    fn the_plain_text_reads_as_the_words_without_marks() {
        assert_eq!(plain_text("Price is 5 \\* 3 and a\\_b, C:\\Users"), "Price is 5 * 3 and a_b, C:\\Users");
        assert_eq!(plain_text("Hi Rui,\n\nThursday works.\n\n> Could you send it?"), "Hi Rui,\n\nThursday works.\n\n> Could you send it?");
        let plain = plain_text("Bring **wine** and *bread*, see [the list](https://x.example/l).\nThanks\n\n- red\n- white\n\n1. one\n2. two\n\n-- \nAna\n\nOn Sun, Rui wrote:\n> Hi!\n>\n> Rui");
        assert_eq!(plain, "Bring wine and bread, see the list (https://x.example/l).\nThanks\n\n- red\n- white\n\n1. one\n2. two\n\n-- \nAna\n\nOn Sun, Rui wrote:\n\n> Hi!\n>\n> Rui");
    }
}
