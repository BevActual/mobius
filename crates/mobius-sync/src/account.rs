//! Accounts on a team's Mobius server (docs/design/mobius-accounts.md, step A2): a team, its people, and each
//! person's devices. The server never sees a password. A device turns the password into two keys with Argon2id and
//! the account's own salt: one answers the server's sign-in check (the server keeps only its SHA-256), the other opens
//! the account's **key bundle**, which the server keeps sealed. The bundle carries the person's own vault key, so
//! signing in on a new computer brings their files without typing the recovery key.

use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use serde::{Deserialize, Serialize};

use crate::Res;
use crate::key::{hex, new_token, sha256_hex};
use crate::remote::{ErrorAnswer, address_ok};

/// A team's role for one person.
pub const ADMIN: &str = "admin";
pub const MEMBER: &str = "member";

/// The shortest password Mobius takes for an account.
pub const MIN_PASSWORD: usize = 10;

/// A person joining a team: what their device made from their password. Nothing here opens anything without it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct NewAccount {
    pub email: String,
    pub name: String,
    /// The Argon2id salt, hex.
    pub salt: String,
    /// SHA-256 of the sign-in key, hex: what the server checks a sign-in against.
    pub verifier: String,
    /// The sealed key bundle, base64.
    pub bundle: String,
    /// What this device is called in the person's list of devices.
    pub device: String,
}

/// Makes a team (`POST /v1/teams`, with the server's invite code when it has one); its first person is its admin.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamBody {
    pub name: String,
    pub admin: NewAccount,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invite: Option<String>,
}

/// Joins a team with an invitation code an admin made (`POST /v1/teams/{team}/accounts`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JoinBody {
    pub code: String,
    pub account: NewAccount,
}

/// Signs a device in (`POST /v1/teams/{team}/sign-in`): `auth` is the sign-in key, hex.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignInBody {
    pub email: String,
    pub auth: String,
    pub device: String,
}

/// What a device gets on signing in or joining: its own token, and the sealed key bundle to open.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SignedIn {
    pub team: String,
    pub team_name: String,
    pub account: String,
    pub name: String,
    pub email: String,
    pub role: String,
    pub token: String,
    pub bundle: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaltAnswer {
    pub salt: String,
}

/// An invitation into a team (`POST /v1/teams/{team}/invites`, admins): good once, for a week.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteAsk {
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteCode {
    pub code: String,
    pub days: u64,
}

/// Someone in the team (`GET /v1/teams/{team}/people`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Person {
    pub id: String,
    pub name: String,
    pub email: String,
    pub role: String,
    /// Their key for folders shared with them (X25519, hex), once one of their devices has put it there.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeopleAnswer {
    pub people: Vec<Person>,
}

/// One of a person's signed-in devices (`GET /v1/teams/{team}/devices`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Device {
    pub id: String,
    pub name: String,
    /// When it signed in and was last seen (seconds).
    pub made: u64,
    pub seen: u64,
    /// The device asking.
    pub this: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DevicesAnswer {
    pub devices: Vec<Device>,
}

/// A group in a team (`GET /v1/teams/{team}/groups`): its people by account id. Admins make groups and change who is
/// in them; a folder shared with a group reaches everyone in it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub members: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupsAnswer {
    pub groups: Vec<Group>,
}

/// Makes a group (`POST /v1/teams/{team}/groups`, admins).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupBody {
    pub name: String,
}

/// How long a team invitation lasts.
pub const TEAM_INVITE_DAYS: u64 = 7;

/// What a password gives: the key that answers the server, and the key that opens the bundle.
pub struct PasswordKeys {
    auth: [u8; 32],
    bundle: [u8; 32],
}

impl PasswordKeys {
    /// Argon2id over the password with the account's salt (19 MiB, 2 passes: OWASP's floor), 64 bytes split in two.
    pub fn derive(password: &str, salt: &[u8]) -> Res<PasswordKeys> {
        let params = argon2::Params::new(19 * 1024, 2, 1, Some(64)).map_err(|e| e.to_string())?;
        let a = argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params);
        let mut out = [0u8; 64];
        a.hash_password_into(password.as_bytes(), salt, &mut out).map_err(|e| e.to_string())?;
        let (mut auth, mut bundle) = ([0u8; 32], [0u8; 32]);
        auth.copy_from_slice(&out[..32]);
        bundle.copy_from_slice(&out[32..]);
        Ok(PasswordKeys { auth, bundle })
    }

    /// The sign-in key, hex, as sent to the server.
    pub fn auth(&self) -> String {
        hex(&self.auth)
    }

    /// What the server keeps to check it.
    pub fn verifier(&self) -> String {
        sha256_hex(&self.auth)
    }
}

/// What an account's key bundle holds, sealed: the person's own vault key (hex), and a random secret kept for the
/// key pair sharing will seal folders to (step A3).
#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Bundle {
    pub vault: String,
    pub secret: String,
}

impl std::fmt::Debug for Bundle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Bundle(..)")
    }
}

/// What the bundle is sealed for.
const BUNDLE_DOC: &str = "bundle";

impl Bundle {
    pub fn new(vault: &crate::key::VaultKey) -> Res<Bundle> {
        Ok(Bundle { vault: hex(vault.as_bytes()), secret: new_token()? })
    }

    pub fn seal(&self, keys: &PasswordKeys, email: &str) -> Res<String> {
        let plain = serde_json::to_vec(self).map_err(|e| e.to_string())?;
        Ok(B64.encode(crate::seal::seal(&keys.bundle, &email.to_lowercase(), BUNDLE_DOC, &plain)?))
    }

    pub fn open(sealed: &str, keys: &PasswordKeys, email: &str) -> Res<Bundle> {
        let blob = B64.decode(sealed).map_err(|e| e.to_string())?;
        let plain = crate::seal::open(&keys.bundle, &email.to_lowercase(), BUNDLE_DOC, &blob).map_err(|_| "That password doesn't open this account.".to_string())?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }

    pub fn vault_key(&self) -> Res<crate::key::VaultKey> {
        let bytes: Vec<u8> = (0..self.vault.len()).step_by(2).filter_map(|i| u8::from_str_radix(self.vault.get(i..i + 2)?, 16).ok()).collect();
        let bytes: [u8; 32] = bytes.try_into().map_err(|_| "The account's vault key is damaged.".to_string())?;
        Ok(crate::key::VaultKey::from_bytes(bytes))
    }
}

/// A new account's request, made on the device from the password: a fresh salt, the verifier and the sealed bundle.
pub fn new_account(email: &str, name: &str, password: &str, device: &str, bundle: &Bundle) -> Res<NewAccount> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(format!("Use a password of at least {MIN_PASSWORD} characters."));
    }
    let mut salt = [0u8; 16];
    getrandom::fill(&mut salt).map_err(|e| e.to_string())?;
    let keys = PasswordKeys::derive(password, &salt)?;
    Ok(NewAccount { email: email.trim().to_lowercase(), name: name.trim().to_string(), salt: hex(&salt), verifier: keys.verifier(), bundle: bundle.seal(&keys, email.trim())?, device: device.to_string() })
}

/// A team on a Mobius server, as one device signed in to it sees it.
pub struct TeamRemote {
    base: String,
    team: String,
    token: String,
    http: ureq::Agent,
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(60)))
        .user_agent("Mobius")
        .build()
        .into()
}

fn answer<T: for<'de> Deserialize<'de>>(r: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Res<T> {
    let mut r = r.map_err(|e| format!("Could not reach the Mobius server: {e}"))?;
    let status = r.status().as_u16();
    let body = r.body_mut().with_config().limit(4 * 1024 * 1024).read_to_string().map_err(|e| format!("The Mobius server's answer was cut off: {e}"))?;
    if !(200..300).contains(&status) {
        return Err(serde_json::from_str::<ErrorAnswer>(&body).map(|e| e.error).unwrap_or_else(|_| format!("The Mobius server answered {status}.")));
    }
    serde_json::from_str(&body).map_err(|e| format!("The Mobius server's answer wasn't one Mobius understands: {e}"))
}

fn json<T: Serialize>(body: &T) -> Res<String> {
    serde_json::to_string(body).map_err(|e| e.to_string())
}

/// Makes a team on a server; this device signs in as its admin.
pub fn make_team(base: &str, name: &str, admin: NewAccount, invite: Option<&str>) -> Res<SignedIn> {
    address_ok(base)?;
    let body = TeamBody { name: name.trim().to_string(), admin, invite: invite.map(str::to_string) };
    answer(agent().post(format!("{}/v1/teams", base.trim_end_matches('/'))).header("Content-Type", "application/json").send(json(&body)?))
}

/// The salt of an account, to turn its password into keys. A server answers a salt for any address, so it doesn't say
/// who has an account.
pub fn salt(base: &str, team: &str, email: &str) -> Res<Vec<u8>> {
    address_ok(base)?;
    let a: SaltAnswer = answer(agent().get(format!("{}/v1/teams/{team}/salt", base.trim_end_matches('/'))).query("email", email.trim().to_lowercase()).call())?;
    (0..a.salt.len()).step_by(2).map(|i| a.salt.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok())).collect::<Option<Vec<u8>>>().ok_or_else(|| "The server's salt is damaged.".into())
}

/// Signs this device in with email and password: answers what the server gave, and the opened bundle.
pub fn sign_in(base: &str, team: &str, email: &str, password: &str, device: &str) -> Res<(SignedIn, Bundle)> {
    let keys = PasswordKeys::derive(password, &salt(base, team, email)?)?;
    let body = SignInBody { email: email.trim().to_lowercase(), auth: keys.auth(), device: device.to_string() };
    let s: SignedIn = answer(agent().post(format!("{}/v1/teams/{team}/sign-in", base.trim_end_matches('/'))).header("Content-Type", "application/json").send(json(&body)?))?;
    let b = Bundle::open(&s.bundle, &keys, &s.email)?;
    Ok((s, b))
}

/// Joins a team with an invitation code.
pub fn join(base: &str, team: &str, code: &str, account: NewAccount) -> Res<SignedIn> {
    address_ok(base)?;
    let body = JoinBody { code: code.trim().to_string(), account };
    answer(agent().post(format!("{}/v1/teams/{team}/accounts", base.trim_end_matches('/'))).header("Content-Type", "application/json").send(json(&body)?))
}

impl TeamRemote {
    pub fn new(base: &str, team: &str, token: &str) -> Res<TeamRemote> {
        address_ok(base)?;
        Ok(TeamRemote { base: base.trim_end_matches('/').to_string(), team: team.to_string(), token: token.to_string(), http: agent() })
    }

    fn url(&self, path: &str) -> String {
        format!("{}/v1/teams/{}{path}", self.base, self.team)
    }

    fn bearer(&self) -> String {
        format!("Bearer {}", self.token)
    }

    /// Makes an invitation code for one more person (admins only).
    pub fn invite(&self, role: &str) -> Res<InviteCode> {
        let r = self.http.post(self.url("/invites")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&InviteAsk { role: role.to_string() })?);
        answer(r)
    }

    /// Everyone in the team.
    pub fn people(&self) -> Res<Vec<Person>> {
        Ok(answer::<PeopleAnswer>(self.http.get(self.url("/people")).header("Authorization", self.bearer()).call())?.people)
    }

    /// Takes someone out of the team, and signs out all their devices (admins only).
    pub fn remove(&self, id: &str) -> Res<()> {
        answer::<serde_json::Value>(self.http.delete(self.url(&format!("/people/{id}"))).header("Authorization", self.bearer()).call()).map(|_| ())
    }

    /// Makes someone an admin, or a member again (admins only).
    pub fn set_role(&self, id: &str, role: &str) -> Res<()> {
        let r = self.http.put(self.url(&format!("/people/{id}/role"))).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&InviteAsk { role: role.to_string() })?);
        answer::<serde_json::Value>(r).map(|_| ())
    }

    /// This person's signed-in devices.
    pub fn devices(&self) -> Res<Vec<Device>> {
        Ok(answer::<DevicesAnswer>(self.http.get(self.url("/devices")).header("Authorization", self.bearer()).call())?.devices)
    }

    /// Puts this person's public key for shared folders on the server.
    pub fn set_key(&self, public: &str) -> Res<()> {
        let r = self.http.put(self.url("/key")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&crate::grant::KeyBody { public: public.to_string() })?);
        answer::<serde_json::Value>(r).map(|_| ())
    }

    /// Leaves a grant for someone in the team.
    pub fn grant(&self, body: &crate::grant::GrantBody) -> Res<String> {
        let r = self.http.post(self.url("/grants")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(body)?);
        let a: serde_json::Value = answer(r)?;
        a.get("id").and_then(|v| v.as_str()).map(str::to_string).ok_or_else(|| "The Mobius server didn't say which grant it kept.".into())
    }

    /// The team's groups and who is in each.
    pub fn groups(&self) -> Res<Vec<Group>> {
        Ok(answer::<GroupsAnswer>(self.http.get(self.url("/groups")).header("Authorization", self.bearer()).call())?.groups)
    }

    /// Makes a group (admins); answers its id.
    pub fn make_group(&self, name: &str) -> Res<String> {
        let r = self.http.post(self.url("/groups")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&GroupBody { name: name.to_string() })?);
        let a: serde_json::Value = answer(r)?;
        a.get("id").and_then(|v| v.as_str()).map(str::to_string).ok_or_else(|| "The Mobius server didn't say which group it made.".into())
    }

    /// Deletes a group (admins). Folders shared with it leave its people at their owners' next round.
    pub fn delete_group(&self, id: &str) -> Res<()> {
        answer::<serde_json::Value>(self.http.delete(self.url(&format!("/groups/{id}"))).header("Authorization", self.bearer()).call()).map(|_| ())
    }

    /// Puts someone in a group, or takes them out (admins).
    pub fn set_in_group(&self, group: &str, person: &str, inside: bool) -> Res<()> {
        let url = self.url(&format!("/groups/{group}/members/{person}"));
        let r = if inside { self.http.put(url).header("Authorization", self.bearer()).send("") } else { self.http.delete(url).header("Authorization", self.bearer()).call() };
        answer::<serde_json::Value>(r).map(|_| ())
    }

    /// The grants waiting for this person: folders shared with them.
    pub fn grants(&self) -> Res<Vec<crate::grant::Grant>> {
        Ok(answer::<crate::grant::GrantsAnswer>(self.http.get(self.url("/grants")).header("Authorization", self.bearer()).call())?.grants)
    }

    /// The shared folder the team keeps for `kind` (`busy`), once an admin's computer has made it.
    pub fn team_space(&self, kind: &str) -> Res<Option<String>> {
        let a: serde_json::Value = answer(self.http.get(self.url(&format!("/spaces/{kind}"))).header("Authorization", self.bearer()).call())?;
        Ok(a.get("space").and_then(|v| v.as_str()).map(str::to_string))
    }

    /// Records the shared folder the team keeps for `kind` (admins).
    pub fn set_team_space(&self, kind: &str, space: &str) -> Res<()> {
        let body = json(&serde_json::json!({ "space": space }))?;
        answer::<serde_json::Value>(self.http.put(self.url(&format!("/spaces/{kind}"))).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(body)).map(|_| ())
    }

    /// This person's chat account, made the first time (step C1). `password` is [`crate::chat::password`].
    pub fn chat_account(&self, password: &str) -> Res<crate::chat::ChatAccount> {
        let body = json(&crate::chat::AccountBody { password: password.to_string() })?;
        answer(self.http.post(self.url("/chat/account")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(body))
    }

    /// This person's runner's chat account (R2), made the first time.
    pub fn runner_chat_account(&self, password: &str) -> Res<crate::chat::ChatAccount> {
        let body = json(&crate::chat::AccountBody { password: password.to_string() })?;
        answer(self.http.post(self.url("/chat/runner")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(body))
    }

    /// The team's chat: its space and each person's chat account.
    pub fn chat(&self) -> Res<crate::chat::ChatAnswer> {
        answer(self.http.get(self.url("/chat")).header("Authorization", self.bearer()).call())
    }

    /// Records the team's Matrix space (admins).
    pub fn set_chat_space(&self, space: &str) -> Res<()> {
        let body = json(&crate::chat::SpaceBody { space: space.to_string() })?;
        answer::<serde_json::Value>(self.http.put(self.url("/chat")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(body)).map(|_| ())
    }

    /// A pass to join the call in a chat room (step C3).
    pub fn call_token(&self, room: &str) -> Res<crate::chat::CallAnswer> {
        let body = json(&crate::chat::CallBody { room: room.to_string() })?;
        answer(self.http.post(self.url("/calls")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(body))
    }

    /// Signs one of this person's devices out (`me` for this one).
    pub fn sign_out(&self, device: &str) -> Res<()> {
        answer::<serde_json::Value>(self.http.delete(self.url(&format!("/devices/{device}"))).header("Authorization", self.bearer()).call()).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_password_opens_its_bundle_and_no_other_does() {
        let vault = crate::key::VaultKey::from_bytes([3; 32]);
        let b = Bundle::new(&vault).unwrap();
        let acc = new_account("Ann@Example.com ", "Ann", "correct horse battery", "Laptop", &b).unwrap();
        assert_eq!(acc.email, "ann@example.com");
        let salt: Vec<u8> = (0..acc.salt.len()).step_by(2).map(|i| u8::from_str_radix(&acc.salt[i..i + 2], 16).unwrap()).collect();
        let keys = PasswordKeys::derive("correct horse battery", &salt).unwrap();
        assert_eq!(keys.verifier(), acc.verifier);
        let opened = Bundle::open(&acc.bundle, &keys, "ann@example.com").unwrap();
        assert_eq!(opened.vault_key().unwrap().as_bytes(), vault.as_bytes());
        let wrong = PasswordKeys::derive("correct horse battery!", &salt).unwrap();
        assert!(Bundle::open(&acc.bundle, &wrong, "ann@example.com").is_err());
        assert!(Bundle::open(&acc.bundle, &keys, "ben@example.com").is_err(), "a bundle is bound to its account");
        assert!(new_account("a@b.c", "A", "short", "x", &b).is_err());
        assert!(!acc.bundle.contains(&hex(vault.as_bytes())));
    }
}
