//! Calls from the window about CAD.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn cad_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            ("cad", _) => Ok(self.cad_app(|cad| cad.call(method, args)).unwrap_or_else(|| self.notes_call(&self.cad, "mobius:cad-changed", method, args))),
            _ => not_listed(namespace, method),
        }
    }
}
