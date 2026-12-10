//! Presence (docs/design/mobius-server.md, "Sharing", 3c): where each person editing a shared folder is, so the
//! others see their cursor. A presence is sealed with the space's key, sent to its server, passed on to everyone
//! listening, and never kept. It says which file (relative to the shared folder), the selection in the file's text
//! (character offsets, start and end), a name and a colour.

use serde::{Deserialize, Serialize};

use crate::Res;
use crate::key::VaultKey;
use crate::seal;

/// One person's place in a shared folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    /// A random id for this computer's session, so a computer knows its own presence when it comes back.
    pub session: String,
    pub name: String,
    /// A colour, `#rrggbb`.
    pub color: String,
    /// The file, relative to the shared folder; empty when they left it.
    pub path: String,
    /// The selection in the file's text, in characters (`from == to`: a caret).
    pub from: u32,
    pub to: u32,
    /// When (ms since 1970), to drop people who went quiet.
    pub at: u64,
}

/// What the sealed blob is bound to, so it can't pass for a change.
const DOC: &str = "presence";

impl Presence {
    pub fn seal(&self, space: &VaultKey) -> Res<Vec<u8>> {
        let plain = serde_json::to_vec(self).map_err(|e| e.to_string())?;
        seal::seal(&space.seal_key(), &space.vault_id(), DOC, &plain)
    }

    /// Opens a presence heard from the space's server; None if it isn't one (or isn't sealed with this key).
    pub fn open(space: &VaultKey, blob: &[u8]) -> Option<Presence> {
        let plain = seal::open(&space.seal_key(), &space.vault_id(), DOC, blob).ok()?;
        let p: Presence = serde_json::from_slice(&plain).ok()?;
        (p.name.chars().count() <= 80 && p.path.len() < 400 && p.color.len() == 7 && p.color.starts_with('#') && p.from <= p.to).then_some(p)
    }
}

/// A colour for a name, the same on every computer: one of a few that read on light and dark.
pub fn color_for(name: &str) -> &'static str {
    const COLORS: [&str; 8] = ["#e5484d", "#f76b15", "#ffc53d", "#30a46c", "#12a594", "#0090ff", "#6e56cf", "#d6409f"];
    let h = name.bytes().fold(5381u32, |h, b| h.wrapping_mul(33) ^ u32::from(b));
    COLORS[(h % COLORS.len() as u32) as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_presence_opens_only_with_its_space_key() {
        let k = VaultKey::generate().unwrap();
        let p = Presence { session: "s1".into(), name: "Ben".into(), color: color_for("Ben").into(), path: "Plan.md".into(), from: 3, to: 9, at: 1 };
        let blob = p.seal(&k).unwrap();
        assert_eq!(Presence::open(&k, &blob), Some(p.clone()));
        assert_eq!(Presence::open(&VaultKey::generate().unwrap(), &blob), None);
        // Not a change: sealed for another document id, it doesn't open as a presence.
        let change = seal::seal(&k.seal_key(), &k.vault_id(), &k.index_id(), &serde_json::to_vec(&p).unwrap()).unwrap();
        assert_eq!(Presence::open(&k, &change), None);
        assert_eq!(color_for("Ben"), color_for("Ben"));
    }
}
