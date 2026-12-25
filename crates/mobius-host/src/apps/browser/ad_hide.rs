//! Closes the empty boxes that blocked adverts leave in a page. The lists that say what to block (ad_block.rs) also name
//! the elements that only hold adverts, and those are hidden with a style sheet of Mobius's own.
//!
//! Most of the lists' names are for any site, thousands of them, so the page is asked which classes and ids it uses and
//! is given only the ones that match. It is asked as it starts, when it has loaded, and once more a moment later, for
//! what its scripts put in last.
use std::time::Duration;

use mobius_browser::tabs::Browser;
use serde_json::{Value, json};

use crate::apps::browser::ad_block::AdBlock;

const SCRIPT: &str = include_str!("ad_hide.js");
/// How long after a page has loaded it is looked at for the last time.
const LATER: Duration = Duration::from_secs(2);

fn call(host: &str, selectors: &[String], wait: bool) -> String {
    format!("{}({}, {}, {wait})", SCRIPT.trim_end(), json!(host), json!(selectors))
}

/// Looks at the page `page` in `tab` once, and hides what the lists name in it. False when there is nothing to do there:
/// nothing is blocked on it, or the tab has moved on.
fn look(block: &AdBlock, tab: &str, private: bool, page: &str, wait: bool, run: &dyn Fn(&str, &str) -> Result<Value, String>) -> bool {
    let Some(hides) = block.hides(private, page) else { return false };
    let Some(host) = url::Url::parse(page).ok().and_then(|u| u.host_str().map(str::to_owned)) else { return false };
    let Ok(Value::Array(names)) = run(tab, &call(&host, &hides.selectors, wait)) else { return false };
    let names: Vec<String> = names.into_iter().filter_map(|n| if let Value::String(n) = n { Some(n) } else { None }).collect();
    let more = hides.among(&names);
    more.is_empty() || run(tab, &call(&host, &more, false)).is_ok()
}

/// Hides what is only there for adverts in the page a tab is opening, or has `loaded`. Waits for the page, so it is
/// called on a thread of its own.
pub fn hide(block: &AdBlock, browser: &Browser, tab: &str, page: &str, loaded: bool) {
    let private = browser.is_private(tab);
    let run = |tab: &str, script: &str| browser.look_in(tab, script);
    if look(block, tab, private, page, !loaded, &run) && loaded {
        std::thread::sleep(LATER);
        look(block, tab, private, page, false, &run);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn a_page_is_given_the_rules_for_it_and_then_those_for_the_names_it_uses() {
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(|_| Ok("[Adblock Plus 2.0]\n! Title: Test\n##.ad-box\n##.never-used\nnews.example##.sponsor\n".into()))));
        let asked = Mutex::new(Vec::<String>::new());
        let run = |_: &str, script: &str| {
            asked.lock().unwrap().push(script[SCRIPT.trim_end().len()..].to_owned());
            Ok(json!([".ad-box", "#story"]))
        };
        let page = "https://www.news.example/story";
        assert!(!look(&block, "t1", false, page, true, &run));
        assert!(asked.lock().unwrap().is_empty(), "off, the page is not asked anything");
        block.set(true, &[]);
        block.blocks("t1", false, page, page, crate::apps::browser::ad_block::Kind::Page);
        for _ in 0..400 {
            if block.hides(false, page).is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        assert!(look(&block, "t1", false, page, true, &run));
        assert_eq!(*asked.lock().unwrap(), [r#"("www.news.example", [".sponsor"], true)"#, r#"("www.news.example", [".ad-box"], false)"#]);
        // The tab went on to another page: nothing more is sent.
        assert!(!look(&block, "t1", false, page, false, &|_, _| Ok(Value::Null)));
    }
}
