//! A link to a web page whose place is a number of `browser.look`'s ("[29](https://shop.example/lamp#29)"). Those numbers
//! are for pressing things and are no places on the page, so the link would stop at its top. It is made to lead to the
//! words it stands beside in the text ("#:~:text=", which every browser shows and marks where the page has them).

/// The words a browser looks for, percent-encoded: in such a link `-`, `,` and `&` mean something of their own.
fn encoded(words: &str) -> String {
    words.bytes().map(|b| if b.is_ascii_alphanumeric() { char::from(b).to_string() } else { format!("%{b:02X}") }).collect()
}

/// What stands just before the link in its cell or its line, without its marks and without links before it.
fn beside(before: &str) -> Option<String> {
    let line = before.rsplit('\n').next().unwrap_or_default();
    let cell = line.rsplit('|').next().unwrap_or_default();
    let mut plain = String::new();
    let mut rest = cell;
    // "14,99 € [18](…)": a link's number goes with its address, and one with words keeps them.
    while let Some(at) = rest.find('[') {
        plain.push_str(&rest[..at]);
        let Some((label, _, after)) = link_at(&rest[at..]) else {
            plain.push('[');
            rest = &rest[at + 1..];
            continue;
        };
        if number(label).is_none() {
            plain.push_str(label);
        }
        rest = after;
    }
    plain.push_str(rest);
    let words = plain.replace(['*', '`'], "").split_whitespace().collect::<Vec<_>>().join(" ");
    let words = words.trim_start_matches(['-', '>', '#', ' ']).trim_end_matches(['.', ',', ';', ':', '(', ' ']).trim();
    (words.chars().any(char::is_alphanumeric) && words.chars().count() <= 200).then(|| words.to_owned())
}

/// The link `text` begins with: its words, its address, and what comes after it. Brackets inside its words may pair.
fn link_at(text: &str) -> Option<(&str, &str, &str)> {
    let mut deep = 0usize;
    let close = text.char_indices().find_map(|(i, c)| match c {
        '[' => { deep += 1; None }
        ']' => { deep -= 1; (deep == 0).then_some(i) }
        '\n' => Some(0),
        _ => None,
    }).filter(|i| *i > 0)?;
    let address = text[close + 1..].strip_prefix('(')?;
    let end = address.find([')', '\n', ' '])?;
    address[end..].starts_with(')').then(|| (&text[1..close], &address[..end], &address[end + 1..]))
}

/// The number a link's words are, and nothing else: "29", "[29]" or "\[29\]".
fn number(label: &str) -> Option<&str> {
    let n = label.trim_matches(['[', ']', '\\', ' ']);
    (!n.is_empty() && n.len() <= 4 && n.bytes().all(|b| b.is_ascii_digit())).then_some(n)
}

/// `text` with each such link leading to its words, or to the page alone where it has none beside it. None when it has no such link.
pub(super) fn mended(path: &str, text: &str) -> Option<String> {
    if !path.to_lowercase().ends_with(".md") || !text.contains("](http") {
        return None;
    }
    let mut out = String::with_capacity(text.len() + 64);
    let (mut rest, mut any) = (text, false);
    while let Some(at) = rest.find('[') {
        out.push_str(&rest[..at]);
        let from = &rest[at..];
        let found = link_at(from).and_then(|(label, url, after)| {
            let (page, place) = url.split_once('#')?;
            (page.starts_with("http") && number(label) == Some(place)).then_some((label, page, after))
        });
        let Some((label, page, after)) = found else {
            out.push('[');
            rest = &from[1..];
            continue;
        };
        let place = beside(&out).map(|w| format!("#:~:text={}", encoded(&w))).unwrap_or_default();
        out.push_str(&format!("[{label}]({page}{place})"));
        rest = after;
        any = true;
    }
    out.push_str(rest);
    any.then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_of_browser_look_leads_to_the_words_beside_it() {
        let table = "| | [TERTIAL](https://shop.example/t/) |\n| --- | --- |\n| Bulb | E27 globe opal white [29](https://shop.example/t/#29) |\n| Price | **14,99 €** [\\[18\\]](https://shop.example/t/#18) |\n";
        let said = mended("notes/Research/Lamps.md", table).unwrap();
        assert!(said.contains("white [29](https://shop.example/t/#:~:text=E27%20globe%20opal%20white) |"), "{said}");
        assert!(said.contains("[\\[18\\]](https://shop.example/t/#:~:text=14%2C99%20%E2%82%AC) |"), "{said}");
        assert!(said.starts_with("| | [TERTIAL](https://shop.example/t/) |"));
        // Two in one cell: the second has the words of its own side and the first's.
        assert_eq!(mended("a.md", "- Steel, [4](https://a.example#4) [7](https://a.example#7)").unwrap(), "- Steel, [4](https://a.example#:~:text=Steel) [7](https://a.example#:~:text=Steel)");
        // No words beside it: the page alone.
        assert_eq!(mended("a.md", "| [[3]](https://a.example/x#3) |").unwrap(), "| [[3]](https://a.example/x) |");
    }

    #[test]
    fn every_other_link_is_left_as_it_is() {
        for text in ["See [29](https://a.example/p#section)", "[part 2](https://a.example/p#2)", "[1](https://a.example/p)", "[1](other.md#1)", "- [ ] buy [this", "[a](https://a.example/p#:~:text=x)", "]("] {
            assert_eq!(mended("a.md", text), None, "{text}");
        }
        assert_eq!(mended("code/a.js", "[29](https://a.example#29)"), None);
    }
}
