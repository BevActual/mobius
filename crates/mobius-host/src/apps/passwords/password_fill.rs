//! Passwords in the Browser: which entries belong to the page a tab shows, and filling one's user name and password
//! into the page's sign-in form when the person asks (the key button in the address bar).
//!
//! The host decides, not the window or the page: an entry is offered only for its own site (the same host, or a host
//! under it), only on https (or this computer), and never on a tab Mobius is using. The page script checks the site
//! again where it runs, so a page that moved on meanwhile is not filled. It runs in the isolated world (no page
//! scripts see it), fills and does not submit: the person presses Sign in. Mobius has no tool that calls this.

use serde_json::json;

/// Hosts under which anyone can have a site of their own: an entry for one of these (or for a bare suffix such as
/// `co.uk`) only matches that exact host, never the sites under it.
const SHARED: &[&str] = &[
    "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "herokuapp.com", "web.app",
    "firebaseapp.com", "appspot.com", "azurewebsites.net", "azurestaticapps.net", "cloudfront.net", "amazonaws.com",
    "blogspot.com", "wordpress.com", "myshopify.com", "onrender.com", "fly.dev", "glitch.me", "repl.co", "surge.sh",
    "ngrok.io", "ngrok-free.app", "trycloudflare.com", "sharepoint.com", "notion.site", "wixsite.com", "squarespace.com",
];

/// Whether sites under `host` belong to whoever has `host`: not for a top-level or public suffix (`com`, `co.uk`)
/// or a shared host (`github.io`).
fn owns_below(host: &str) -> bool {
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 || SHARED.iter().any(|s| host == *s || host.ends_with(&format!(".{s}"))) {
        return false;
    }
    // `co.uk`, `com.au`, `org.nz`…: a second-level suffix under a country.
    !(labels.len() == 2 && labels[1].len() == 2 && matches!(labels[0], "co" | "com" | "net" | "org" | "gov" | "ac" | "edu" | "ne" | "or" | "go"))
}

/// Whether a page at `page_host` is the site of an entry saved for `entry_host` (both as `host_of` gives them): the
/// same host, or one under it when the entry's host is its owner's own (not a shared or public suffix).
#[must_use]
pub fn same_site(page_host: &str, entry_host: &str) -> bool {
    !entry_host.is_empty() && !page_host.is_empty() && (page_host == entry_host || (owns_below(entry_host) && page_host.ends_with(&format!(".{entry_host}"))))
}

/// Whether a page address may be filled at all: https, or plain http on this computer.
#[must_use]
pub fn fillable(url: &str) -> bool {
    let url = url.trim().to_ascii_lowercase();
    if url.starts_with("https://") {
        return true;
    }
    let host = crate::apps::passwords::password_import::host_of(&url);
    url.starts_with("http://") && matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]")
}

const FILL: &str = r#"((host, user, pass) => {
  const here = location.hostname.toLowerCase().replace(/^www\./, '');
  if (here !== host && !here.endsWith('.' + host)) return { ok: false, what: 'the page is no longer that site' };
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return { ok: false, what: 'the page is not secure' };
  const usable = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && !el.disabled && !el.readOnly;
  };
  const texts = [...document.querySelectorAll('input')].filter((el) => usable(el) && ['text', 'email', 'tel', ''].includes(el.type));
  const secret = [...document.querySelectorAll('input[type="password"]')].find(usable) ?? null;
  let name = null;
  if (secret) {
    const scope = secret.form ? [...secret.form.querySelectorAll('input')] : [...document.querySelectorAll('input')];
    const before = scope.filter((el) => texts.includes(el) && (el.compareDocumentPosition(secret) & Node.DOCUMENT_POSITION_FOLLOWING));
    name = before[before.length - 1] ?? null;
  } else {
    name = texts.find((el) => /username|email/.test(el.autocomplete)) ?? texts.find((el) => el.type === 'email')
      ?? texts.find((el) => /user|email|login|account|identifier/i.test(`${el.name} ${el.id}`)) ?? null;
  }
  const put = (el, value) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (name && user) put(name, user);
  if (secret && pass) put(secret, pass);
  if (secret) secret.focus();
  const filled = secret && name && user ? 'both' : secret ? 'password' : name && user ? 'username' : 'none';
  return { ok: filled !== 'none', what: filled };
})"#;

/// The script that fills the page; its arguments are JSON-encoded, never joined into the code.
#[must_use]
pub fn fill_script(host: &str, username: &str, password: &str) -> zeroize::Zeroizing<String> {
    zeroize::Zeroizing::new(format!("({FILL})({},{},{})", json!(host), json!(username), json!(password)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_entrys_own_site_over_https_is_filled() {
        assert!(same_site("bank.example", "bank.example"));
        assert!(same_site("login.bank.example", "bank.example"));
        assert!(!same_site("bank.example.evil.io", "bank.example"));
        assert!(!same_site("evilbank.example", "bank.example"));
        assert!(!same_site("bank.example", ""));
        assert!(same_site("ann.github.io", "ann.github.io"));
        assert!(!same_site("evil.github.io", "github.io"));
        assert!(!same_site("x.ann.vercel.app", "ann.vercel.app"));
        assert!(!same_site("shop.co.uk", "co.uk"));
        assert!(same_site("login.shop.co.uk", "shop.co.uk"));
        assert!(fillable("https://bank.example/login"));
        assert!(fillable("http://localhost:3000/"));
        assert!(!fillable("http://bank.example/"));
        assert!(!fillable("file:///c:/x.html"));
        let s = fill_script("a.example", "ann\"); alert(1); (\"", "p\u{2028}w");
        assert!(s.ends_with(r#"("a.example","ann\"); alert(1); (\"","p\u2028w")"#) || s.contains(r#""ann\"); alert(1); (\"""#), "{}", s.as_str());
        assert!(!FILL.contains("fetch(") && !FILL.contains("XMLHttpRequest") && !FILL.contains("requestSubmit") && !FILL.contains(".submit("));
    }
}
