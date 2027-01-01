//! An app's file as a small model now and then writes it: names without quotes, text in single quotes, a comma too many.
//! It means one thing only, so it is saved as the JSON it stands for, and not sent back to be written all over again.

use super::*;

/// The same file as proper JSON, when `text` is an app's JSON file that is not and can be read without guessing.
pub(super) fn mended(path: &str, text: &str) -> Option<String> {
    let low = path.to_lowercase();
    let theirs = (low.ends_with(".json") || low.ends_with(".ipynb")) && mobius_apps::things().any(|t| t.page && !t.is_folder && t.holds(path));
    if !theirs || serde_json::from_str::<Value>(text).is_ok() {
        return None;
    }
    let out = strict(text)?;
    serde_json::from_str::<Value>(&out).is_ok_and(|v| v.is_object()).then_some(out)
}

/// `text` with every name and text in double quotes and no comma before a closing bracket. None where a text never ends.
fn strict(text: &str) -> Option<String> {
    let all: Vec<char> = text.chars().collect();
    let next = |from: usize| all[from..].iter().position(|c| !c.is_whitespace()).map(|n| from + n);
    let mut out = String::with_capacity(text.len() + text.len() / 8);
    let mut i = 0;
    while i < all.len() {
        match all[i] {
            quote @ ('"' | '\'') => {
                out.push('"');
                i += 1;
                loop {
                    match *all.get(i)? {
                        '\\' => {
                            let after = *all.get(i + 1)?;
                            if after != '\'' { out.push('\\'); }
                            out.push(after);
                            i += 2;
                        }
                        c if c == quote => break,
                        '"' => { out.push_str("\\\""); i += 1; }
                        c => { out.push(c); i += 1; }
                    }
                }
                out.push('"');
                i += 1;
            }
            ',' if next(i + 1).is_some_and(|n| matches!(all[n], '}' | ']')) => i += 1,
            c if c.is_alphabetic() || c == '_' || c == '$' => {
                let end = all[i..].iter().position(|c| !(c.is_alphanumeric() || matches!(c, '_' | '$' | '-'))).map_or(all.len(), |n| i + n);
                let word: String = all[i..end].iter().collect();
                // A name stands before a colon; any other bare word is true, false or null, or it is no JSON after all.
                if next(end).is_some_and(|n| all[n] == ':') { out.push_str(&format!("\"{word}\"")); } else { out.push_str(&word); }
                i = end;
            }
            c => {
                out.push(c);
                i += 1;
                // A number is taken whole, so that the e of 1e5 is no word.
                while c.is_ascii_digit() && all.get(i).is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-')) {
                    out.push(all[i]);
                    i += 1;
                }
            }
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_means_one_thing_is_read_as_that() {
        let board = mended("boards/Retro/Retro.json", "{version:1, items:[{id:'s1',type:\"sticky\",x:-1.5e2,y:0,text:'It\\'s \"late\"',locked:true,},],}").unwrap();
        assert_eq!(serde_json::from_str::<Value>(&board).unwrap(), json!({ "version": 1, "items": [{ "id": "s1", "type": "sticky", "x": -150.0, "y": 0, "text": "It's \"late\"", "locked": true }] }));
        // Right already, no app's file, cut short, or not to be read without guessing: left as it was written.
        for (path, text) in [("boards/A/B.json", "{\"a\":1}"), ("code/app/x.json", "{a:1}"), ("boards/A/B.json", "{a:[1,2"), ("boards/A/B.json", "{a:'b"), ("boards/A/B.json", "{a:b}"), ("boards/A/B.json", "{a:1 b:2}"), ("boards/A/B.json", "# Retro")] {
            assert_eq!(mended(path, text), None, "{path} {text}");
        }
    }
}
