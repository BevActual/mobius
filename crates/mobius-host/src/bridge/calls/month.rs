//! The limit for the month (Settings, Models, Usage): once what online models were asked comes to it, nothing that is paid
//! for is asked until the next month begins or the person raises it. Plans and models on this computer go on.
use super::super::*;
use std::sync::atomic::Ordering;

/// Whether the limit is reached. None (0) never is.
fn reached(usd: f64, limit: f64) -> bool {
    limit > 0.0 && usd >= limit
}

/// Whether it is time to say how far it has come: at `tell` percent, and not when that is turned off.
fn near(usd: f64, limit: f64, tell: f64) -> bool {
    limit > 0.0 && tell > 0.0 && usd >= limit * tell / 100.0
}

impl Bridge {
    /// How far the month has come. `near` and `used` are what the window says something about.
    pub(in super::super) fn month(&self) -> Value {
        let now = chrono::Local::now();
        let spent = self.usage.spent_in_all(&now.format("%Y-%m-01").to_string(), &now.format("%Y-%m-%d").to_string(), &self.prices.prices());
        let (limit, tell) = (self.preference("monthLimit").as_f64().unwrap_or(0.0), self.preference("monthTellAt").as_f64().unwrap_or(80.0));
        json!({ "month": now.format("%Y-%m").to_string(), "usd": spent.usd, "guessed": spent.guessed, "limit": limit, "near": near(spent.usd, limit, tell), "used": reached(spent.usd, limit) })
    }

    /// Counts again and holds to it. Called after every call, when the limit changes, and every few minutes, so that a new
    /// month is noticed. Nothing waits for it: the core is told on a thread of its own, as this may be the one that
    /// carries its messages.
    pub(in super::super) fn look_at_month(&self) {
        let limit = self.preference("monthLimit").as_f64().unwrap_or(0.0);
        // A price that is not known counts as a dear one, so the list is had before anything is held back for it.
        if limit > 0.0 && self.fetch_prices && self.prices.stale() {
            let (prices, emit) = (Arc::clone(&self.prices), self.emit.clone());
            std::thread::spawn(move || {
                if prices.refresh() {
                    emit("mobius:usage-changed", json!({}));
                }
            });
        }
        let used = self.month()["used"] == true;
        if self.only_here.month().swap(used, Ordering::SeqCst) == used {
            return;
        }
        let core = Arc::clone(&self.core);
        std::thread::spawn(move || {
            // Not running: it is told when it starts.
            let _ = core.call("agent.month_used", json!({ "on": used }), Duration::from_secs(10));
        });
        (self.emit)("mobius:agent-settings", self.agent.settings());
        (self.emit)("mobius:providers-changed", Value::Null);
        if used {
            self.start_model_for_here();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_limit_stops_at_its_dollars_and_none_never_does() {
        assert!(!reached(1_000.0, 0.0) && !near(1_000.0, 0.0, 80.0));
        assert!(!reached(19.99, 20.0) && reached(20.0, 20.0));
        assert!(!near(15.9, 20.0, 80.0) && near(16.0, 20.0, 80.0) && !near(19.0, 20.0, 0.0));
    }
}
