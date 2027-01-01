//! The server as a sync round sees it: the API's requests and answers (docs/design/mobius-server.md, "The server"),
//! the `Remote` trait, the HTTP client, and an in-memory server for tests.

use std::sync::Mutex;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use serde::{Deserialize, Serialize};

use crate::share::Role;

use crate::Res;

/// The most one sealed blob may be.
pub const MAX_BLOB: usize = 8 * 1024 * 1024;
/// The most changes one page of `changes` holds.
pub const PAGE: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreateVault {
    pub vault: String,
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub invite: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushBody {
    /// Sealed updates, base64.
    pub blobs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushAnswer {
    pub seqs: Vec<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotBody {
    /// Everything of the document up to and including this seq is replaced.
    pub through: u64,
    pub blob: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotAnswer {
    pub seq: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Update,
    Snapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WireChange {
    pub seq: u64,
    pub doc: String,
    pub kind: Kind,
    pub blob: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangesAnswer {
    pub changes: Vec<WireChange>,
    pub more: bool,
}

/// A pairing code's sealed vault key, left by a computer already syncing (`POST …/pair`) and taken once by the new one
/// (`GET /v1/pair/{slot}`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairBody {
    pub slot: String,
    pub blob: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairAnswer {
    pub blob: String,
}

/// A runner asking to be the one that does a job (`POST /v1/vaults/{v}/claims`): the server keeps the first runner
/// named for each job id and answers it (`by`), so two runners never both start one. Both ids are random.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClaimBody {
    pub name: String,
    pub by: String,
}

/// Pieces asked about (`POST /v1/vaults/{v}/held`, answered with those the server holds) or to keep
/// (`POST /v1/vaults/{v}/sweep`, answered with how many went).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PiecesBody {
    pub ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SweepAnswer {
    pub removed: u64,
    pub freed: u64,
}

/// The most pieces asked about at once: a 2 GB file has 512.
pub const MAX_ASKED: usize = 1024;
/// The most pieces a sweep may list to keep.
pub const MAX_KEPT: usize = 500_000;
/// How long a server keeps a piece after it was last sent or asked about, even when a sweep doesn't list it: a device
/// sending a file may not have listed it in a document yet, or may be offline between the two.
pub const SWEEP_GRACE: u64 = 7 * 24 * 60 * 60;

/// Makes a shared folder's space (`POST /v1/vaults/{own vault}/spaces`, with the person's own token).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpaceBody {
    pub space: String,
    /// The owner's random token for the space.
    pub token: String,
}

/// Adds a member and leaves their sealed invitation (`POST /v1/vaults/{space}/invites`, owner only).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteBody {
    pub slot: String,
    pub blob: String,
    /// SHA-256 of the member's token, hex.
    pub member: String,
    pub role: Role,
}

/// Adds a member with no invitation (`POST /v1/vaults/{space}/members`, owner only).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddMemberBody {
    /// SHA-256 of the member's token, hex.
    pub member: String,
    pub role: Role,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Member {
    pub id: String,
    pub role: Role,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MembersAnswer {
    pub members: Vec<Member>,
}

/// A kept version of a document (`POST /v1/vaults/{v}/docs/{doc}/versions` adds one; `GET` lists them, newest first;
/// `GET …/versions/{n}` gives one; `GET /v1/vaults/{v}/versions?since={at}` lists the vault's newest across documents,
/// for a folder's activity). The server knows when and who (`owner`, or a member's id), never what.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Version {
    pub doc: String,
    /// The version's number in its document, counting up from 1.
    pub n: u64,
    /// When the server took it (seconds since 1970).
    pub at: u64,
    /// Who sent it: `owner` for the vault's own token, else the member's id.
    pub by: String,
    /// The sealed version's size.
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionBody {
    pub blob: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionsAnswer {
    pub versions: Vec<Version>,
}

/// The most versions a server keeps of one document: the oldest goes when another comes.
pub const KEEP_VERSIONS: u64 = 100;
/// The most versions one activity list carries.
pub const ACTIVITY: usize = 200;
/// Who a vault's own token is, in [`Version::by`].
pub const OWNER: &str = "owner";

/// Change key: the members of the owner's shared folder `from` join this one (`POST /v1/vaults/{new}/carry`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarryBody {
    pub from: String,
}

/// What a server says of a shared folder whose key was changed (410): a member's device asks where it went
/// (`GET /v1/vaults/{old}/moved`).
pub const MOVED: &str = "This shared folder moved to a new key.";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorAnswer {
    pub error: String,
}

/// What a listening device hears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Heard {
    /// The line to the server is open: from here on, news arrives.
    Open,
    /// A change exists at this seq (0: some were missed).
    Seq(u64),
    /// Another member's sealed presence.
    Presence(Vec<u8>),
}

/// One change as a round uses it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub seq: u64,
    pub doc: String,
    pub kind: Kind,
    pub blob: Vec<u8>,
}

#[derive(Debug)]
pub struct Page {
    pub changes: Vec<Change>,
    pub more: bool,
}

/// What a round needs from the server. Each `Remote` is for one vault, and signs in with its token.
pub trait Remote {
    /// Makes the vault, or joins it when it exists and the token is its own.
    fn join(&self, invite: Option<&str>) -> Res<()>;
    /// The vault's changes after `after`, oldest first.
    fn changes(&self, after: u64) -> Res<Page>;
    /// Adds sealed updates to a document; answers their seqs.
    fn push(&self, doc: &str, blobs: &[Vec<u8>]) -> Res<Vec<u64>>;
    /// Replaces a document's changes up to `through` with one sealed snapshot; answers its seq.
    fn snapshot(&self, doc: &str, through: u64, blob: &[u8]) -> Res<u64>;
    /// Keeps one sealed piece of a big file under its id. A piece the server already has is left as it is.
    fn put_chunk(&self, id: &str, blob: &[u8]) -> Res<()>;
    /// A sealed piece of a big file.
    fn get_chunk(&self, id: &str) -> Res<Vec<u8>>;
    /// Which of these pieces the server holds already (at most [`MAX_ASKED`]), so only the others are sent. A server
    /// that can't say answers none, and every piece is sent.
    fn held_chunks(&self, _ids: &[String]) -> Res<Vec<String>> {
        Ok(Vec::new())
    }
    /// Lets the server remove every piece not in `keep` that nobody has sent or asked about for a week; answers how
    /// many went. A server that can't keeps them all.
    fn sweep_chunks(&self, _keep: &[String]) -> Res<u64> {
        Ok(0)
    }
    /// Asks to be the runner (`by`) that does the job `name`; answers the runner that is, the first to ask.
    fn claim(&self, _name: &str, _by: &str) -> Res<String> {
        Err(NO_CLAIMS.into())
    }
    /// Keeps a sealed version of a document; answers its number. A server that can't answers an error, and the round
    /// goes on without.
    fn put_version(&self, _doc: &str, _blob: &[u8]) -> Res<u64> {
        Err(NO_VERSIONS.into())
    }
    /// A document's kept versions, newest first.
    fn versions(&self, _doc: &str) -> Res<Vec<Version>> {
        Err(NO_VERSIONS.into())
    }
    /// One kept version, sealed.
    fn version(&self, _doc: &str, _n: u64) -> Res<Vec<u8>> {
        Err(NO_VERSIONS.into())
    }
    /// The vault's versions taken at or after `since` (seconds), newest first, at most [`ACTIVITY`].
    fn activity(&self, _since: u64) -> Res<Vec<Version>> {
        Err(NO_VERSIONS.into())
    }
}

/// What a server without version history says.
pub const NO_CLAIMS: &str = "This Mobius server can't hand out jobs: update it to use a runner.";
pub const NO_VERSIONS: &str = "This Mobius server keeps no version history: update it to see earlier versions.";

// ---- HTTP -----------------------------------------------------------------------------------------------------------

/// How long to wait each time the server says a device asks too much. It takes 50 more a second.
const SLOWER: [Duration; 6] = [Duration::from_secs(1), Duration::from_secs(2), Duration::from_secs(4), Duration::from_secs(8), Duration::from_secs(16), Duration::from_secs(30)];

/// The Mobius server over HTTPS (or HTTP to this computer or the local network).
pub struct HttpRemote {
    base: String,
    vault: String,
    token: String,
    http: ureq::Agent,
}

/// Whether a server address is one Mobius will send to: `https://`, or `http://` only to this computer or a private
/// network address.
pub fn address_ok(base: &str) -> Res<()> {
    let rest = if let Some(r) = base.strip_prefix("https://") {
        return if r.is_empty() { Err("That server address has no host.".into()) } else { Ok(()) };
    } else if let Some(r) = base.strip_prefix("http://") {
        r
    } else {
        return Err("A server address starts with https://.".into());
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = if host.starts_with('[') { host.split(']').next().unwrap_or("").trim_start_matches('[') } else { host.split(':').next().unwrap_or("") };
    let private = host == "localhost"
        || host.ends_with(".local")
        || match host.parse::<std::net::IpAddr>() {
            Ok(std::net::IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
            Ok(std::net::IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local(),
            Err(_) => false,
        };
    if private { Ok(()) } else { Err("Use https:// for a server outside this computer and your own network.".into()) }
}

fn agent(global: Duration) -> ureq::Agent {
    agent_with(global, ureq::Proxy::try_from_env())
}

/// The same for the server at `base`: one on this computer is never reached through a proxy.
fn agent_for(base: &str, global: Duration) -> ureq::Agent {
    let here = ["http://127.0.0.1:", "http://localhost:"].iter().any(|h| base.starts_with(h));
    agent_with(global, if here { None } else { ureq::Proxy::try_from_env() })
}

fn agent_with(global: Duration, proxy: Option<ureq::Proxy>) -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(global))
        .user_agent("Mobius")
        .proxy(proxy)
        .build()
        .into()
}

fn answer<T: for<'de> Deserialize<'de>>(r: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Res<T> {
    let mut r = r.map_err(|e| format!("Could not reach the Mobius server: {e}"))?;
    let status = r.status().as_u16();
    let body = r.body_mut().with_config().limit(64 * 1024 * 1024).read_to_string().map_err(|e| format!("The Mobius server's answer was cut off: {e}"))?;
    if !(200..300).contains(&status) {
        let why = serde_json::from_str::<ErrorAnswer>(&body).map(|e| e.error).unwrap_or_else(|_| format!("it answered {status}"));
        return Err(match status {
            401 | 403 => format!("The Mobius server didn't accept this device: {why}"),
            410 => MOVED.to_string(),
            _ => format!("The Mobius server said no: {why}"),
        });
    }
    serde_json::from_str(&body).map_err(|e| format!("The Mobius server's answer wasn't one Mobius understands: {e}"))
}

/// Takes the sealed vault key a pairing code's slot holds. The server hands it over once.
pub fn take_pair(base: &str, slot: &str) -> Res<Vec<u8>> {
    address_ok(base)?;
    let r = agent(Duration::from_secs(30)).get(format!("{}/v1/pair/{slot}", base.trim_end_matches('/'))).call();
    let a: PairAnswer = answer(r)?;
    B64.decode(a.blob).map_err(|e| format!("bad blob: {e}"))
}

/// Takes the sealed invitation a share code's slot holds. The server hands it over once.
pub fn take_invite(base: &str, slot: &str) -> Res<Vec<u8>> {
    address_ok(base)?;
    let r = agent(Duration::from_secs(30)).get(format!("{}/v1/invites/{slot}", base.trim_end_matches('/'))).call();
    let a: PairAnswer = answer(r)?;
    B64.decode(a.blob).map_err(|e| format!("bad blob: {e}"))
}

impl HttpRemote {
    /// Makes a shared folder's space on this vault's server; this remote is the person's own vault.
    pub fn make_space(&self, space: &str, owner_token: &str) -> Res<()> {
        let body = SpaceBody { space: space.to_string(), token: owner_token.to_string() };
        let r = self.http.post(self.url("/spaces")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    /// Adds a member to this space and leaves their invitation; answers their member id.
    pub fn invite(&self, slot: &str, blob: &[u8], member_hash: &str, role: Role) -> Res<String> {
        let body = InviteBody { slot: slot.to_string(), blob: B64.encode(blob), member: member_hash.to_string(), role };
        let r = self.http.post(self.url("/invites")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        let a: serde_json::Value = self.answer(r)?;
        a.get("id").and_then(|v| v.as_str()).map(str::to_string).ok_or_else(|| "The Mobius server didn't say who it added.".into())
    }

    /// Adds a member by their token's hash, with no invitation to take (owner only): for sharing with someone in a
    /// team, whose grant carries the token.
    pub fn add_member(&self, member_hash: &str, role: Role) -> Res<String> {
        let body = AddMemberBody { member: member_hash.to_string(), role };
        let r = self.http.post(self.url("/members")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        let a: serde_json::Value = self.answer(r)?;
        a.get("id").and_then(|v| v.as_str()).map(str::to_string).ok_or_else(|| "The Mobius server didn't say who it added.".into())
    }

    /// This space's members (owner only).
    pub fn members(&self) -> Res<Vec<Member>> {
        let r = self.http.get(self.url("/members")).header("Authorization", self.bearer()).call();
        Ok(self.answer::<MembersAnswer>(r)?.members)
    }

    /// Removes a member (owner only), or with `me`, this token's own membership: leaving.
    pub fn remove_member(&self, id: &str) -> Res<()> {
        let r = self.http.delete(self.url(&format!("/members/{id}"))).header("Authorization", self.bearer()).call();
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    /// Change key: the members of the owner's space `from` join this one (owner of both).
    pub fn carry_members(&self, from: &str) -> Res<u64> {
        let body = CarryBody { from: from.to_string() };
        let r = self.http.post(self.url("/carry")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        let a: serde_json::Value = self.answer(r)?;
        Ok(a.get("members").and_then(serde_json::Value::as_u64).unwrap_or(0))
    }

    /// Change key: this space keeps only where it went (owner only), and loses its files on the server.
    pub fn set_moved(&self, blob: &[u8]) -> Res<()> {
        let body = PairAnswer { blob: B64.encode(blob) };
        let r = self.http.put(self.url("/moved")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    /// Where this space went, sealed with its old key.
    pub fn moved(&self) -> Res<Vec<u8>> {
        let r = self.http.get(self.url("/moved")).header("Authorization", self.bearer()).call();
        B64.decode(self.answer::<PairAnswer>(r)?.blob).map_err(|e| format!("bad blob: {e}"))
    }

    /// Stops sharing: the space and everything in it go from the server (owner only).
    pub fn delete_space(&self) -> Res<()> {
        let r = self.http.delete(self.url("")).header("Authorization", self.bearer()).call();
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    pub fn new(base: &str, vault: &str, token: &str) -> Res<HttpRemote> {
        address_ok(base)?;
        Ok(HttpRemote { base: base.trim_end_matches('/').to_string(), vault: vault.to_string(), token: token.to_string(), http: agent_for(base, Duration::from_secs(120)) })
    }

    /// Leaves a pairing code's sealed vault key with the server for a few minutes.
    pub fn offer_pair(&self, slot: &str, blob: &[u8]) -> Res<()> {
        let body = PairBody { slot: slot.to_string(), blob: B64.encode(blob) };
        let r = self.http.post(self.url("/pair")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    /// Listens to the vault's news until the server ends the stream (every few minutes) or the connection drops,
    /// calling `news` with each new change's seq (0: some were missed). `news` answering false stops listening.
    pub fn listen(&self, mut news: impl FnMut(u64) -> bool) -> Res<()> {
        self.listen_all(|heard| match heard {
            Heard::Seq(n) => news(n),
            Heard::Open | Heard::Presence(_) => true,
        })
    }

    /// The same, hearing presences too: each a sealed blob another member sent (see [`crate::presence`]).
    pub fn listen_all(&self, mut news: impl FnMut(Heard) -> bool) -> Res<()> {
        use std::io::BufRead;
        // The server ends a stream after five minutes and says something every 15 s; this only catches a dead line.
        let http = agent_for(&self.base, Duration::from_secs(6 * 60));
        let mut r = http
            .get(self.url("/events"))
            .header("Authorization", self.bearer())
            .header("Accept", "text/event-stream")
            .call()
            .map_err(|e| format!("Could not reach the Mobius server: {e}"))?;
        let status = r.status().as_u16();
        if status != 200 {
            return Err(format!("The Mobius server didn't take this device's listening (it answered {status})."));
        }
        if !news(Heard::Open) {
            return Ok(());
        }
        let reader = std::io::BufReader::new(r.body_mut().with_config().limit(u64::MAX).reader());
        let mut event = String::new();
        for line in reader.lines() {
            let Ok(line) = line else { break };
            if let Some(e) = line.strip_prefix("event:") {
                event = e.trim().to_string();
            } else if let Some(d) = line.strip_prefix("data:") {
                let d = d.trim();
                let heard = if event == "presence" { B64.decode(d).ok().map(Heard::Presence) } else { d.parse::<u64>().ok().map(Heard::Seq) };
                if let Some(h) = heard
                    && !news(h)
                {
                    break;
                }
            } else if line.is_empty() {
                event.clear();
            }
        }
        Ok(())
    }

    /// Sends a sealed presence to everyone listening to this vault. The server passes it on and keeps nothing.
    pub fn send_presence(&self, blob: &[u8]) -> Res<()> {
        let body = PairAnswer { blob: B64.encode(blob) };
        let r = self.http.post(self.url("/presence")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(json(&body)?);
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    fn url(&self, path: &str) -> String {
        format!("{}/v1/vaults/{}{}", self.base, self.vault, path)
    }

    fn answer<T: for<'de> Deserialize<'de>>(&self, r: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Res<T> {
        answer(r)
    }

    /// Asks, and asks again after a while when the server says this device asks too much: a round with many files goes
    /// on where it was, slower, instead of failing. Waits longer each time, about a minute in all.
    fn patient(&self, ask: impl Fn() -> Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Result<ureq::http::Response<ureq::Body>, ureq::Error> {
        for wait in SLOWER {
            let r = ask()?;
            if r.status().as_u16() != 429 {
                return Ok(r);
            }
            std::thread::sleep(wait);
        }
        ask()
    }

    fn bearer(&self) -> String {
        format!("Bearer {}", self.token)
    }
}

fn json<T: Serialize>(body: &T) -> Res<String> {
    serde_json::to_string(body).map_err(|e| e.to_string())
}

impl Remote for HttpRemote {
    fn join(&self, invite: Option<&str>) -> Res<()> {
        let body = json(&CreateVault { vault: self.vault.clone(), token: self.token.clone(), invite: invite.map(str::to_string) })?;
        let r = self.patient(|| self.http.post(format!("{}/v1/vaults", self.base)).header("Content-Type", "application/json").send(&body));
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    fn changes(&self, after: u64) -> Res<Page> {
        let r = self.patient(|| self.http.get(self.url(&format!("/changes?after={after}"))).header("Authorization", self.bearer()).call());
        let a: ChangesAnswer = self.answer(r)?;
        let changes = a
            .changes
            .into_iter()
            .map(|c| Ok(Change { seq: c.seq, doc: c.doc, kind: c.kind, blob: B64.decode(c.blob).map_err(|e| format!("bad blob: {e}"))? }))
            .collect::<Res<Vec<_>>>()?;
        Ok(Page { changes, more: a.more })
    }

    fn push(&self, doc: &str, blobs: &[Vec<u8>]) -> Res<Vec<u64>> {
        let body = json(&PushBody { blobs: blobs.iter().map(|b| B64.encode(b)).collect() })?;
        let r = self.patient(|| self.http.post(self.url(&format!("/docs/{doc}"))).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<PushAnswer>(r)?.seqs)
    }

    fn snapshot(&self, doc: &str, through: u64, blob: &[u8]) -> Res<u64> {
        let body = json(&SnapshotBody { through, blob: B64.encode(blob) })?;
        let r = self.patient(|| self.http.put(self.url(&format!("/docs/{doc}/snapshot"))).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<SnapshotAnswer>(r)?.seq)
    }

    fn put_chunk(&self, id: &str, blob: &[u8]) -> Res<()> {
        let r = self.patient(|| self.http.put(self.url(&format!("/chunks/{id}"))).header("Authorization", self.bearer()).header("Content-Type", "application/octet-stream").send(blob));
        self.answer::<serde_json::Value>(r).map(|_| ())
    }

    fn get_chunk(&self, id: &str) -> Res<Vec<u8>> {
        let mut r = self.patient(|| self.http.get(self.url(&format!("/chunks/{id}"))).header("Authorization", self.bearer()).call()).map_err(|e| format!("Could not reach the Mobius server: {e}"))?;
        let status = r.status().as_u16();
        if status != 200 {
            let body = r.body_mut().read_to_string().unwrap_or_default();
            let why = serde_json::from_str::<ErrorAnswer>(&body).map(|e| e.error).unwrap_or_else(|_| format!("it answered {status}"));
            return Err(format!("The Mobius server didn't give a piece of a file: {why}"));
        }
        r.body_mut().with_config().limit(MAX_BLOB as u64 + 1024).read_to_vec().map_err(|e| format!("A piece from the Mobius server was cut off: {e}"))
    }

    fn held_chunks(&self, ids: &[String]) -> Res<Vec<String>> {
        let body = json(&PiecesBody { ids: ids.to_vec() })?;
        let r = self.patient(|| self.http.post(self.url("/held")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<PiecesBody>(r)?.ids)
    }

    fn sweep_chunks(&self, keep: &[String]) -> Res<u64> {
        let body = json(&PiecesBody { ids: keep.to_vec() })?;
        let r = self.patient(|| self.http.post(self.url("/sweep")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<SweepAnswer>(r)?.removed)
    }

    fn claim(&self, name: &str, by: &str) -> Res<String> {
        let body = json(&ClaimBody { name: name.to_string(), by: by.to_string() })?;
        let r = self.patient(|| self.http.post(self.url("/claims")).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<ClaimBody>(r)?.by)
    }

    fn put_version(&self, doc: &str, blob: &[u8]) -> Res<u64> {
        let body = json(&VersionBody { blob: B64.encode(blob) })?;
        let r = self.patient(|| self.http.post(self.url(&format!("/docs/{doc}/versions"))).header("Authorization", self.bearer()).header("Content-Type", "application/json").send(&body));
        Ok(self.answer::<Version>(r)?.n)
    }

    fn versions(&self, doc: &str) -> Res<Vec<Version>> {
        let r = self.patient(|| self.http.get(self.url(&format!("/docs/{doc}/versions"))).header("Authorization", self.bearer()).call());
        Ok(self.answer::<VersionsAnswer>(r)?.versions)
    }

    fn version(&self, doc: &str, n: u64) -> Res<Vec<u8>> {
        let r = self.patient(|| self.http.get(self.url(&format!("/docs/{doc}/versions/{n}"))).header("Authorization", self.bearer()).call());
        B64.decode(self.answer::<VersionBody>(r)?.blob).map_err(|e| format!("bad blob: {e}"))
    }

    fn activity(&self, since: u64) -> Res<Vec<Version>> {
        let r = self.patient(|| self.http.get(self.url(&format!("/versions?since={since}"))).header("Authorization", self.bearer()).call());
        Ok(self.answer::<VersionsAnswer>(r)?.versions)
    }
}

// ---- In memory, for tests -------------------------------------------------------------------------------------------

/// A server in memory, with one vault: what the round's tests sync two devices through. It keeps the same rules as
/// the real one (seqs across the vault, snapshots replace what they cover).
#[derive(Default)]
pub struct MemServer {
    log: Mutex<(u64, Vec<Change>)>,
    /// Pieces, with when each was last sent or asked about (by [`MemServer::later`]'s clock).
    chunks: Mutex<std::collections::HashMap<String, (Vec<u8>, u64)>>,
    clock: Mutex<u64>,
    /// Kept versions: each with its blob, oldest first.
    versions: Mutex<Vec<(Version, Vec<u8>)>>,
    /// Jobs claimed by runners: job → runner.
    claims: Mutex<std::collections::HashMap<String, String>>,
}

impl MemServer {
    /// How many changes the server holds, to check compaction.
    pub fn held(&self) -> usize {
        self.log.lock().map(|l| l.1.len()).unwrap_or(0)
    }

    /// Every blob held, pieces of big files too, to check none carries plain text.
    pub fn blobs(&self) -> Vec<Vec<u8>> {
        let mut out: Vec<Vec<u8>> = self.log.lock().map(|l| l.1.iter().map(|c| c.blob.clone()).collect()).unwrap_or_default();
        out.extend(self.chunks.lock().map(|c| c.values().map(|(b, _)| b.clone()).collect::<Vec<_>>()).unwrap_or_default());
        out.extend(self.versions.lock().map(|v| v.iter().map(|(_, b)| b.clone()).collect::<Vec<_>>()).unwrap_or_default());
        out
    }

    /// How many pieces of big files the server holds.
    pub fn chunks_held(&self) -> usize {
        self.chunks.lock().map(|c| c.len()).unwrap_or(0)
    }

    /// Moves the server's clock on, as if `secs` went by.
    pub fn later(&self, secs: u64) {
        if let Ok(mut c) = self.clock.lock() {
            *c += secs;
        }
    }

    fn now(&self) -> u64 {
        self.clock.lock().map(|c| *c).unwrap_or(0)
    }

    /// Changes a byte of every blob, as a server that can't be trusted might.
    pub fn tamper(&self) {
        if let Ok(mut l) = self.log.lock() {
            for c in &mut l.1 {
                if let Some(b) = c.blob.last_mut() {
                    *b ^= 1;
                }
            }
        }
    }
}

impl Remote for MemServer {
    fn claim(&self, name: &str, by: &str) -> Res<String> {
        let mut c = self.claims.lock().map_err(|_| "poisoned")?;
        Ok(c.entry(name.to_string()).or_insert_with(|| by.to_string()).clone())
    }

    fn join(&self, _invite: Option<&str>) -> Res<()> {
        Ok(())
    }

    fn changes(&self, after: u64) -> Res<Page> {
        let l = self.log.lock().map_err(|_| "poisoned")?;
        let all: Vec<Change> = l.1.iter().filter(|c| c.seq > after).cloned().collect();
        let more = all.len() > PAGE;
        Ok(Page { changes: all.into_iter().take(PAGE).collect(), more })
    }

    fn push(&self, doc: &str, blobs: &[Vec<u8>]) -> Res<Vec<u64>> {
        let mut l = self.log.lock().map_err(|_| "poisoned")?;
        let mut seqs = Vec::new();
        for b in blobs {
            l.0 += 1;
            let seq = l.0;
            l.1.push(Change { seq, doc: doc.to_string(), kind: Kind::Update, blob: b.clone() });
            seqs.push(seq);
        }
        Ok(seqs)
    }

    fn snapshot(&self, doc: &str, through: u64, blob: &[u8]) -> Res<u64> {
        let mut l = self.log.lock().map_err(|_| "poisoned")?;
        l.1.retain(|c| !(c.doc == doc && c.seq <= through));
        l.0 += 1;
        let seq = l.0;
        l.1.push(Change { seq, doc: doc.to_string(), kind: Kind::Snapshot, blob: blob.to_vec() });
        Ok(seq)
    }

    fn put_chunk(&self, id: &str, blob: &[u8]) -> Res<()> {
        let now = self.now();
        self.chunks.lock().map_err(|_| "poisoned")?.entry(id.to_string()).or_insert_with(|| (blob.to_vec(), now)).1 = now;
        Ok(())
    }

    fn get_chunk(&self, id: &str) -> Res<Vec<u8>> {
        self.chunks.lock().map_err(|_| "poisoned")?.get(id).map(|(b, _)| b.clone()).ok_or_else(|| format!("The server has no piece {id}."))
    }

    fn held_chunks(&self, ids: &[String]) -> Res<Vec<String>> {
        let now = self.now();
        let mut c = self.chunks.lock().map_err(|_| "poisoned")?;
        Ok(ids.iter().filter(|id| c.get_mut(*id).map(|e| e.1 = now).is_some()).cloned().collect())
    }

    fn sweep_chunks(&self, keep: &[String]) -> Res<u64> {
        let before = self.now().saturating_sub(SWEEP_GRACE);
        let mut c = self.chunks.lock().map_err(|_| "poisoned")?;
        let n = c.len();
        c.retain(|id, (_, at)| *at >= before || keep.contains(id));
        Ok((n - c.len()) as u64)
    }

    fn put_version(&self, doc: &str, blob: &[u8]) -> Res<u64> {
        let at = self.now();
        let mut v = self.versions.lock().map_err(|_| "poisoned")?;
        let n = v.iter().filter(|(x, _)| x.doc == doc).map(|(x, _)| x.n).max().unwrap_or(0) + 1;
        v.push((Version { doc: doc.to_string(), n, at, by: OWNER.into(), bytes: blob.len() as u64 }, blob.to_vec()));
        if let Some(oldest) = n.checked_sub(KEEP_VERSIONS) {
            v.retain(|(x, _)| x.doc != doc || x.n > oldest);
        }
        Ok(n)
    }

    fn versions(&self, doc: &str) -> Res<Vec<Version>> {
        let v = self.versions.lock().map_err(|_| "poisoned")?;
        Ok(v.iter().rev().filter(|(x, _)| x.doc == doc).map(|(x, _)| x.clone()).collect())
    }

    fn version(&self, doc: &str, n: u64) -> Res<Vec<u8>> {
        let v = self.versions.lock().map_err(|_| "poisoned")?;
        v.iter().find(|(x, _)| x.doc == doc && x.n == n).map(|(_, b)| b.clone()).ok_or_else(|| "The server doesn't have that version.".to_string())
    }

    fn activity(&self, since: u64) -> Res<Vec<Version>> {
        let v = self.versions.lock().map_err(|_| "poisoned")?;
        Ok(v.iter().rev().filter(|(x, _)| x.at >= since).take(ACTIVITY).map(|(x, _)| x.clone()).collect())
    }
}

impl<R: Remote + ?Sized> Remote for &R {
    fn join(&self, invite: Option<&str>) -> Res<()> {
        (**self).join(invite)
    }
    fn changes(&self, after: u64) -> Res<Page> {
        (**self).changes(after)
    }
    fn push(&self, doc: &str, blobs: &[Vec<u8>]) -> Res<Vec<u64>> {
        (**self).push(doc, blobs)
    }
    fn snapshot(&self, doc: &str, through: u64, blob: &[u8]) -> Res<u64> {
        (**self).snapshot(doc, through, blob)
    }
    fn put_chunk(&self, id: &str, blob: &[u8]) -> Res<()> {
        (**self).put_chunk(id, blob)
    }
    fn get_chunk(&self, id: &str) -> Res<Vec<u8>> {
        (**self).get_chunk(id)
    }
    fn held_chunks(&self, ids: &[String]) -> Res<Vec<String>> {
        (**self).held_chunks(ids)
    }
    fn sweep_chunks(&self, keep: &[String]) -> Res<u64> {
        (**self).sweep_chunks(keep)
    }
    fn put_version(&self, doc: &str, blob: &[u8]) -> Res<u64> {
        (**self).put_version(doc, blob)
    }
    fn versions(&self, doc: &str) -> Res<Vec<Version>> {
        (**self).versions(doc)
    }
    fn version(&self, doc: &str, n: u64) -> Res<Vec<u8>> {
        (**self).version(doc, n)
    }
    fn activity(&self, since: u64) -> Res<Vec<Version>> {
        (**self).activity(since)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_http_only_to_this_computer_or_the_local_network() {
        assert!(address_ok("https://sync.example.com").is_ok());
        assert!(address_ok("http://localhost:7480").is_ok());
        assert!(address_ok("http://127.0.0.1:7480/").is_ok());
        assert!(address_ok("http://192.168.1.20:7480").is_ok());
        assert!(address_ok("http://nas.local").is_ok());
        assert!(address_ok("http://[::1]:7480").is_ok());
        assert!(address_ok("http://sync.example.com").is_err());
        assert!(address_ok("http://8.8.8.8").is_err());
        assert!(address_ok("ftp://x").is_err());
        assert!(address_ok("https://").is_err());
    }
}
