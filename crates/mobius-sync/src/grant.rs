//! Sharing a folder with someone in your team (docs/design/mobius-accounts.md, step A3). Each account has an X25519
//! key pair made from the random secret in its key bundle, so every device the person signs in on has the same one;
//! the server keeps only the public half. To share a folder with a person, the owner's device adds a member token to
//! the folder's space and seals the space key, that token and the role to the person's public key: a **grant**. The
//! server holds the grant for the person; their devices pick it up at their next round. No link to send.
//!
//! Sealing is an ephemeral X25519 exchange, HKDF-SHA256 over the shared secret (salted with both public keys), then
//! XChaCha20-Poly1305 with the team and the person bound in, so a grant opens only for the person it was made for.

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use x25519_dalek::{PublicKey, StaticSecret};

use crate::Res;
use crate::account::{Bundle, Person};
use crate::key::{hex, new_token, token_hash};
use crate::share::{Role, Space};

/// Puts this device's account's public key on the server (`PUT /v1/teams/{team}/key`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyBody {
    /// X25519 public key, hex.
    pub public: String,
}

/// A grant for one person (`POST /v1/teams/{team}/grants`). `member` is the id the space knows their token by, so
/// removing them from the folder takes the grant away too.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrantBody {
    pub to: String,
    pub space: String,
    pub member: String,
    /// The sealed `Offer`, base64.
    pub sealed: String,
}

/// A grant waiting for this person (`GET /v1/teams/{team}/grants`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Grant {
    pub id: String,
    pub space: String,
    /// The account that shared it.
    pub by: String,
    pub sealed: String,
    /// When (seconds).
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrantsAnswer {
    pub grants: Vec<Grant>,
}

/// What a grant carries, sealed: as a share link's invitation, and which app's folder the owner keeps it in, so it
/// lands in the same app here.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub server: String,
    pub key: String,
    pub token: String,
    pub role: Role,
    pub name: String,
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub app: String,
}

impl std::fmt::Debug for Offer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Offer({}, {:?})", self.name, self.role)
    }
}

impl Offer {
    /// The space it opens, with no folder chosen yet.
    pub fn space(self) -> Space {
        Space { server: self.server, key: self.key, token: self.token, role: self.role, folder: String::new(), name: self.name, from: self.from, names: Default::default(), groups: Default::default(), people: Default::default() }
    }
}

/// An account's key pair for grants.
pub struct BoxKey(StaticSecret);

impl std::fmt::Debug for BoxKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "BoxKey({})", self.public())
    }
}

pub(crate) fn derive(ikm: &[u8], salt: &[u8], info: &[u8]) -> Res<[u8; 32]> {
    let mut out = [0u8; 32];
    Hkdf::<Sha256>::new(Some(salt), ikm).expand(info, &mut out).map_err(|_| "could not make a key")?;
    Ok(out)
}

fn unhex32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 {
        return None;
    }
    let v: Option<Vec<u8>> = (0..64).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect();
    v?.try_into().ok()
}

fn aad(team: &str, to: &str) -> (String, String) {
    (team.to_string(), format!("grant {to}"))
}

impl BoxKey {
    /// The account's key pair, the same on every device: made from the bundle's secret.
    pub fn from_bundle(b: &Bundle) -> Res<BoxKey> {
        Ok(BoxKey(StaticSecret::from(derive(b.secret.as_bytes(), b"mobius account", b"mobius box key")?)))
    }

    /// As kept in the system's secret store, and back.
    pub fn to_hex(&self) -> String {
        hex(self.0.as_bytes())
    }

    pub fn from_hex(s: &str) -> Res<BoxKey> {
        Ok(BoxKey(StaticSecret::from(unhex32(s).ok_or("The team key kept on this computer is damaged.")?)))
    }

    /// The public half, hex: what the server keeps and others seal to.
    pub fn public(&self) -> String {
        hex(PublicKey::from(&self.0).as_bytes())
    }

    /// Opens a grant sealed to this account in `team`, for account `me`.
    pub fn open(&self, team: &str, me: &str, sealed: &str) -> Res<Offer> {
        let blob = B64.decode(sealed).map_err(|_| "A shared folder's grant is damaged.")?;
        if blob.len() < 32 {
            return Err("A shared folder's grant is damaged.".into());
        }
        let (eph, rest) = blob.split_at(32);
        let eph: [u8; 32] = eph.try_into().map_err(|_| "A shared folder's grant is damaged.")?;
        let shared = self.0.diffie_hellman(&PublicKey::from(eph));
        let mine = PublicKey::from(&self.0);
        let key = derive(shared.as_bytes(), &[eph.as_slice(), mine.as_bytes()].concat(), b"mobius box")?;
        let (vault, doc) = aad(team, me);
        let plain = crate::seal::open(&key, &vault, &doc, rest).map_err(|_| "A folder shared with you couldn't be opened with your key.".to_string())?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }
}

/// Seals an offer to one person's public key (hex), for account `to` in `team`.
pub fn seal_to(public: &str, team: &str, to: &str, offer: &Offer) -> Res<String> {
    let theirs = PublicKey::from(unhex32(public).ok_or("That person's key is damaged.")?);
    let mut seed = [0u8; 32];
    getrandom::fill(&mut seed).map_err(|e| format!("no random numbers: {e}"))?;
    let eph = StaticSecret::from(seed);
    let eph_public = PublicKey::from(&eph);
    let shared = eph.diffie_hellman(&theirs);
    if !shared.was_contributory() {
        return Err("That person's key isn't one Mobius can seal to.".into());
    }
    let key = derive(shared.as_bytes(), &[eph_public.as_bytes().as_slice(), theirs.as_bytes()].concat(), b"mobius box")?;
    let (vault, doc) = aad(team, to);
    let plain = serde_json::to_vec(offer).map_err(|e| e.to_string())?;
    let mut out = eph_public.as_bytes().to_vec();
    out.extend_from_slice(&crate::seal::seal(&key, &vault, &doc, &plain)?);
    Ok(B64.encode(out))
}

/// Shares a space the person owns with someone in their team: a new member token on the space, and the grant sealed
/// to them. `from` is how they'll see the sharer. Answers the member id the space knows them by.
pub fn share_with(space: &Space, team: &crate::account::TeamRemote, team_id: &str, person: &Person, role: Role, from: &str) -> Res<String> {
    if space.role != Role::Owner {
        return Err("Only the person who shared this folder can add people.".into());
    }
    if role == Role::Owner {
        return Err("A shared folder has one owner.".into());
    }
    let public = person.public.as_deref().filter(|p| !p.is_empty()).ok_or_else(|| format!("{} hasn't signed in to Mobius since the team began sharing folders. Ask them to open Mobius, then try again.", if person.name.trim().is_empty() { &person.email } else { &person.name }))?;
    let token = new_token()?;
    let app = space.folder.split('/').next().unwrap_or("").to_string();
    let offer = Offer { server: space.server.clone(), key: space.key.clone(), token: token.clone(), role, name: space.name.clone(), from: from.to_string(), app };
    let sealed = seal_to(public, team_id, &person.id, &offer)?;
    let remote = space.remote()?;
    let member = remote.add_member(&token_hash(&token), role)?;
    if let Err(e) = team.grant(&GrantBody { to: person.id.clone(), space: space.id()?, member: member.clone(), sealed }) {
        let _ = remote.remove_member(&member);
        return Err(e);
    }
    Ok(member)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer() -> Offer {
        Offer { server: "https://s".into(), key: "ab".repeat(32), token: "cd".repeat(32), role: Role::Edit, name: "Trip".into(), from: "Ann".into(), app: "docs".into() }
    }

    #[test]
    fn a_grant_opens_only_for_its_person_with_their_key_on_any_of_their_devices() {
        let vault = crate::key::VaultKey::from_bytes([4; 32]);
        let ben = Bundle::new(&vault).unwrap();
        let laptop = BoxKey::from_bundle(&ben).unwrap();
        let desktop = BoxKey::from_hex(&BoxKey::from_bundle(&ben).unwrap().to_hex()).unwrap();
        assert_eq!(laptop.public(), desktop.public());
        let sealed = seal_to(&laptop.public(), "team1", "ben", &offer()).unwrap();
        assert_eq!(desktop.open("team1", "ben", &sealed).unwrap(), offer());
        assert!(laptop.open("team1", "cat", &sealed).is_err(), "bound to its person");
        assert!(laptop.open("team2", "ben", &sealed).is_err(), "bound to its team");
        let cat = BoxKey::from_bundle(&Bundle::new(&vault).unwrap()).unwrap();
        assert_ne!(cat.public(), laptop.public());
        assert!(cat.open("team1", "ben", &sealed).is_err());
        assert!(!sealed.contains(&"cd".repeat(32)));
        assert!(seal_to(&"00".repeat(32), "team1", "ben", &offer()).is_err(), "a low-order key is refused");
        assert!(BoxKey::from_hex("zz").is_err());
    }
}
