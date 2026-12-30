//! What Mobius is in the middle of in the workspace, on disk before it begins: when a power cut or a crash ends Mobius
//! half way, the next start finds it here. A step of a turn: what it wrote is on no list yet. Putting changes back (Undo,
//! Discard, Rewind): some files are back and some are not.
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use mobius_workspace::files::Workspace;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::hands::{self, Wrote};
use super::turn_history::TurnHistory;

/// A step that began.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Step {
    pub conversation: String,
    /// The checkpoint before the turn, and the one before the step.
    pub turn: String,
    pub before: String,
    pub began: SystemTime,
}

/// Changes being put back: the window's call, and what it needs besides.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Back {
    pub method: String,
    pub args: Vec<Value>,
    /// The conversation's last turn then, by the checkpoint before it.
    pub turn: Option<String>,
    /// The rewind being undone.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rewound: Option<Value>,
    /// How many starts have tried to finish it.
    #[serde(default)]
    pub tries: u32,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Now {
    #[serde(default)]
    steps: HashMap<u64, Step>,
    #[serde(default)]
    back: Option<Back>,
}

pub struct UnderWay {
    file: PathBuf,
    now: Mutex<Now>,
    left: Mutex<Now>,
}

/// A step is noted for as long as this is held.
pub struct Noted(Arc<UnderWay>, u64);
impl Drop for Noted {
    fn drop(&mut self) {
        self.0.change(|now| now.steps.remove(&self.1));
    }
}

/// A step writes within so long of its beginning. A file written later may be someone else's, from before Mobius was
/// started again: listed, and not put back unasked.
const A_STEP: Duration = Duration::from_secs(300);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl UnderWay {
    /// What the last run left in the middle is kept apart until it is seen to.
    pub fn open(file: impl Into<PathBuf>) -> Arc<UnderWay> {
        let file = file.into();
        let left = mobius_save::read_json(&file).unwrap_or_default();
        Arc::new(UnderWay { file, now: Mutex::default(), left: Mutex::new(left) })
    }

    fn change<T>(&self, change: impl FnOnce(&mut Now) -> T) -> T {
        let mut now = lock(&self.now);
        let out = change(&mut now);
        mobius_save::keep(&self.file, &*now);
        out
    }

    pub fn step(self: &Arc<Self>, id: u64, step: Step) -> Noted {
        self.change(|now| now.steps.insert(id, step));
        Noted(Arc::clone(self), id)
    }

    pub fn back(&self, back: Option<Back>) {
        self.change(|now| now.back = back);
    }

    /// What was being put back when Mobius ended, once. Tried at two starts and no more: one that ends Mobius each time
    /// must not keep it from starting.
    pub fn left_back(&self) -> Option<Back> {
        let mut back = lock(&self.left).back.take()?;
        back.tries += 1;
        (back.tries <= 2).then_some(back)
    }

    /// The turns that never ended, as Mobius did first: what their last steps wrote goes on their lists, and they end
    /// here, so what they changed is offered to keep or discard like any other turn's.
    ///
    /// # Errors
    /// When the workspace can't be looked at.
    pub fn end_turns(&self, history: &TurnHistory, workspace: &Workspace) -> hands::Res<()> {
        let steps: Vec<Step> = std::mem::take(&mut lock(&self.left).steps).into_values().collect();
        let turns = history.unfinished();
        if turns.is_empty() {
            return Ok(());
        }
        let Some(now) = workspace.mark("after a turn that was cut off")? else { return Ok(()) };
        for (conversation, turn) in turns {
            for step in steps.iter().filter(|s| s.conversation == conversation && s.turn == turn) {
                // Another chat was at work too: whose a file is, is not known.
                let beside = steps.iter().any(|s| s.conversation != conversation);
                let wrote: Vec<Wrote> = workspace
                    .versions_between(&step.before, &now)?
                    .into_iter()
                    .map(|(path, was, left)| Wrote { shared: beside || workspace.written_after(&path, step.began + A_STEP), path, was, left, back: false })
                    .collect();
                let files: Vec<String> = wrote.iter().map(|w| w.path.clone()).collect();
                let moved = workspace.left_out_moves(&step.before, Some(&now), &files).unwrap_or_default();
                history.wrote(&conversation, &turn, &wrote, moved, false);
            }
            history.ended_turn(&conversation, &turn, &now);
        }
        Ok(())
    }
}
