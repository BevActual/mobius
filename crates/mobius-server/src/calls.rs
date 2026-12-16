//! Calls in team chat (docs/design/mobius-team-chat.md, step C3). Calls run on a LiveKit server (Apache-2.0) the team
//! runs beside this one. This server holds LiveKit's API secret and hands a signed-in team person a pass for one call,
//! good for ten minutes: a JWT signed with HMAC-SHA256, as LiveKit takes. No device ever holds the secret.
//!
//! A call's name on LiveKit is made from the team and the chat room, so LiveKit never learns a room id. Anyone in the
//! team may join a call by name; what is said in it is encrypted end to end with a key shared only in the room's
//! encrypted chat, so being in the team without being in the room gets nothing but noise.

use std::sync::Arc;

use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64URL;
use hmac::{Hmac, KeyInit, Mac};
use mobius_sync::chat::{CallAnswer, CallBody};
use hyper_util::rt::TokioIo;
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::store::No;
use crate::{Answer, App, bearer_team, blocking};

/// The LiveKit server for calls: one beside this server, or one it runs itself (`--calls-built-in`).
#[derive(Clone)]
pub struct Calls {
    /// Its address as devices reach it (`wss://calls.example.com`). Empty when this server runs it: devices then reach
    /// it through this server's own address, at `/livekit`.
    pub url: String,
    pub key: String,
    pub secret: String,
    /// Where this server reaches the LiveKit it runs (`http://127.0.0.1:…`), which `/livekit` passes through to.
    pub here: Option<String>,
    /// Whether this server speaks HTTPS itself, so devices use `wss://` for `/livekit` (behind a reverse proxy the
    /// proxy's `X-Forwarded-Proto` says).
    pub tls: bool,
}

impl Calls {
    /// The LiveKit server beside this one, at `url`.
    pub fn beside(url: String, key: String, secret: String) -> Calls {
        Calls { url, key, secret, here: None, tls: false }
    }

    /// The address devices reach LiveKit at, for a request that came in with `headers`.
    fn url_for(&self, headers: &HeaderMap) -> Result<String, No> {
        if self.here.is_none() {
            return Ok(self.url.clone());
        }
        let text = |h: &str| headers.get(h).and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(str::trim).filter(|v| !v.is_empty());
        let host = text("x-forwarded-host").or_else(|| text("host")).ok_or_else(|| No::BadRequest("The request didn't say which address it was sent to.".into()))?;
        if host.chars().any(|c| !(c.is_ascii_alphanumeric() || ".-:[]".contains(c))) {
            return Err(No::BadRequest("Not a host name.".into()));
        }
        let secure = self.tls || text("x-forwarded-proto").is_some_and(|p| p.eq_ignore_ascii_case("https"));
        Ok(format!("{}://{host}/livekit", if secure { "wss" } else { "ws" }))
    }
}

impl std::fmt::Debug for Calls {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Calls({})", self.url)
    }
}

/// How long a pass lasts: long enough to join, and a device asks again to rejoin.
const PASS_SECS: u64 = 10 * 60;

/// A call's name on LiveKit for a team's chat room.
pub fn call_name(team: &str, room: &str) -> String {
    let h = Sha256::digest(format!("mobius call\0{team}\0{room}").as_bytes());
    format!("t{}", h.iter().take(16).map(|b| format!("{b:02x}")).collect::<String>())
}

/// A LiveKit pass: `identity` may join `call` and speak, show video and share their screen there, until `now + PASS_SECS`.
pub fn pass(calls: &Calls, call: &str, identity: &str, name: &str, now: u64) -> Result<String, No> {
    let head = B64URL.encode(json!({ "alg": "HS256", "typ": "JWT" }).to_string());
    let claims = json!({
        "iss": calls.key,
        "sub": identity,
        "name": name,
        "nbf": now.saturating_sub(10),
        "exp": now + PASS_SECS,
        "video": { "room": call, "roomJoin": true, "canPublish": true, "canSubscribe": true, "canPublishData": true },
    });
    let body = B64URL.encode(claims.to_string());
    let mut mac = Hmac::<Sha256>::new_from_slice(calls.secret.as_bytes()).map_err(|e| No::Broken(e.to_string()))?;
    mac.update(format!("{head}.{body}").as_bytes());
    Ok(format!("{head}.{body}.{}", B64URL.encode(mac.finalize().into_bytes())))
}

/// `POST /v1/teams/{team}/calls`: a pass for the call in a chat room.
pub(crate) async fn call_pass(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<CallBody>) -> Answer<CallAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let calls = app.config.calls.clone().ok_or_else(|| No::Missing("This Mobius server has no calls. Its owner starts it with --livekit.".into()))?;
    let room = body.room;
    if room.len() > 255 || !room.starts_with('!') || !room.contains(':') || room.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(No::BadRequest("Not a chat room.".into()));
    }
    let (a, tm) = (app.clone(), team.clone());
    let (account, name) = blocking(move || a.store.call_who(&tm, &t)).await?;
    let call = call_name(&team, &room);
    let token = pass(&calls, &call, &account, &name, crate::store::now_secs())?;
    Ok(Json(CallAnswer { url: calls.url_for(&headers)?, token, call }))
}

/// `/livekit/*`: LiveKit's signalling (a WebSocket) and its HTTP checks, passed through to the LiveKit this server runs,
/// so a team needs one address and one certificate. LiveKit checks each pass itself.
pub(crate) async fn relay(State(app): State<Arc<App>>, mut req: Request) -> Response {
    let (Some(calls), Some(relay)) = (app.config.calls.as_ref(), app.relay.as_ref()) else {
        return (StatusCode::NOT_FOUND, "This Mobius server doesn't run calls itself.").into_response();
    };
    let Some(here) = calls.here.as_deref() else { return (StatusCode::NOT_FOUND, "This Mobius server doesn't run calls itself.").into_response() };
    let path = req.uri().path_and_query().map_or("/", |p| p.as_str());
    let rest = path.strip_prefix("/livekit").unwrap_or(path);
    let rest = if rest.starts_with('/') { rest.to_string() } else { format!("/{rest}") };
    let upgrade = req.headers().get(header::UPGRADE).cloned();
    let mut out = axum::http::Request::builder().method(req.method().clone()).uri(format!("{here}{rest}"));
    for (k, v) in req.headers() {
        if k != header::HOST && (upgrade.is_some() || !hop(k)) {
            out = out.header(k, v);
        }
    }
    let client_side = upgrade.is_some().then(|| hyper::upgrade::on(&mut req));
    let body = if upgrade.is_some() { Body::empty() } else { req.into_body() };
    let Ok(out) = out.body(body) else { return (StatusCode::BAD_REQUEST, "Not a request.").into_response() };
    let mut answer = match relay.request(out).await {
        Ok(r) => r,
        Err(_) => return (StatusCode::BAD_GATEWAY, "The calls server didn't answer.").into_response(),
    };
    if answer.status() == StatusCode::SWITCHING_PROTOCOLS
        && let Some(client_side) = client_side
    {
        let server_side = hyper::upgrade::on(&mut answer);
        tokio::spawn(async move {
            if let (Ok(a), Ok(b)) = (client_side.await, server_side.await) {
                let (mut a, mut b) = (TokioIo::new(a), TokioIo::new(b));
                let _ = tokio::io::copy_bidirectional(&mut a, &mut b).await;
            }
        });
        let (parts, _) = answer.into_parts();
        return Response::from_parts(parts, Body::empty());
    }
    let (mut parts, body) = answer.into_parts();
    let hops: Vec<_> = parts.headers.keys().filter(|k| hop(k)).cloned().collect();
    for k in hops {
        parts.headers.remove(k);
    }
    Response::from_parts(parts, Body::new(body))
}

/// Headers that belong to one connection, not passed along.
fn hop(name: &header::HeaderName) -> bool {
    matches!(name.as_str(), "connection" | "keep-alive" | "proxy-authenticate" | "proxy-authorization" | "te" | "trailer" | "transfer-encoding" | "upgrade")
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_pass_is_signed_with_the_secret_and_names_one_call() {
        let calls = Calls::beside("wss://calls.test".into(), "APIkey".into(), "s".repeat(32));
        let t = pass(&calls, "tabc", "acct", "Ann", 1_000).unwrap();
        let parts: Vec<&str> = t.split('.').collect();
        assert_eq!(parts.len(), 3);
        let claims: serde_json::Value = serde_json::from_slice(&B64URL.decode(parts[1]).unwrap()).unwrap();
        assert_eq!((claims["iss"].as_str(), claims["sub"].as_str(), claims["exp"].as_u64()), (Some("APIkey"), Some("acct"), Some(1_000 + PASS_SECS)));
        assert_eq!(claims["video"]["room"], "tabc");
        let mut mac = Hmac::<Sha256>::new_from_slice(calls.secret.as_bytes()).unwrap();
        mac.update(format!("{}.{}", parts[0], parts[1]).as_bytes());
        mac.verify_slice(&B64URL.decode(parts[2]).unwrap()).unwrap();
        assert_ne!(call_name("team1", "!a:x"), call_name("team2", "!a:x"), "the same room id in two teams is two calls");
        assert_eq!(call_name("team1", "!a:x").len(), 33);
    }
}
