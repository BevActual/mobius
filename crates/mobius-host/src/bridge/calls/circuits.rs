//! Calls from the window about Circuits, answered in its own part (crate::apps::circuits).
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn circuits_calls(&self, method: &str, args: &[Value]) -> Out {
        Ok(self.circuits_app().call(method, args).unwrap_or_else(|| self.notes_call(&self.circuits, "mobius:circuits-changed", method, args)))
    }
}
