//! What a turn may do on websites: one yes covers a site for the job, with the files it named (docs/design/websites.md).
use serde_json::Value;

use crate::message::ToolCall;

/// A site, and the files it may be given.
pub type Job = (String, Vec<String>);

/// The site a call would use, and the files it would give it, when the call is browser.act.
#[must_use]
pub fn job_of(call: &ToolCall) -> Option<Job> {
    if call.name != "browser.act" {
        return None;
    }
    let site = mobius_core::model::origin_of(call.arguments.get("site")?.as_str()?).ok()?;
    let files = call.arguments.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f.as_str().map(str::to_owned)).collect();
    Some((site, files))
}

/// Whether what was allowed this turn covers the call: that site, and no file that was not named for it.
#[must_use]
pub fn covered(call: &ToolCall, allowed: &[Job]) -> bool {
    job_of(call).is_some_and(|(site, files)| {
        let mut here = allowed.iter().filter(|(s, _)| *s == site).peekable();
        here.peek().is_some() && files.iter().all(|f| here.clone().any(|(_, given)| given.contains(f)))
    })
}

/// What the model is told when a rule refuses a call, so that it tells the person and looks for no way round it.
#[must_use]
pub fn refused(tool: &str, reason: &str) -> String {
    if matches!(tool, "browser.act" | "browser.commit") && reason != mobius_core::core::NOT_NEAR {
        return "denied: the person set that you may only look on this website, or not use the Browser. Don't try another way: tell them what is left for them to do there, and that the rule is in Settings, What Mobius can do".to_owned();
    }
    format!("denied: {reason}")
}

#[cfg(test)]
mod tests {
    use super::refused;

    #[test]
    fn a_refusal_says_which_setting_it_is() {
        assert!(refused("browser.act", "denied by a rule").contains("only look on this website"));
        assert!(refused("browser.act", mobius_core::core::NOT_NEAR).contains("Browser and Network"));
    }
}
