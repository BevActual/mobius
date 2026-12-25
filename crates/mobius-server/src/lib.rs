//! The Mobius server (docs/design/mobius-server.md, "The server"): each vault's sealed changes in SQLite, handed to
//! the devices that show its token. It never sees a key, a file name or a word of anyone's work.

pub mod builtin;
mod calls;
mod chat;
pub mod store;
pub mod tls;

pub use calls::Calls;
pub use chat::Chat;

use std::collections::HashMap;
use std::convert::Infallible;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use mobius_sync::account::{DevicesAnswer, GroupBody, GroupsAnswer, InviteAsk, InviteCode, JoinBody, PeopleAnswer, SaltAnswer, SignInBody, SignedIn, TEAM_INVITE_DAYS, TeamBody};
use mobius_sync::grant::{GrantBody, GrantsAnswer, KeyBody};
use mobius_sync::key::is_id;
use mobius_sync::pair::CODE_MINUTES;
use mobius_sync::remote::{
    AddMemberBody, CarryBody, ClaimBody, ChangesAnswer, CreateVault, ErrorAnswer, InviteBody, MAX_ASKED, MAX_KEPT, Member, MembersAnswer, PairAnswer, PairBody, PiecesBody, PushAnswer, PushBody, SnapshotAnswer,
    SnapshotBody, SpaceBody, SweepAnswer, Version, VersionBody, VersionsAnswer, WireChange,
};
use mobius_sync::share::INVITE_DAYS;
use serde::Deserialize;

use crate::store::{No, Store};

/// What a vault's listeners hear.
#[derive(Clone)]
enum News {
    /// A change exists at this seq.
    Seq(u64),
    /// Someone's sealed presence (where their cursor is), base64: passed on, never kept.
    Presence(String),
}

/// How the server is run.
#[derive(Debug, Clone, Default)]
pub struct Config {
    /// The code a new vault needs; `None` lets anyone make one.
    pub invite: Option<String>,
    /// The homeserver beside this one for team chat, if it has one.
    pub chat: Option<Chat>,
    /// The LiveKit server beside this one for calls, if it has one.
    pub calls: Option<Calls>,
}

/// A pairing code's sealed key: the vault that left it, the blob, and when.
type Waiting = (String, Vec<u8>, Instant);

struct App {
    store: Store,
    config: Config,
    /// The person's own, inside their Mobius: only their computers reach it, and their first round sends every file.
    own: bool,
    /// "Vault v has a change at seq n", for the devices listening.
    news: tokio::sync::broadcast::Sender<(String, News)>,
    /// Each token's bucket: requests it may still make, and when it was last filled.
    buckets: Mutex<HashMap<Vec<u8>, (f64, Instant)>>,
    /// Pairing codes' sealed vault keys by slot: the vault that left it, the blob, and when. Kept in memory only: a
    /// code lasts ten minutes, and a restarted server just means showing a new one.
    pairs: Mutex<HashMap<String, Waiting>>,
    /// The homeserver for team chat, if there is one.
    chat: Option<chat::Link>,
    /// Passes `/livekit` through to the calls server this server runs, if it runs one.
    relay: Option<hyper_util::client::legacy::Client<hyper_util::client::legacy::connect::HttpConnector, axum::body::Body>>,
}

/// A token may make this many requests at once, and this many a second after that.
const BURST: f64 = 600.0;
const PER_SECOND: f64 = 50.0;
/// How long one event stream stays open before the device opens another (so a dead connection is noticed).
const STREAM_FOR: Duration = Duration::from_secs(5 * 60);
/// How many pairing codes one vault may have waiting, and how many the server keeps in all.
const PAIRS_PER_VAULT: usize = 5;
const PAIRS: usize = 10_000;
/// A sealed vault key is 72 bytes; this leaves room and no more.
const PAIR_BLOB: usize = 256;
/// A sealed invitation is a few hundred bytes (keys, token, the folder's and the sharer's names).
const INVITE_BLOB: usize = 4096;
/// A sealed presence: a name, a colour, a path and a selection.
const PRESENCE_BLOB: usize = 2048;

impl App {
    /// Takes one request from the token's bucket, or says it is empty.
    fn allow(&self, token: &str) -> Result<(), No> {
        if self.own {
            return Ok(());
        }
        self.allow_with(token, BURST, PER_SECOND)
    }

    /// The same with a bucket of its own size: signing in to one account takes 10 tries, then one every 6 seconds.
    fn allow_with(&self, token: &str, burst: f64, per_second: f64) -> Result<(), No> {
        use sha2::Digest;
        let key = sha2::Sha256::digest(token.as_bytes()).to_vec();
        let mut b = self.buckets.lock().unwrap_or_else(PoisonError::into_inner);
        let now = Instant::now();
        if b.len() > 10_000 {
            b.retain(|_, (_, at)| now.duration_since(*at) < Duration::from_secs(60));
        }
        let (left, at) = b.entry(key).or_insert((burst, now));
        *left = (*left + now.duration_since(*at).as_secs_f64() * per_second).min(burst);
        *at = now;
        if *left < 1.0 {
            return Err(No::Slow);
        }
        *left -= 1.0;
        Ok(())
    }
}

impl IntoResponse for No {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            No::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            No::SignIn => (StatusCode::UNAUTHORIZED, "This device isn't signed in to that vault.".to_string()),
            No::Invite => (StatusCode::FORBIDDEN, "This server needs an invite code to make a vault.".to_string()),
            No::Taken => (StatusCode::CONFLICT, "That vault is someone else's.".to_string()),
            No::TooBig(m) => (StatusCode::PAYLOAD_TOO_LARGE, m),
            No::Gone => (StatusCode::NOT_FOUND, "The server has no key for that pairing code: it was used, it's over ten minutes old, or it has a typo. Show a new code.".to_string()),
            No::Missing(m) => (StatusCode::NOT_FOUND, m),
            No::ReadOnly => (StatusCode::FORBIDDEN, "You can read this shared folder but not change it.".to_string()),
            No::NotOwner => (StatusCode::FORBIDDEN, "Only the person who shared this folder can do that.".to_string()),
            No::Password => (StatusCode::UNAUTHORIZED, "That email and password don't match an account in this team.".to_string()),
            No::Moved => (StatusCode::GONE, mobius_sync::remote::MOVED.to_string()),
            No::Slow => (StatusCode::TOO_MANY_REQUESTS, "Too many requests from this device. Mobius tries again in a moment.".to_string()),
            No::Broken(m) => {
                eprintln!("mobius-server: {m}");
                (StatusCode::INTERNAL_SERVER_ERROR, "The server couldn't do that.".to_string())
            }
        };
        (status, Json(ErrorAnswer { error })).into_response()
    }
}

type Answer<T> = Result<Json<T>, No>;

fn ids(vault: &str, doc: Option<&str>) -> Result<(), No> {
    if is_id(vault) && doc.is_none_or(is_id) { Ok(()) } else { Err(No::BadRequest("Not a vault or document id.".into())) }
}

fn token(headers: &HeaderMap) -> Result<&str, No> {
    headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).ok_or(No::SignIn)
}

/// Runs store work off the async threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, No> + Send + 'static) -> Result<T, No> {
    tokio::task::spawn_blocking(f).await.map_err(|e| No::Broken(e.to_string()))?
}

async fn join(State(app): State<Arc<App>>, Json(body): Json<CreateVault>) -> Answer<serde_json::Value> {
    ids(&body.vault, None)?;
    if body.token.len() < 32 {
        return Err(No::BadRequest("That token is too short.".into()));
    }
    let invited = match &app.config.invite {
        None => true,
        Some(code) => body.invite.as_deref().is_some_and(|c| c.len() == code.len() && c.bytes().zip(code.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0),
    };
    blocking(move || {
        // Someone signed in to a team here makes their vault with their device token in place of the invite code.
        let invited = invited || body.invite.as_deref().is_some_and(|t| app.store.any_device(t));
        app.store.join(&body.vault, &body.token, invited)
    })
    .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize)]
struct After {
    #[serde(default)]
    after: u64,
}

async fn changes(State(app): State<Arc<App>>, Path(vault): Path<String>, Query(q): Query<After>, headers: HeaderMap) -> Answer<ChangesAnswer> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let (rows, more) = blocking(move || {
        app.store.signed_in(&vault, &t)?;
        app.store.changes(&vault, q.after)
    })
    .await?;
    let changes = rows.into_iter().map(|c| WireChange { seq: c.seq, doc: c.doc, kind: c.kind, blob: B64.encode(c.blob) }).collect();
    Ok(Json(ChangesAnswer { changes, more }))
}

async fn push(State(app): State<Arc<App>>, Path((vault, doc)): Path<(String, String)>, headers: HeaderMap, Json(body): Json<PushBody>) -> Answer<PushAnswer> {
    ids(&vault, Some(&doc))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blobs = body.blobs.iter().map(|b| B64.decode(b)).collect::<Result<Vec<_>, _>>().map_err(|_| No::BadRequest("A change isn't base64.".into()))?;
    if blobs.is_empty() || blobs.iter().any(Vec::is_empty) {
        return Err(No::BadRequest("No changes to add.".into()));
    }
    let news = app.news.clone();
    let seqs = blocking(move || {
        app.store.may_write(&vault, &t)?;
        let seqs = app.store.push(&vault, &doc, &blobs)?;
        if let Some(last) = seqs.last() {
            let _ = news.send((vault, News::Seq(*last)));
        }
        Ok(seqs)
    })
    .await?;
    Ok(Json(PushAnswer { seqs }))
}

async fn snapshot(
    State(app): State<Arc<App>>,
    Path((vault, doc)): Path<(String, String)>,
    headers: HeaderMap,
    Json(body): Json<SnapshotBody>,
) -> Answer<SnapshotAnswer> {
    ids(&vault, Some(&doc))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("The snapshot isn't base64.".into()))?;
    let news = app.news.clone();
    let seq = blocking(move || {
        app.store.may_write(&vault, &t)?;
        let seq = app.store.snapshot(&vault, &doc, body.through, &blob)?;
        let _ = news.send((vault, News::Seq(seq)));
        Ok(seq)
    })
    .await?;
    Ok(Json(SnapshotAnswer { seq }))
}

/// The vault's news as server-sent events: `event: seq`, `data: <n>` for each new change, and `event: presence`,
/// `data: <base64>` for each sealed presence a member sent. The stream ends after a few
/// minutes, and the device opens another.
async fn events(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap) -> Result<Sse<impl futures_util::Stream<Item = Result<Event, Infallible>>>, No> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let rx = app.news.subscribe();
    let app2 = app.clone();
    let v = vault.clone();
    blocking(move || app2.store.signed_in(&v, &t)).await?;
    let end = tokio::time::Instant::now() + STREAM_FOR;
    let stream = futures_util::stream::unfold((rx, vault), move |(mut rx, vault)| async move {
        loop {
            match tokio::time::timeout_at(end, rx.recv()).await {
                Err(_) | Ok(Err(tokio::sync::broadcast::error::RecvError::Closed)) => return None,
                // Missed some: say "something changed" all the same.
                Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => return Some((Ok(Event::default().event("seq").data("0")), (rx, vault))),
                Ok(Ok((v, News::Seq(seq)))) if v == vault => return Some((Ok(Event::default().event("seq").data(seq.to_string())), (rx, vault))),
                Ok(Ok((v, News::Presence(blob)))) if v == vault => return Some((Ok(Event::default().event("presence").data(blob)), (rx, vault))),
                Ok(Ok(_)) => {}
            }
        }
    });
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))))
}

/// Passes a member's sealed presence (their cursor in a document) to everyone listening to the vault. Nothing is
/// kept: a presence not heard now is gone.
async fn presence(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<PairAnswer>) -> Answer<serde_json::Value> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("The presence isn't base64.".into()))?;
    if blob.is_empty() || blob.len() > PRESENCE_BLOB {
        return Err(No::BadRequest("That isn't a sealed presence.".into()));
    }
    let app2 = app.clone();
    let v = vault.clone();
    blocking(move || app2.store.signed_in(&v, &t)).await?;
    let _ = app.news.send((vault, News::Presence(B64.encode(blob))));
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Leaves a pairing code's sealed vault key for the new computer to take.
async fn offer_pair(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<PairBody>) -> Answer<serde_json::Value> {
    ids(&vault, Some(&body.slot))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("The sealed key isn't base64.".into()))?;
    if blob.is_empty() || blob.len() > PAIR_BLOB {
        return Err(No::BadRequest("That isn't a sealed vault key.".into()));
    }
    let app2 = app.clone();
    let v = vault.clone();
    blocking(move || app2.store.owns(&v, &t)).await?;
    let mut pairs = app.pairs.lock().unwrap_or_else(PoisonError::into_inner);
    let now = Instant::now();
    pairs.retain(|_, (_, _, at)| now.duration_since(*at) < Duration::from_secs(CODE_MINUTES * 60));
    if pairs.len() >= PAIRS || pairs.values().filter(|(v, _, _)| *v == vault).count() >= PAIRS_PER_VAULT {
        return Err(No::Slow);
    }
    pairs.insert(body.slot, (vault, blob, now));
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Hands a pairing code's sealed key over once. Needs no token: the new computer has none yet, and the slot is
/// made from 80 random bits only the two computers know.
async fn take_pair(State(app): State<Arc<App>>, Path(slot): Path<String>) -> Answer<PairAnswer> {
    ids(&slot, None)?;
    let mut pairs = app.pairs.lock().unwrap_or_else(PoisonError::into_inner);
    match pairs.remove(&slot) {
        Some((_, blob, at)) if at.elapsed() < Duration::from_secs(CODE_MINUTES * 60) => Ok(Json(PairAnswer { blob: B64.encode(blob) })),
        _ => Err(No::Gone),
    }
}

/// A sealed piece of a big file, sent as it is (not JSON).
async fn put_piece(State(app): State<Arc<App>>, Path((vault, id)): Path<(String, String)>, headers: HeaderMap, body: axum::body::Bytes) -> Answer<serde_json::Value> {
    ids(&vault, Some(&id))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    if body.is_empty() {
        return Err(No::BadRequest("An empty piece.".into()));
    }
    blocking(move || {
        app.store.may_write(&vault, &t)?;
        app.store.put_piece(&vault, &id, &body)
    })
    .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn get_piece(State(app): State<Arc<App>>, Path((vault, id)): Path<(String, String)>, headers: HeaderMap) -> Result<Vec<u8>, No> {
    ids(&vault, Some(&id))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    blocking(move || {
        app.store.signed_in(&vault, &t)?;
        app.store.piece(&vault, &id)
    })
    .await
}

/// Which of these pieces the vault holds, so a device sends only the others.
async fn held_pieces(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<PiecesBody>) -> Answer<PiecesBody> {
    ids(&vault, None)?;
    if body.ids.len() > MAX_ASKED || !body.ids.iter().all(|id| is_id(id)) {
        return Err(No::BadRequest("Not a list of pieces.".into()));
    }
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let held = blocking(move || {
        app.store.may_write(&vault, &t)?;
        app.store.have_pieces(&vault, &body.ids, store::now_secs())
    })
    .await?;
    Ok(Json(PiecesBody { ids: held }))
}

/// A runner asks to do a job: answered with the runner that does it, the first to ask.
async fn claim_job(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<ClaimBody>) -> Answer<ClaimBody> {
    ids(&vault, None)?;
    if !is_id(&body.name) || !is_id(&body.by) {
        return Err(No::BadRequest("Not a job and a runner.".into()));
    }
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let name = body.name.clone();
    let by = blocking(move || {
        app.store.may_write(&vault, &t)?;
        app.store.claim(&vault, &body.name, &body.by, store::now_secs())
    })
    .await?;
    Ok(Json(ClaimBody { name, by }))
}

/// Removes the pieces no document lists any more, as a device that can read the documents says.
async fn sweep_pieces(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<PiecesBody>) -> Answer<SweepAnswer> {
    ids(&vault, None)?;
    if body.ids.len() > MAX_KEPT || !body.ids.iter().all(|id| is_id(id)) {
        return Err(No::BadRequest("Not a list of pieces.".into()));
    }
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let (removed, freed) = blocking(move || {
        app.store.may_write(&vault, &t)?;
        app.store.sweep_pieces(&vault, &body.ids, store::now_secs())
    })
    .await?;
    Ok(Json(SweepAnswer { removed, freed }))
}

/// Keeps a sealed version of a document, noting when and who sent it.
async fn put_version(State(app): State<Arc<App>>, Path((vault, doc)): Path<(String, String)>, headers: HeaderMap, Json(body): Json<VersionBody>) -> Answer<Version> {
    ids(&vault, Some(&doc))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("The version isn't base64.".into()))?;
    if blob.is_empty() {
        return Err(No::BadRequest("An empty version.".into()));
    }
    let v = blocking(move || {
        app.store.may_write(&vault, &t)?;
        let by = app.store.who(&vault, &t)?;
        app.store.put_version(&vault, &doc, &by, &blob, store::now_secs())
    })
    .await?;
    Ok(Json(v))
}

async fn list_versions(State(app): State<Arc<App>>, Path((vault, doc)): Path<(String, String)>, headers: HeaderMap) -> Answer<VersionsAnswer> {
    ids(&vault, Some(&doc))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let versions = blocking(move || {
        app.store.signed_in(&vault, &t)?;
        app.store.versions(&vault, &doc)
    })
    .await?;
    Ok(Json(VersionsAnswer { versions }))
}

async fn get_version(State(app): State<Arc<App>>, Path((vault, doc, n)): Path<(String, String, u64)>, headers: HeaderMap) -> Answer<VersionBody> {
    ids(&vault, Some(&doc))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = blocking(move || {
        app.store.signed_in(&vault, &t)?;
        app.store.version(&vault, &doc, n)
    })
    .await?;
    Ok(Json(VersionBody { blob: B64.encode(blob) }))
}

/// The vault's newest versions across documents: a folder's activity.
#[derive(Deserialize)]
struct Since {
    #[serde(default)]
    since: u64,
}

async fn activity(State(app): State<Arc<App>>, Path(vault): Path<String>, Query(q): Query<Since>, headers: HeaderMap) -> Answer<VersionsAnswer> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let versions = blocking(move || {
        app.store.signed_in(&vault, &t)?;
        app.store.activity(&vault, q.since)
    })
    .await?;
    Ok(Json(VersionsAnswer { versions }))
}

/// Makes a shared folder's space, for a person whose own vault is here.
async fn make_space(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<SpaceBody>) -> Answer<serde_json::Value> {
    ids(&vault, Some(&body.space))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    if body.token.len() < 32 {
        return Err(No::BadRequest("That token is too short.".into()));
    }
    blocking(move || app.store.make_space(&vault, &t, &body.space, &body.token)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Adds a member to a shared folder and keeps their sealed invitation for a week.
async fn invite(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<InviteBody>) -> Answer<serde_json::Value> {
    ids(&vault, Some(&body.slot))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("The invitation isn't base64.".into()))?;
    if blob.is_empty() || blob.len() > INVITE_BLOB {
        return Err(No::BadRequest("That isn't a sealed invitation.".into()));
    }
    let until = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs()) + INVITE_DAYS * 24 * 3600;
    let id = blocking(move || {
        app.store.owns(&vault, &t)?;
        app.store.invite(&vault, &body.slot, &blob, &body.member, body.role, until)
    })
    .await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

/// Hands a share link's invitation over once. Needs no token: the slot is made from 128 random bits only the link
/// carries.
async fn take_invite(State(app): State<Arc<App>>, Path(slot): Path<String>) -> Answer<PairAnswer> {
    ids(&slot, None)?;
    let blob = blocking(move || app.store.take_invite(&slot)).await?;
    Ok(Json(PairAnswer { blob: B64.encode(blob) }))
}

async fn members(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap) -> Answer<MembersAnswer> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let members = blocking(move || {
        app.store.owns(&vault, &t)?;
        app.store.members(&vault)
    })
    .await?;
    Ok(Json(MembersAnswer { members: members.into_iter().map(|(id, role)| Member { id, role }).collect() }))
}

/// Adds a member with no invitation (the owner shares with someone in a team: their grant carries the token).
async fn add_member(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<AddMemberBody>) -> Answer<serde_json::Value> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let id = blocking(move || {
        app.store.owns(&vault, &t)?;
        app.store.add_member(&vault, &body.member, body.role)
    })
    .await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

/// Removes a member (the owner), or with `me`, leaves (a member).
async fn remove_member(State(app): State<Arc<App>>, Path((vault, id)): Path<(String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    blocking(move || {
        if id == "me" {
            app.store.signed_in(&vault, &t)?;
            app.store.leave(&vault, &t)
        } else {
            app.store.owns(&vault, &t)?;
            app.store.remove_member(&vault, &id)
        }
    })
    .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Stops sharing a folder: the space and everything in it go.
async fn delete_space(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap) -> Answer<serde_json::Value> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    blocking(move || {
        app.store.owns(&vault, &t)?;
        app.store.delete_space(&vault)
    })
    .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Change key: the members of the owner's old shared folder join the new one with the tokens they have.
async fn carry_members(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<CarryBody>) -> Answer<serde_json::Value> {
    ids(&vault, Some(&body.from))?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let n = blocking(move || app.store.carry_members(&body.from, &vault, &t)).await?;
    Ok(Json(serde_json::json!({ "ok": true, "members": n })))
}

/// Change key: the old shared folder keeps only where it went, sealed with its old key.
async fn set_moved(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap, Json(body): Json<PairAnswer>) -> Answer<serde_json::Value> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = B64.decode(&body.blob).map_err(|_| No::BadRequest("Not base64.".into()))?;
    let news = app.news.clone();
    blocking(move || {
        app.store.set_moved(&vault, &t, &blob)?;
        // Listening members round at once, and hear that it moved.
        let _ = news.send((vault, News::Seq(0)));
        Ok(())
    })
    .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn moved(State(app): State<Arc<App>>, Path(vault): Path<String>, headers: HeaderMap) -> Answer<PairAnswer> {
    ids(&vault, None)?;
    let t = token(&headers)?.to_string();
    app.allow(&t)?;
    let blob = blocking(move || app.store.moved(&vault, &t)).await?;
    Ok(Json(PairAnswer { blob: B64.encode(blob) }))
}

// ---- Teams and accounts (docs/design/mobius-accounts.md) ------------------------------------------------------------

fn bearer_team(team: &str, headers: &HeaderMap) -> Result<String, No> {
    ids(team, None)?;
    Ok(token(headers)?.to_string())
}

async fn make_team(State(app): State<Arc<App>>, Json(body): Json<TeamBody>) -> Answer<SignedIn> {
    let invited = match &app.config.invite {
        None => true,
        Some(code) => body.invite.as_deref().is_some_and(|c| c.len() == code.len() && c.bytes().zip(code.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0),
    };
    if !invited {
        return Err(No::Invite);
    }
    app.allow_with(&format!("make-team:{}", body.admin.email), 5.0, 0.01)?;
    Ok(Json(blocking(move || app.store.make_team(&body.name, &body.admin, store::now_secs())).await?))
}

#[derive(Deserialize)]
struct EmailQuery {
    email: String,
}

async fn team_salt(State(app): State<Arc<App>>, Path(team): Path<String>, Query(q): Query<EmailQuery>) -> Answer<SaltAnswer> {
    ids(&team, None)?;
    app.allow_with(&format!("salt:{team}:{}", q.email), 30.0, 0.5)?;
    Ok(Json(SaltAnswer { salt: blocking(move || app.store.salt(&team, &q.email)).await? }))
}

async fn team_sign_in(State(app): State<Arc<App>>, Path(team): Path<String>, Json(body): Json<SignInBody>) -> Answer<SignedIn> {
    ids(&team, None)?;
    app.allow_with(&format!("sign-in:{team}:{}", body.email.to_lowercase()), 10.0, 1.0 / 6.0)?;
    Ok(Json(blocking(move || app.store.sign_in(&team, &body.email, &body.auth, &body.device, store::now_secs())).await?))
}

async fn team_join(State(app): State<Arc<App>>, Path(team): Path<String>, Json(body): Json<JoinBody>) -> Answer<SignedIn> {
    ids(&team, None)?;
    app.allow_with(&format!("join:{team}"), 20.0, 0.2)?;
    Ok(Json(blocking(move || app.store.join_team(&team, &body.code, &body.account, store::now_secs())).await?))
}

async fn team_invite(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<InviteAsk>) -> Answer<InviteCode> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let code = blocking(move || app.store.team_invite(&team, &t, &body.role, store::now_secs())).await?;
    Ok(Json(InviteCode { code, days: TEAM_INVITE_DAYS }))
}

async fn team_people(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap) -> Answer<PeopleAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    Ok(Json(PeopleAnswer { people: blocking(move || app.store.people(&team, &t)).await? }))
}

async fn team_remove(State(app): State<Arc<App>>, Path((team, id)): Path<(String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let a = app.clone();
    blocking(move || a.store.remove_person(&team, &t, &id)).await?;
    // Their chat sign-ins are checked again at their next request, and turned away.
    if let Some(link) = &app.chat {
        link.forget();
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_role(State(app): State<Arc<App>>, Path((team, id)): Path<(String, String)>, headers: HeaderMap, Json(body): Json<InviteAsk>) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.set_role(&team, &t, &id, &body.role)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_devices(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap) -> Answer<DevicesAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    Ok(Json(DevicesAnswer { devices: blocking(move || app.store.devices(&team, &t)).await? }))
}

async fn team_sign_out(State(app): State<Arc<App>>, Path((team, id)): Path<(String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.sign_out(&team, &t, &id)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_key(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<KeyBody>) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.set_key(&team, &t, &body.public)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

/// Leaves a folder's grant for someone in the team: its key sealed to theirs.
async fn team_grant(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<GrantBody>) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    let hexed = |s: &str| (1..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit());
    if !is_id(&body.space) || !hexed(&body.member) || !hexed(&body.to) {
        return Err(No::BadRequest("Not a folder, member or person id.".into()));
    }
    app.allow(&t)?;
    let id = blocking(move || app.store.grant(&team, &t, &body, store::now_secs())).await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

async fn team_grants(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap) -> Answer<GrantsAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    Ok(Json(GrantsAnswer { grants: blocking(move || app.store.grants(&team, &t)).await? }))
}

async fn team_groups(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap) -> Answer<GroupsAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    Ok(Json(GroupsAnswer { groups: blocking(move || app.store.groups(&team, &t)).await? }))
}

async fn team_make_group(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<GroupBody>) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let id = blocking(move || app.store.make_group(&team, &t, &body.name, store::now_secs())).await?;
    Ok(Json(serde_json::json!({ "id": id })))
}

async fn team_delete_group(State(app): State<Arc<App>>, Path((team, id)): Path<(String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.delete_group(&team, &t, &id)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_group_add(State(app): State<Arc<App>>, Path((team, id, person)): Path<(String, String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.set_in_group(&team, &t, &id, &person, true)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_group_remove(State(app): State<Arc<App>>, Path((team, id, person)): Path<(String, String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.set_in_group(&team, &t, &id, &person, false)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn team_space(State(app): State<Arc<App>>, Path((team, kind)): Path<(String, String)>, headers: HeaderMap) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let space = blocking(move || app.store.team_space(&team, &t, &kind)).await?;
    Ok(Json(serde_json::json!({ "space": space })))
}

async fn set_team_space(State(app): State<Arc<App>>, Path((team, kind)): Path<(String, String)>, headers: HeaderMap, Json(body): Json<SpaceRecord>) -> Answer<serde_json::Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    blocking(move || app.store.set_team_space(&team, &t, &kind, &body.space)).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize)]
struct SpaceRecord {
    space: String,
}

async fn hello() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "mobius": "server", "api": 1 }))
}

/// The server's routes over a store.
pub fn router(store: Store, config: Config) -> Router {
    routes(store, config, false)
}

fn routes(store: Store, config: Config, own: bool) -> Router {
    let (news, _) = tokio::sync::broadcast::channel(1024);
    let chat = config.chat.clone().map(chat::Link::new);
    let relay = config.calls.as_ref().and_then(|c| c.here.as_ref()).map(|_| hyper_util::client::legacy::Client::builder(hyper_util::rt::TokioExecutor::new()).build_http());
    let app = Arc::new(App { store, config, own, news, buckets: Mutex::new(HashMap::new()), pairs: Mutex::new(HashMap::new()), chat, relay });
    Router::new()
        .route("/v1", get(hello))
        .route("/v1/vaults", post(join))
        .route("/v1/vaults/{vault}/changes", get(changes))
        .route("/v1/vaults/{vault}/events", get(events))
        .route("/v1/vaults/{vault}/presence", post(presence))
        .route("/v1/vaults/{vault}/pair", post(offer_pair))
        .route("/v1/vaults/{vault}/chunks/{id}", put(put_piece).get(get_piece))
        .route("/v1/vaults/{vault}/held", post(held_pieces))
        .route("/v1/vaults/{vault}/sweep", post(sweep_pieces))
        .route("/v1/vaults/{vault}/claims", post(claim_job))
        .route("/v1/pair/{slot}", get(take_pair))
        .route("/v1/vaults/{vault}", delete(delete_space))
        .route("/v1/vaults/{vault}/spaces", post(make_space))
        .route("/v1/vaults/{vault}/invites", post(invite))
        .route("/v1/vaults/{vault}/members", get(members).post(add_member))
        .route("/v1/vaults/{vault}/members/{id}", delete(remove_member))
        .route("/v1/vaults/{vault}/carry", post(carry_members))
        .route("/v1/vaults/{vault}/moved", put(set_moved).get(moved))
        .route("/v1/invites/{slot}", get(take_invite))
        .route("/v1/teams", post(make_team))
        .route("/v1/teams/{team}/salt", get(team_salt))
        .route("/v1/teams/{team}/sign-in", post(team_sign_in))
        .route("/v1/teams/{team}/accounts", post(team_join))
        .route("/v1/teams/{team}/invites", post(team_invite))
        .route("/v1/teams/{team}/people", get(team_people))
        .route("/v1/teams/{team}/people/{id}", delete(team_remove))
        .route("/v1/teams/{team}/people/{id}/role", put(team_role))
        .route("/v1/teams/{team}/devices", get(team_devices))
        .route("/v1/teams/{team}/key", put(team_key))
        .route("/v1/teams/{team}/groups", get(team_groups).post(team_make_group))
        .route("/v1/teams/{team}/groups/{id}", delete(team_delete_group))
        .route("/v1/teams/{team}/groups/{id}/members/{person}", put(team_group_add).delete(team_group_remove))
        .route("/v1/teams/{team}/grants", get(team_grants).post(team_grant))
        .route("/v1/teams/{team}/spaces/{kind}", get(team_space).put(set_team_space))
        .route("/v1/teams/{team}/chat", get(chat::chat).put(chat::set_chat))
        .route("/v1/teams/{team}/chat/account", post(chat::chat_account))
        .route("/v1/teams/{team}/chat/runner", post(chat::runner_chat))
        .route("/v1/teams/{team}/calls", post(calls::call_pass))
        .route("/_matrix/{*rest}", axum::routing::any(chat::pass))
        .route("/livekit", axum::routing::any(calls::relay))
        .route("/livekit/", axum::routing::any(calls::relay))
        .route("/livekit/{*rest}", axum::routing::any(calls::relay))
        .route("/v1/teams/{team}/devices/{id}", delete(team_sign_out))
        .route("/v1/vaults/{vault}/docs/{doc}", post(push))
        .route("/v1/vaults/{vault}/docs/{doc}/snapshot", put(snapshot))
        .route("/v1/vaults/{vault}/docs/{doc}/versions", post(put_version).get(list_versions))
        .route("/v1/vaults/{vault}/docs/{doc}/versions/{n}", get(get_version))
        .route("/v1/vaults/{vault}/versions", get(activity))
        // Base64 makes a blob a third bigger; a push may carry several.
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(app)
}

/// Serves on a listener (plain TCP, or `tls::listen` for built-in HTTPS) until the process is stopped.
pub async fn serve<L>(listener: L, store: Store, config: Config) -> std::io::Result<()>
where
    L: axum::serve::Listener<Addr = std::net::SocketAddr>,
{
    axum::serve(listener, router(store, config)).with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
}

/// Starts a server on its own thread, listening on `listen` (port 0 picks a free one), and answers where. With
/// `certs` it speaks HTTPS. For tests and, later, for Mobius running the server for the household from the app.
pub fn start_in_background(listen: &str, store: Store, config: Config) -> std::io::Result<std::net::SocketAddr> {
    start_with(listen, None, store, config)
}

pub fn start_in_background_tls(listen: &str, certs: Arc<tls::Certs>, store: Store, config: Config) -> std::io::Result<std::net::SocketAddr> {
    start_with(listen, Some(certs), store, config)
}

fn start_with(listen: &str, certs: Option<Arc<tls::Certs>>, store: Store, config: Config) -> std::io::Result<std::net::SocketAddr> {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build()?;
    let listener = rt.block_on(tokio::net::TcpListener::bind(listen))?;
    let addr = listener.local_addr()?;
    let app = router(store, config);
    match certs {
        None => {
            std::thread::Builder::new().name("mobius-server".into()).spawn(move || {
                rt.block_on(async move {
                    let _ = axum::serve(listener, app).await;
                });
            })?;
        }
        Some(c) => {
            let listener = rt.block_on(async { tls::listen(listener, c) })?;
            std::thread::Builder::new().name("mobius-server".into()).spawn(move || {
                rt.block_on(async move {
                    let _ = axum::serve(listener, app).await;
                });
            })?;
        }
    }
    Ok(addr)
}

/// A server running inside Mobius (docs/design/one-switch.md), for this computer only: the other computers reach it
/// through `mobius-computers`. It stops when this is dropped.
#[derive(Debug)]
pub struct Running {
    pub addr: std::net::SocketAddr,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    thread: Option<std::thread::JoinHandle<()>>,
}

/// Starts a server on this computer's own address, on a free port.
pub fn run_here(store: Store, config: Config) -> std::io::Result<Running> {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("mobius-server").enable_all().build()?;
    let listener = rt.block_on(tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)))?;
    let addr = listener.local_addr()?;
    let app = routes(store, config, true);
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let thread = std::thread::Builder::new().name("mobius-server".into()).spawn(move || {
        rt.block_on(async move {
            // Devices keep a line open for news, so waiting for every connection to end would take minutes.
            tokio::select! {
                _ = async { axum::serve(listener, app).await } => {}
                _ = stopped => {}
            }
        });
        rt.shutdown_timeout(std::time::Duration::from_secs(2));
    })?;
    Ok(Running { addr, stop: Some(stop), thread: Some(thread) })
}

impl Drop for Running {
    fn drop(&mut self) {
        if let Some(s) = self.stop.take() {
            let _ = s.send(());
        }
        // The database file is closed once the thread ends, so whoever dropped this may delete it.
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}
