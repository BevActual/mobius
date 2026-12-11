//! Shared folders (docs/design/mobius-server.md, "Sharing"). A shared folder is a space: a small vault of its own with
//! a random key, kept on the server of the person who shares it. The server knows each member only by the SHA-256 of a
//! random token and a role.
//!
//! Inviting works like pairing: the owner leaves the space key, a new member token, the role and the folder's name
//! sealed in a one-time slot, under a share code of 128 random bits. The link `https://server/join#CODE` carries the
//! code after `#`, which browsers never send.

use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::Res;
use crate::key::{VaultKey, base32, grouped, hex, new_token, token_hash, typed_chars, unbase32};
use crate::remote::{HttpRemote, address_ok, take_invite};
use crate::seal;

/// 128 bits are 26 base32 characters.
pub const CODE_CHARS: usize = 26;
/// How long the server keeps an invitation.
pub const INVITE_DAYS: u64 = 7;

/// What a member may do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Edit,
    Read,
}

impl Role {
    pub fn writes(self) -> bool {
        self != Role::Read
    }

    pub fn name(self) -> &'static str {
        match self {
            Role::Owner => "owner",
            Role::Edit => "edit",
            Role::Read => "read",
        }
    }

    pub fn from_name(s: &str) -> Option<Role> {
        match s {
            "owner" => Some(Role::Owner),
            "edit" => Some(Role::Edit),
            "read" => Some(Role::Read),
            _ => None,
        }
    }
}

/// One shared folder as a person's devices keep it (in the spaces document of their own vault).
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    /// The server the space is on.
    pub server: String,
    /// The space key, as 64 hex digits.
    pub key: String,
    /// This person's token for it.
    pub token: String,
    pub role: Role,
    /// Where the folder is in this person's workspace, such as `docs/Trip`.
    pub folder: String,
    /// The folder's name as the owner called it.
    pub name: String,
    /// Who shared it ("" for the owner).
    #[serde(default)]
    pub from: String,
    /// What the owner calls each member, by the id the server knows them by. Kept in the owner's own vault, so the
    /// server never sees a name.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub names: std::collections::BTreeMap<String, String>,
    /// Groups in the owner's team the folder is shared with, and the role each gives. The owner's computer keeps
    /// their people in step at each round (docs/design/mobius-accounts.md, A3b).
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub groups: std::collections::BTreeMap<String, Role>,
    /// The people it came to through a group: account id to the member id the space knows them by, so leaving the
    /// group takes them out.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub people: std::collections::BTreeMap<String, String>,
}

impl std::fmt::Debug for Space {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Space({} at {}, {:?})", self.folder, self.server, self.role)
    }
}

impl Space {
    pub fn space_key(&self) -> Res<VaultKey> {
        let bytes: [u8; 32] = unhex(&self.key).and_then(|b| b.try_into().ok()).ok_or("A shared folder's key is damaged.")?;
        Ok(VaultKey::from_bytes(bytes))
    }

    /// The space's id on its server.
    pub fn id(&self) -> Res<String> {
        Ok(self.space_key()?.vault_id())
    }
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

/// What an invitation carries, sealed under its share code.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    pub key: String,
    pub token: String,
    pub role: Role,
    pub name: String,
    #[serde(default)]
    pub from: String,
}

impl std::fmt::Debug for Invite {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Invite({}, {:?})", self.name, self.role)
    }
}

/// A share code.
#[derive(Clone, PartialEq, Eq)]
pub struct ShareCode([u8; 16]);

impl std::fmt::Debug for ShareCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ShareCode(…)")
    }
}

impl ShareCode {
    pub fn generate() -> Res<ShareCode> {
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
        Ok(ShareCode(b))
    }

    pub fn shown(&self) -> String {
        grouped(&base32(&self.0))
    }

    pub fn read(typed: &str) -> Res<ShareCode> {
        let chars = typed_chars(typed);
        if chars.len() != CODE_CHARS {
            return Err("That isn't a whole share link: ask for it again.".into());
        }
        let bytes = unbase32(&chars).ok_or("That isn't a share link: it has a letter or digit a code never has.")?;
        bytes.get(..16).and_then(|b| b.try_into().ok()).map(ShareCode).ok_or_else(|| "That isn't a share link.".into())
    }

    fn derive(&self, what: &str, out: &mut [u8]) {
        let _ = Hkdf::<Sha256>::new(None, &self.0).expand(what.as_bytes(), out);
    }

    /// Where the server keeps this invitation (32 hex digits).
    pub fn slot(&self) -> String {
        let mut b = [0u8; 16];
        self.derive("mobius share slot v1", &mut b);
        hex(&b)
    }

    fn key(&self) -> [u8; 32] {
        let mut b = [0u8; 32];
        self.derive("mobius share key v1", &mut b);
        b
    }

    pub fn seal(&self, invite: &Invite) -> Res<Vec<u8>> {
        let plain = serde_json::to_vec(invite).map_err(|e| e.to_string())?;
        seal::seal(&self.key(), "share", &self.slot(), &plain)
    }

    pub fn open(&self, blob: &[u8]) -> Res<Invite> {
        let plain = seal::open(&self.key(), "share", &self.slot(), blob).map_err(|_| "That share link didn't open the invitation: ask for the link again.".to_string())?;
        serde_json::from_slice(&plain).map_err(|_| "That invitation is damaged: ask for the link again.".into())
    }

    /// The link to send: `https://server/join#CODE`.
    pub fn link(&self, server: &str) -> String {
        format!("{}/join#{}", server.trim_end_matches('/'), self.shown())
    }

    /// Reads a link back into its server and code.
    pub fn read_link(link: &str) -> Res<(String, ShareCode)> {
        let link = link.trim();
        let (url, code) = link.split_once('#').ok_or("That isn't a share link: it should end with # and a code.")?;
        let server = url.trim_end_matches('/').strip_suffix("/join").ok_or("That isn't a share link: it should have /join# in it.")?;
        address_ok(server)?;
        Ok((server.to_string(), ShareCode::read(code)?))
    }
}

impl Space {
    /// The remote a round of this space syncs through.
    pub fn remote(&self) -> Res<HttpRemote> {
        HttpRemote::new(&self.server, &self.id()?, &self.token)
    }
}

/// Shares a folder: makes its space on the server of the person's own vault (`own`), with a new key and owner token.
/// Answers the space's id and what the person's devices keep of it.
pub fn share_folder(own: &HttpRemote, server: &str, folder: &str, name: &str) -> Res<(String, Space)> {
    if !folder_ok(folder) {
        return Err("Share a folder inside an app's folder, such as docs/Trip.".into());
    }
    let key = VaultKey::generate()?;
    let space = Space { server: server.trim_end_matches('/').to_string(), key: hex(key.as_bytes()), token: new_token()?, role: Role::Owner, folder: folder.to_string(), name: name.to_string(), from: String::new(), names: Default::default(), groups: Default::default(), people: Default::default() };
    let id = key.vault_id();
    own.make_space(&id, &space.token)?;
    Ok((id, space))
}

/// Change key, first steps: a new space key for a folder this person owns, its space on the same server under the same
/// owner token, and the members still in the old one carried over with the tokens they have. The person who was
/// removed is no longer among them, so they never learn the new key. Answers the new space's id and what to keep.
/// The caller then sends the folder's files under the new key and, last, [`moved_note`] to the old space.
pub fn new_key(own: &HttpRemote, old: &Space) -> Res<(String, Space)> {
    if old.role != Role::Owner {
        return Err("Only the person who shared this folder can change its key.".into());
    }
    let key = VaultKey::generate()?;
    let space = Space { key: hex(key.as_bytes()), ..old.clone() };
    let id = key.vault_id();
    own.make_space(&id, &space.token)?;
    space.remote()?.carry_members(&old.id()?)?;
    Ok((id, space))
}

/// Where a folder went, sealed with its old key, for the members still in the old space (the server gives it only to
/// them): its new key. Server, token and role stay the same.
pub fn moved_note(old: &Space, new: &Space) -> Res<Vec<u8>> {
    let k = old.space_key()?;
    let plain = serde_json::to_vec(&serde_json::json!({ "key": new.key })).map_err(|e| e.to_string())?;
    crate::seal::seal(&k.seal_key(), &k.vault_id(), MOVED_DOC, &plain)
}

/// A member's device following a folder whose key changed: the same folder under its new key.
pub fn follow(old: &Space) -> Res<(String, Space)> {
    let blob = old.remote()?.moved()?;
    let k = old.space_key()?;
    let plain = crate::seal::open(&k.seal_key(), &k.vault_id(), MOVED_DOC, &blob)?;
    let v: serde_json::Value = serde_json::from_slice(&plain).map_err(|e| e.to_string())?;
    let key = v.get("key").and_then(serde_json::Value::as_str).ok_or("The note of where the folder went is damaged.")?;
    let space = Space { key: key.to_string(), ..old.clone() };
    Ok((space.id()?, space))
}

/// What a moved note is sealed for.
const MOVED_DOC: &str = "moved";

/// Invites someone to a space the person owns: answers the link to send them and their member id.
pub fn invite(space: &Space, role: Role, from: &str) -> Res<(String, String)> {
    if space.role != Role::Owner {
        return Err("Only the person who shared this folder can invite people.".into());
    }
    if role == Role::Owner {
        return Err("A shared folder has one owner.".into());
    }
    let code = ShareCode::generate()?;
    let token = new_token()?;
    let inv = Invite { key: space.key.clone(), token: token.clone(), role, name: space.name.clone(), from: from.to_string() };
    let id = space.remote()?.invite(&code.slot(), &code.seal(&inv)?, &token_hash(&token), role)?;
    Ok((code.link(&space.server), id))
}

/// Takes the invitation a link carries. `folder` is where the shared folder goes in this workspace.
pub fn accept(link: &str, folder: &str) -> Res<(String, Space)> {
    if !folder_ok(folder) {
        return Err("Put a shared folder inside an app's folder, such as docs/Trip.".into());
    }
    let (id, mut space) = take(link)?;
    space.folder = folder.to_string();
    Ok((id, space))
}

/// Takes the invitation a link carries, with no folder chosen yet (`folder` is empty): for choosing it by the
/// shared folder's name.
pub fn take(link: &str) -> Res<(String, Space)> {
    let (server, code) = ShareCode::read_link(link)?;
    let inv = code.open(&take_invite(&server, &code.slot())?)?;
    let space = Space { server, key: inv.key, token: inv.token, role: inv.role, folder: String::new(), name: inv.name, from: inv.from, names: Default::default(), groups: Default::default(), people: Default::default() };
    Ok((space.id()?, space))
}

/// A workspace folder that can be shared: inside an app's synced folder, not the app folder itself.
pub fn folder_ok(folder: &str) -> bool {
    folder.contains('/') && crate::round::path_ok(folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_reads_back_and_its_code_opens_the_invitation() {
        let code = ShareCode::generate().unwrap();
        let link = code.link("https://sync.example.com/");
        assert!(link.starts_with("https://sync.example.com/join#"), "{link}");
        let (server, read) = ShareCode::read_link(&link).unwrap();
        assert_eq!((server.as_str(), &read), ("https://sync.example.com", &code));
        let inv = Invite { key: "ab".repeat(32), token: "cd".repeat(32), role: Role::Edit, name: "Trip".into(), from: "Ann".into() };
        assert_eq!(read.open(&code.seal(&inv).unwrap()).unwrap(), inv);
        let other = ShareCode::generate().unwrap();
        assert!(other.open(&code.seal(&inv).unwrap()).is_err());
        assert_ne!(other.slot(), code.slot());
        assert!(ShareCode::read_link("https://sync.example.com/join").is_err());
        assert!(ShareCode::read_link("http://example.com/join#ABCD").is_err());
    }

    #[test]
    fn a_space_keeps_its_key_and_folders_must_be_inside_an_app_folder() {
        let k = VaultKey::generate().unwrap();
        let s = Space { server: "https://s".into(), key: hex(k.as_bytes()), token: "t".into(), role: Role::Read, folder: "docs/Trip".into(), name: "Trip".into(), from: String::new(), names: Default::default(), groups: Default::default(), people: Default::default() };
        assert_eq!(s.id().unwrap(), k.vault_id());
        assert!(folder_ok("docs/Trip") && folder_ok("photos/2026/Summer"));
        assert!(!folder_ok("docs") && !folder_ok("code/x") && !folder_ok("docs/../x") && !folder_ok("docs/.hidden"));
        assert!(!Role::Read.writes() && Role::Edit.writes());
    }
}
