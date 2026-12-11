//! The job list (docs/design/mobius-job-runner.md): agent jobs for a runner, a Mobius with no window on a machine the
//! person leaves on. It is a sealed JSON document in the person's own vault, beside the list of shared folders, so
//! every one of their computers can add a job and see how it went. Jobs are kept by id, so two computers adding or
//! changing jobs at once merge field by field.

use serde::{Deserialize, Serialize};

/// How many jobs the list keeps: past it, the oldest finished ones go.
pub const MAX_JOBS: usize = 200;
/// The longest ask a job may carry, in characters.
pub const MAX_ASK: usize = 8000;

/// Where a job is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum State {
    /// Waiting for a runner.
    Waiting,
    Running,
    /// Stopped at a step that always asks (sending, paying, deleting for good): the person answers from a computer.
    NeedsYou,
    Done,
    Failed,
    /// The person kept what it changed.
    Kept,
    /// The person threw away what it changed; the runner puts the files back.
    Discarded,
    /// The runner put the files back after a discard.
    Undone,
}

impl State {
    /// Whether the runner has nothing more to do with it.
    pub fn finished(self) -> bool {
        matches!(self, State::Failed | State::Kept | State::Undone)
    }
}

/// A time in ms as the JSON document gives it back: its numbers are floats.
fn ms<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    let n = f64::deserialize(d)?;
    Ok(if n.is_finite() && n > 0.0 { n as u64 } else { 0 })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub ask: String,
    /// The app it is about, when it was sent from one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    /// Where it came from: a computer's name, or "chat".
    #[serde(default)]
    pub from: String,
    /// When it was sent (ms).
    #[serde(deserialize_with = "ms")]
    pub at: u64,
    pub state: State,
    /// The runner that took it (its own random id).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runner: Option<String>,
    /// What the agent said at the end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<String>,
    /// The workspace paths it changed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed: Vec<String>,
    /// The runner's checkpoint from before it started, to put the files back on a discard.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checkpoint: Option<String>,
    /// When it last changed state (ms).
    #[serde(default, deserialize_with = "ms")]
    pub updated: u64,
}

impl Job {
    /// A new job, waiting for a runner.
    pub fn new(ask: &str, app: Option<&str>, from: &str, at: u64) -> crate::Res<Job> {
        let ask = ask.trim();
        if ask.is_empty() {
            return Err("Say what the job is.".into());
        }
        if ask.chars().count() > MAX_ASK {
            return Err(format!("A job's ask can be at most {MAX_ASK} characters."));
        }
        Ok(Job { ask: ask.to_string(), app: app.map(str::to_string), from: from.chars().filter(|c| !c.is_control()).take(80).collect(), at, state: State::Waiting, runner: None, result: None, changed: Vec::new(), checkpoint: None, updated: at })
    }
}

/// The jobs to keep when the list is over [`MAX_JOBS`]: every unfinished one, then the newest finished ones.
pub fn trimmed(jobs: Vec<(String, Job)>) -> Vec<(String, Job)> {
    if jobs.len() <= MAX_JOBS {
        return jobs;
    }
    let (mut kept, mut done): (Vec<_>, Vec<_>) = jobs.into_iter().partition(|(_, j)| !j.state.finished());
    done.sort_by_key(|(_, j)| std::cmp::Reverse(j.updated.max(j.at)));
    done.truncate(MAX_JOBS.saturating_sub(kept.len()));
    kept.extend(done);
    kept
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_job_needs_an_ask_and_the_list_drops_the_oldest_finished_first() {
        assert!(Job::new("  ", None, "PC", 1).is_err());
        assert!(Job::new(&"x".repeat(MAX_ASK + 1), None, "PC", 1).is_err());
        let mut jobs: Vec<(String, Job)> = (0..MAX_JOBS as u64 + 2).map(|i| (format!("j{i}"), Job::new("a", None, "PC", i).unwrap())).collect();
        for (_, j) in &mut jobs {
            j.state = State::Kept;
        }
        jobs[1].1.state = State::Running;
        let kept = trimmed(jobs);
        assert_eq!(kept.len(), MAX_JOBS);
        assert!(kept.iter().any(|(id, _)| id == "j1"), "unfinished stays however old");
        assert!(!kept.iter().any(|(id, _)| id == "j0" || id == "j2"), "the oldest finished go");
    }
}
