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
}
