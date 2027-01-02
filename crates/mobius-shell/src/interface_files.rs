//! The interface's files, which the program carries (build.rs makes them small and puts them in).
use std::borrow::Cow;
use std::io::Read;

/// Each file's path, whether it was made small, and what is in it, in the order of the paths.
static FILES: &[(&str, bool, &[u8])] = include!(concat!(env!("OUT_DIR"), "/interface.rs"));

/// What the interface may load and reach, said with its page.
pub const POLICY: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' media: http://media.localhost blob:; connect-src 'self' media: http://media.localhost wss:; worker-src 'self' blob:; frame-src 'self' http://play.localhost play:; object-src 'none'; base-uri 'none'; form-action 'none'";

pub struct File {
    pub body: Cow<'static, [u8]>,
    pub kind: &'static str,
}

/// The file at the path of an address; the page itself for a path that names none, as the page's own places do.
pub fn at(path: &str) -> Option<File> {
    let path = percent_encoding::percent_decode_str(path).decode_utf8_lossy();
    let path = path.trim_matches('/');
    file(path).or_else(|| file("index.html"))
}

fn file(path: &str) -> Option<File> {
    let (_, small, bytes) = FILES[FILES.binary_search_by(|(name, ..)| (*name).cmp(path)).ok()?];
    let body = if small {
        let mut whole = Vec::new();
        brotli_decompressor::Decompressor::new(bytes, 4096).read_to_end(&mut whole).ok()?;
        whole.into()
    } else {
        bytes.into()
    };
    Some(File { body, kind: kind(path) })
}

fn kind(path: &str) -> &'static str {
    match path.rsplit_once('.').map_or("", |(_, end)| end) {
        "html" => "text/html",
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" | "map" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webp" => "image/webp",
        "jpg" => "image/jpeg",
        "woff2" => "font/woff2",
        "mp3" => "audio/mpeg",
        "wasm" => "application/wasm",
        "txt" => "text/plain",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_is_there_whole_and_answers_for_places_that_are_no_file() {
        let page = at("/").unwrap();
        assert_eq!(page.kind, "text/html");
        assert!(page.body.to_ascii_lowercase().starts_with(b"<!doctype html>"));
        assert_eq!(at("/index.html").unwrap().body, page.body);
        assert_eq!(at("/nothing/here").unwrap().body, page.body);
    }

    #[test]
    fn every_file_can_be_found_and_read() {
        assert!(FILES.is_sorted_by_key(|(path, ..)| *path));
        for (path, ..) in FILES {
            let found = at(&format!("/{path}")).unwrap();
            assert!(path.ends_with(".html") || found.kind != "text/html", "{path}");
        }
    }

    /// A kind the page's own rules turn away (a script said to be data) would only show in the running app.
    #[test]
    fn every_file_of_the_interface_has_a_kind_of_its_own() {
        let unknown: Vec<_> = FILES.iter().filter(|(path, ..)| kind(path) == "application/octet-stream" && !path.ends_with(".bin")).collect();
        assert!(unknown.is_empty(), "{:?}", unknown.iter().map(|(path, ..)| path).collect::<Vec<_>>());
    }
}
