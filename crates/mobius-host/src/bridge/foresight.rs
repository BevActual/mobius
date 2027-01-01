//! Mobius Foresight's questions to a model (docs/design/foresight.md). The window finds what may be worth doing and shows
//! what is ready; this is the only way it reaches a model, and what holds the limits: nothing is asked while Foresight is
//! off, past the month's dollars or past the day's number of calls, and only the model the person chose is asked. The
//! calls offer no tools, so whatever an email says, an answer is only text for the window to check and show.
use super::*;

/// What its calls are counted under in Settings, Usage.
const APP: &str = "foresight";
/// The most calls in a day, whatever they cost: a plan or a model on this computer has no dollars to stop at.
const MOST_CALLS_A_DAY: u64 = 200;
const MOST_AT_ONCE: usize = 4;

/// What a step of the work asks for.
struct Step {
    /// The preference naming its model; the looking model answers when it is empty.
    model: &'static str,
    /// Room for an answer, and for a model that thinks first.
    max_tokens: u32,
    quick: bool,
}

fn step(name: &str) -> Option<Step> {
    match name {
        "look" => Some(Step { model: "foresightModel", max_tokens: 1200, quick: true }),
        "write" => Some(Step { model: "foresightWriter", max_tokens: 3000, quick: false }),
        _ => None,
    }
}

fn stopped(why: &str, message: &str) -> Value {
    json!({ "ok": false, "why": why, "error": message })
}

/// Whether another `calls` may be made, or what to say when they may not.
fn within(month: &crate::model::usage::Spent, today: &crate::model::usage::Spent, calls: usize, stop: f64) -> Result<(), Value> {
    if month.usd >= stop {
        return Err(stopped("month", &format!("It has reached the ${stop} it stops at this month.")));
    }
    if today.requests + calls as u64 > MOST_CALLS_A_DAY {
        return Err(stopped("day", "It has looked at enough for today."));
    }
    Ok(())
}

impl Bridge {
    /// This month's calls, and today's.
    fn foresight_spent(&self) -> (crate::model::usage::Spent, crate::model::usage::Spent) {
        let now = chrono::Local::now();
        let (day, first) = (now.format("%Y-%m-%d").to_string(), now.format("%Y-%m-01").to_string());
        let prices = self.prices.prices();
        (self.usage.spent(APP, &first, &day, &prices), self.usage.spent(APP, &day, &day, &prices))
    }

    pub(super) fn foresight_call(&self, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        Ok(match method {
            "spent" => {
                let (month, today) = self.foresight_spent();
                json!({ "usd": month.usd, "todayUsd": today.usd, "guessed": month.guessed })
            }
            // What the models being looked at cost, for the month's estimate in Settings and on Home.
            "prices" => {
                // The person's own server is priced by where it is: nothing on this computer.
                let own = crate::model::usage::gateway_of(&self.agent.base_url(), &self.providers);
                let asked: Vec<(&str, &str, &str)> = arg(0).as_array().into_iter().flatten().filter_map(Value::as_str).take(20)
                    .map(|m| {
                        let (gateway, model) = m.split_once('|').unwrap_or((m, ""));
                        (m, if gateway == "server" { own.as_str() } else { gateway }, model)
                    })
                    .collect();
                if self.fetch_prices && self.prices.stale() && asked.iter().any(|(_, gateway, _)| crate::model::usage::is_priced(gateway)) {
                    self.prices.refresh();
                }
                let prices = self.prices.prices();
                Value::Object(asked.into_iter().map(|(m, gateway, model)| {
                    (m.to_owned(), prices.per_million(gateway, model).map_or(Value::Null, |(input, output)| json!({ "input": input, "output": output })))
                }).collect())
            }
            // An email as it is, without marking it read: the person has not seen it.
            "mail" => match arg(0).as_str().map(|id| self.mail.read(id, false)) {
                Some(Ok(content)) => content,
                Some(Err(message)) => json!({ "ok": false, "message": message }),
                None => json!({ "ok": false, "message": "a message is needed" }),
            },
            "ask" => self.foresight_ask(arg(0)),
            _ => return Err(BridgeError::NotAvailable(format!("foresight.{method} is not available in this build yet."))),
        })
    }

    /// `{ step, system, items: [{ id, prompt }], schema }`: every item asked on its own, each answer JSON that follows
    /// the schema.
    fn foresight_ask(&self, request: &Value) -> Value {
        let Some(step) = request["step"].as_str().and_then(step) else { return failed("That step is not known.") };
        let asks: Vec<crate::assistant::ask_each::Ask> = request["items"].as_array().into_iter().flatten()
            .filter_map(|i| Some(crate::assistant::ask_each::Ask { id: i["id"].as_str()?.to_owned(), prompt: i["prompt"].as_str()?.to_owned() }))
            .collect();
        if asks.is_empty() {
            return json!({ "ok": true, "answers": [] });
        }
        if self.preference("foresight") != "on" {
            return stopped("off", "Foresight is off.");
        }
        let chosen = |name: &str| self.preference(name).as_str().unwrap_or("").to_owned();
        let choice = Some(chosen(step.model)).filter(|c| !c.is_empty()).unwrap_or_else(|| chosen("foresightModel"));
        let Some(model) = self.model_chosen(&choice) else {
            return stopped("model", if choice.starts_with("local|") { "Its model on this computer isn't running." } else { "Its model can't be reached. Choose one in Settings." });
        };
        if self.only_here.may_reach(&model.base_url, "its model").is_err() {
            return stopped("model", "Only this computer is on, so its model is not asked. Choose one on this computer in Settings.");
        }
        if let Err(used) = self.only_here.may_ask(&model.base_url, "its model") {
            return stopped("month", &used);
        }
        // The limit is in dollars, so the prices are had before anything is spent.
        if self.fetch_prices && self.prices.stale() {
            self.prices.refresh();
        }
        let (month, today) = self.foresight_spent();
        if let Err(refused) = within(&month, &today, asks.len(), self.preference("foresightStop").as_f64().unwrap_or(5.0)) {
            return refused;
        }
        lock(&self.sent_from).insert(APP.to_owned(), APP.to_owned());
        let job = crate::assistant::ask_each::Job {
            conversation: APP.to_owned(),
            system: request["system"].as_str().unwrap_or("").to_owned(),
            asks,
            max_tokens: Some(step.max_tokens),
            // One at a time on this computer: it is the person's own graphics card.
            at_once: Some(if model.here { 1 } else { MOST_AT_ONCE }),
            chat: !step.quick,
            format: request.get("schema").filter(|s| s.is_object()).map(|s| (APP.to_owned(), s.clone())),
            only: Some(self.agent.model_params(model)),
        };
        match self.ask_each(&job, &mut |_, _| {}) {
            Ok(answers) => json!({ "ok": true, "answers": answers.into_iter().map(|(id, answer)| match answer {
                Ok(text) => json!({ "id": id, "text": text }),
                Err(error) => json!({ "id": id, "error": error }),
            }).collect::<Vec<_>>() }),
            Err(error) => stopped("model", &error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::usage::Spent;

    #[test]
    fn it_stops_at_the_months_dollars_and_the_days_calls() {
        let spent = |usd: f64, requests: u64| Spent { usd, requests, guessed: false };
        assert!(within(&spent(4.99, 900), &spent(0.0, 10), 5, 5.0).is_ok());
        assert_eq!(within(&spent(5.0, 1), &spent(0.0, 0), 1, 5.0).unwrap_err()["why"], "month");
        assert_eq!(within(&spent(0.0, 0), &spent(0.0, MOST_CALLS_A_DAY), 1, 5.0).unwrap_err()["why"], "day");
    }
}
