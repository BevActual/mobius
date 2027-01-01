//! Calls from the window about Play, answered in its own part (crate::apps::play).
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn play_calls(&self, method: &str, args: &[Value]) -> Out {
        Ok(self.play_app().call(method, args).unwrap_or_else(|| self.notes_call(&self.play, "mobius:play-changed", method, args)))
    }
}
