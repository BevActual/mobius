//! Calls from the window about Lab.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn lab_calls(&self, method: &str, args: &[Value]) -> Out {
        Ok(self.lab.call(method, args).unwrap_or_else(|| self.notes_call(&self.lab_pages, "mobius:lab-changed", method, args)))
    }
}
