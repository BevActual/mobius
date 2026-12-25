//! A sign-in code that came by email, filled into the page that asks for it.
//!
//! Which message holds a code, whose code it is, and where on the page it goes. A code is offered only on a page of the
//! site that sent it (the same registered name, by the public suffix list), only over https (or this computer), only for
//! a few minutes and never on a tab Mobius is using: a page that pretends to be a bank is not the bank's site, so it is
//! never offered the bank's code. The person presses to fill it, and it is not submitted. Found on this computer from
//! the mail that is here; no model reads it, and Mobius has no tool that calls this.
use std::sync::OnceLock;

use regex::Regex;
use serde_json::json;

/// How long after it was sent a code is offered, in ms: most stop working within ten minutes.
pub const FRESH_MS: i64 = 10 * 60 * 1000;

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("a fixed pattern"))
}

/// Words that say a code to sign in or prove who you are stands here.
fn speaks_of_a_code(line: &str) -> bool {
    static YES: OnceLock<Regex> = OnceLock::new();
    static NO: OnceLock<Regex> = OnceLock::new();
    re(&YES, r"(?i)\b(verification|security|sign[- ]?in|log[- ]?in|one[- ]time|confirmation|access|authentication|authorization|two[- ]factor|2fa|temporary|single[- ]use)[- ](code|pin|password|number)\b|\bpasscode\b|\botp\b|\b(your|this|following|the) (\S+ )?code\b|\bcode( is|:)|\b(verify|verifying) your\b|\bis your .{0,40}\bcode\b").is_match(line)
        && !re(&NO, r"(?i)\b(promo|promotion|discount|coupon|voucher|gift|referral|order|booking|reservation|tracking|zip|postal|post|area|dress|source)\b[ -]*(code|number)?").is_match(line)
}

/// The codes in a line, as they are typed: `482 913` is `482913`.
fn codes(line: &str) -> Vec<String> {
    static CODE: OnceLock<Regex> = OnceLock::new();
    let found = re(&CODE, r"\d{3}[ -]\d{3}|\d{4,8}|[A-Z0-9]{3,4}-[A-Z0-9]{3,4}|[A-Z0-9]{5,8}");
    found
        .find_iter(line)
        .filter(|m| {
            // Whole words only, and not a piece of an amount, a date, a time, a phone number or an address.
            let before = line[..m.start()].chars().next_back();
            let mut after = line[m.end()..].chars();
            let next = after.next();
            let joined = |c: char| c.is_alphanumeric() || matches!(c, '-' | '/' | '+' | '#' | '$' | '€' | '£' | '@' | '=' | '_' | '&' | '%');
            let goes_on = matches!(next, Some('.' | ',' | ':')) && after.next().is_some_and(|c| c.is_ascii_digit());
            !before.is_some_and(|c| joined(c) || c == '.') && !next.is_some_and(joined) && !goes_on
        })
        .map(|m| m.as_str())
        .filter(|c| c.bytes().any(|b| b.is_ascii_digit()))
        // Letters and digits both, or digits alone: never a word in capitals. A year is not a code.
        .filter(|c| !(c.len() == 4 && (c.starts_with("19") || c.starts_with("20"))))
        .map(|c| if c.bytes().all(|b| b.is_ascii_digit() || b == b' ' || b == b'-') { c.replace([' ', '-'], "") } else { c.to_owned() })
        .collect()
}

/// The sign-in code a message holds, or `None`. A line has to speak of a code: the code is in it, or stands alone within
/// the next few lines.
#[must_use]
pub fn code_in(subject: &str, text: &str) -> Option<String> {
    let mut since = usize::MAX;
    for line in std::iter::once(subject).chain(text.lines()).map(str::trim).filter(|l| !l.is_empty()).take(200) {
        let speaks = speaks_of_a_code(line);
        let here = codes(line);
        if let Some(code) = here.first() {
            let alone = here.len() == 1 && line.chars().filter(|c| c.is_alphanumeric()).count() == code.chars().filter(|c| c.is_alphanumeric()).count();
            if speaks || (alone && since < 4) {
                return Some(code.clone());
            }
        }
        since = if speaks { 0 } else { since.saturating_add(1) };
    }
    None
}

/// Whether mail from `sender` (an address) comes from the site at `page_host`: the same registered name (`github.com`
/// for `noreply@mail.github.com`). Names under a shared or public suffix (`ann.github.io`, `a.co.uk`) are each their own.
#[must_use]
pub fn sent_by_site(page_host: &str, sender: &str) -> bool {
    let Some((_, from)) = sender.rsplit_once('@') else { return false };
    let from = from.trim().trim_end_matches('.').to_ascii_lowercase();
    if from.is_empty() || page_host.is_empty() {
        return false;
    }
    if from == page_host {
        return true;
    }
    let address = |h: &str| h.parse::<std::net::IpAddr>().is_ok();
    !address(&from) && !address(page_host) && matches!((psl::domain_str(&from), psl::domain_str(page_host)), (Some(a), Some(b)) if a == b)
}

const FIND: &str = r#"
  const usable = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && !el.disabled && !el.readOnly;
  };
  const fields = [...document.querySelectorAll('input')].filter((el) => ['text', 'tel', 'number', 'password', ''].includes(el.type) && usable(el));
  const told = (el) => (el.autocomplete || '').split(/\s+/).includes('one-time-code');
  const words = (el) => [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), ...[...(el.labels ?? [])].map((l) => l.textContent)].filter(Boolean).map((w) => w.trim().slice(0, 120));
  const other = /zip|postal|post.?code|promo|coupon|discount|voucher|gift|country|area|search|invite|referral/i;
  const says = (el) => { const w = words(el); return !w.some((x) => other.test(x)) && w.some((x) => /\botp\b|^(code|pin|passcode)$|(one.?time|verif\w*|security|auth\w*|2fa|mfa|two.?factor|sign.?in|log.?in|confirm\w*|digit|enter|email).{0,16}(code|passcode|otp)/i.test(x)); };
  // One box for each character, as many sites draw it.
  const single = fields.filter((el) => el.maxLength === 1);
  const boxes = single.length >= 4 && single.length <= 8 ? single : [];
  const one = fields.find((el) => told(el) && el.maxLength !== 1) ?? (boxes.length ? null : fields.find((el) => el.type !== 'password' && says(el))) ?? null;
"#;

/// Whether the page has somewhere to type a code: `true` or `false`.
#[must_use]
pub fn asks_script() -> String {
    format!("(() => {{{FIND}  return !!(one || boxes.length);\n}})()")
}

/// The script that puts the code in; its arguments are JSON-encoded, never joined into the code. The page is checked
/// again where it runs, so one that moved on meanwhile is not filled, and nothing is submitted.
#[must_use]
pub fn fill_script(host: &str, code: &str) -> String {
    format!(
        r#"((host, code) => {{
  if (location.hostname.toLowerCase().replace(/^www\./, '') !== host) return {{ ok: false, what: 'the page is no longer that site' }};
  if (location.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return {{ ok: false, what: 'the page is not secure' }};
{FIND}
  const put = (el, value) => {{
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
    el.dispatchEvent(new InputEvent('input', {{ bubbles: true, data: value, inputType: 'insertText' }}));
    el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  }};
  if (one) {{
    if (one.maxLength > 0 && one.maxLength < code.length) return {{ ok: false, what: 'the code does not fit' }};
    put(one, code);
    return {{ ok: true }};
  }}
  const chars = [...code].filter((c) => c !== '-');
  if (!boxes.length) return {{ ok: false, what: 'the page no longer asks for a code' }};
  if (boxes.length !== chars.length) return {{ ok: false, what: 'the code does not fit' }};
  boxes.forEach((el, i) => put(el, chars[i]));
  return {{ ok: true }};
}})({},{})"#,
        json!(host),
        json!(code)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_found_the_way_sites_write_them() {
        for (subject, text, code) in [
            ("482913 is your GitHub verification code", "", "482913"),
            ("Sign in to Acme", "Your sign-in code is 482 913. It expires in 10 minutes.", "482913"),
            ("Please verify your device", "Verification code: 482913\n\nIf this was not you, call +1 555 010 0199.", "482913"),
            ("Your code", "Hi Ana,\n\nEnter this code to sign in:\n\n7741\n\nThanks, 2026 Acme Inc", "7741"),
            ("Steam", "Here is the security code you need to log in:\nK7F2Q\n", "K7F2Q"),
            ("Slack confirmation code: ABC-1D2", "", "ABC-1D2"),
        ] {
            assert_eq!(code_in(subject, text).as_deref(), Some(code), "{subject} / {text}");
        }
    }

    #[test]
    fn other_numbers_are_not_codes() {
        for (subject, text) in [
            ("Your order 48291377 has shipped", "Tracking number 48291377"),
            ("Lunch", "Meet at 1230 Market Street, zip code 94103"),
            ("20% off", "Use promo code SAVE20 at checkout"),
            ("Receipt", "Total 1482.13 on 12/23/2026"),
            ("New sign-in to your account", "We noticed a sign-in from Chrome on Windows 11 in 2026."),
            ("Your security code changed", "Call +15550100199 if this was not you."),
            ("Hello", "482913"),
        ] {
            assert_eq!(code_in(subject, text), None, "{subject} / {text}");
        }
    }

    #[test]
    fn a_code_is_only_for_the_site_that_sent_it() {
        assert!(sent_by_site("github.com", "noreply@github.com"));
        assert!(sent_by_site("idmsa.apple.com", "no_reply@email.apple.com"));
        assert!(sent_by_site("login.shop.co.uk", "hello@mail.shop.co.uk"));
        assert!(!sent_by_site("github.com.evil.io", "noreply@github.com"));
        assert!(!sent_by_site("github-login.com", "noreply@github.com"));
        assert!(!sent_by_site("evil.co.uk", "codes@bank.co.uk"));
        assert!(!sent_by_site("evil.github.io", "codes@bank.github.io"));
        assert!(!sent_by_site("127.0.0.1", "codes@10.0.0.1"));
        assert!(!sent_by_site("", "x@"));
    }

    #[test]
    fn the_scripts_quote_what_they_are_given_and_never_submit() {
        assert!(fill_script("a.example", "\"); alert(1); (\"").contains(r#"("a.example","\"); alert(1); (\"")"#));
        assert!(!FIND.contains("submit") && !fill_script("a", "1").contains("submit(") && !fill_script("a", "1").contains("fetch("));
    }
}
