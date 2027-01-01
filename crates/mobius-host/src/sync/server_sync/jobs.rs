//! Agent jobs for a runner (docs/design/mobius-job-runner.md, R1). Every computer can add a job to the person's job
//! list and keep or discard what it did; a computer that runs jobs (`mobius-runner`) takes waiting ones at its rounds.
//!
//! Two runners never both start one: before starting a waiting job a runner asks the server to claim it, and the server
//! answers the first runner that asked (it sees only the two random ids).

use mobius_sync::job::{Job, State};
use mobius_sync::remote::{HttpRemote, Remote};
use mobius_sync::round::Device;
use serde_json::{Value, json};

use super::{Res, ServerSync, now_ms};

/// How long a job may run before the runner gives up on it (ms): a turn that never ends must not hold the list.
const RUN_LIMIT: u64 = 6 * 3_600_000;

pub(super) fn new_id() -> Res<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

impl ServerSync {
    /// The job list, newest first, for Agents and the Inbox.
    pub fn jobs(&self) -> Res<Value> {
        let mut jobs: Vec<(String, Job)> = self.own(|_, _, d| Ok(d.jobs()))?.into_iter().collect();
        jobs.sort_by_key(|(_, j)| std::cmp::Reverse(j.at));
        let runner = self.lock().runner.clone();
        let list: Vec<Value> = jobs
            .into_iter()
            .map(|(id, j)| {
                let mut v = serde_json::to_value(&j).unwrap_or(Value::Null);
                v["id"] = json!(id);
                v["here"] = json!(runner.is_some() && j.runner == runner);
                v
            })
            .collect();
        Ok(json!({ "jobs": list, "runsHere": runner.is_some() }))
    }

    /// Sends a job to the runner. `from` names this computer.
    pub fn add_job(&self, ask: &str, app: Option<&str>, from: &str) -> Res<Value> {
        let job = Job::new(ask, app.filter(|a| mobius_sync::round::FOLDERS.contains(a)), from, now_ms())?;
        let id = new_id()?;
        self.own(|_, _, d| d.set_job(&id, &job))?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true, "id": id }))
    }

    /// The person keeps what a job changed.
    pub fn keep_job(&self, id: &str) -> Res<Value> {
        self.answer_job(id, State::Kept)
    }

    /// The person throws away what a job changed: the runner puts the files back at its next round.
    pub fn discard_job(&self, id: &str) -> Res<Value> {
        self.answer_job(id, State::Discarded)
    }

    fn answer_job(&self, id: &str, to: State) -> Res<Value> {
        self.own(|_, _, d| {
            let mut job = d.jobs().remove(id).ok_or("That job isn't on the list any more.")?;
            if !matches!(job.state, State::Done | State::NeedsYou) {
                return Err("Only a finished job's changes can be kept or discarded.".into());
            }
            job.state = to;
            job.updated = now_ms();
            d.set_job(id, &job)
        })?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true }))
    }

    /// Makes this computer a runner (`mobius-runner`), named by `runner`, a random id kept with its data.
    pub fn run_jobs_here(&self, runner: &str) {
        self.lock().runner = Some(runner.to_string());
    }

    /// A job's turn ended (the bridge calls this): how (done, failed, or stopped at a step that needs the person), its
    /// last words, and what it changed.
    pub fn finish_job(&self, id: &str, state: State, said: &str, changed: Vec<String>) -> Res<()> {
        self.own(|_, _, d| {
            let Some(mut job) = d.jobs().remove(id) else { return Ok(()) };
            job.state = state;
            job.result = Some(said.chars().take(4000).collect());
            job.changed = changed;
            job.updated = now_ms();
            d.set_job(id, &job)
        })?;
        let _ = self.sync_now();
        Ok(())
    }

    /// At the end of each round of a runner: takes waiting jobs, starts the ones it took last time, puts back the
    /// files of discarded ones, and gives up on jobs that ran too long. Runs inside the round, on its device.
    pub(super) fn run_jobs(&self, device: &mut Device, own: &HttpRemote) {
        let Some(me) = self.lock().runner.clone() else { return };
        let now = now_ms();
        for (id, mut job) in device.jobs() {
            let mine = job.runner.as_deref() == Some(me.as_str());
            let next = match job.state {
                State::Waiting if job.runner.is_none() || mine => {
                    match own.claim(&id, &me) {
                        Ok(by) if by == me => {}
                        // Another runner has it, or the server can't say: left for the next round.
                        _ => continue,
                    }
                    job.runner = Some(me.clone());
                    match self.host.start_job(&id, &job) {
                        Ok(checkpoint) => {
                            job.state = State::Running;
                            job.checkpoint = checkpoint;
                        }
                        Err(e) => {
                            job.state = State::Failed;
                            job.result = Some(e);
                        }
                    }
                    true
                }
                State::Running if mine && now > job.updated + RUN_LIMIT => {
                    job.state = State::Failed;
                    job.result = Some("It ran for more than six hours, so it was stopped.".into());
                    true
                }
                State::Discarded if mine => {
                    job.state = match self.host.undo_job(&job) {
                        Ok(()) => State::Undone,
                        Err(e) => {
                            job.result = Some(format!("Its changes couldn't be put back: {e}"));
                            State::Failed
                        }
                    };
                    true
                }
                _ => false,
            };
            if next {
                job.updated = now;
                let _ = device.set_job(&id, &job);
            }
        }
    }
}
