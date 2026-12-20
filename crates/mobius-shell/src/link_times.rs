//! How long Mobius's calls into a page take, per DevTools method: the link the agent reads and acts on pages through.
//! Kept as the last few hundred times per method, so a test (or the About page later) can see the middle and the slow
//! end without keeping a log.
#![cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{Value, json};

/// How many times are kept per method.
const KEPT: usize = 256;

#[derive(Default)]
pub struct LinkTimes {
    by_method: Mutex<BTreeMap<String, VecDeque<Duration>>>,
}

impl LinkTimes {
    pub fn record(&self, method: &str, took: Duration) {
        let mut all = self.by_method.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let times = all.entry(method.to_owned()).or_default();
        if times.len() == KEPT {
            times.pop_front();
        }
        times.push_back(took);
    }

    /// How many calls to `method` are kept (all of them, up to the last few hundred).
    #[must_use]
    pub fn count(&self, method: &str) -> usize {
        self.by_method.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(method).map_or(0, VecDeque::len)
    }

    /// Per method: how many calls are kept, and the middle, 95th-percentile and slowest time in milliseconds.
    #[must_use]
    pub fn summary(&self) -> Value {
        let all = self.by_method.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut out = serde_json::Map::new();
        for (method, times) in all.iter() {
            out.insert(method.clone(), summarise(times.iter().copied()));
        }
        Value::Object(out)
    }
}

/// The count, middle, 95th percentile and slowest of `times`, in milliseconds (to a hundredth).
#[must_use]
pub fn summarise(times: impl IntoIterator<Item = Duration>) -> Value {
    let mut ms: Vec<f64> = times.into_iter().map(|d| d.as_secs_f64() * 1000.0).collect();
    if ms.is_empty() {
        return json!({ "count": 0 });
    }
    ms.sort_by(f64::total_cmp);
    let at = |q: f64| {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
        let i = ((ms.len() as f64 - 1.0) * q).round() as usize;
        (ms[i.min(ms.len() - 1)] * 100.0).round() / 100.0
    };
    json!({ "count": ms.len(), "p50": at(0.5), "p95": at(0.95), "max": at(1.0) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_middle_and_slow_end_are_kept_per_method_and_only_the_last_few_hundred() {
        let times = LinkTimes::default();
        for ms in 1..=100 {
            times.record("Runtime.evaluate", Duration::from_millis(ms));
        }
        times.record("Page.captureScreenshot", Duration::from_millis(40));
        let s = times.summary();
        assert_eq!(s["Runtime.evaluate"], json!({ "count": 100, "p50": 51.0, "p95": 95.0, "max": 100.0 }));
        assert_eq!(s["Page.captureScreenshot"]["count"], 1);
        assert_eq!(times.count("Page.captureScreenshot"), 1);
        assert_eq!(times.count("Page.printToPDF"), 0);
        for _ in 0..KEPT {
            times.record("Runtime.evaluate", Duration::from_millis(2));
        }
        assert_eq!(times.summary()["Runtime.evaluate"], json!({ "count": KEPT, "p50": 2.0, "p95": 2.0, "max": 2.0 }));
        assert_eq!(summarise([]), json!({ "count": 0 }));
    }
}
