//! Calls in team chat (docs/design/mobius-team-chat.md, step C3). Calls run on a LiveKit server (Apache-2.0) the team
//! runs beside this one. This server holds LiveKit's API secret and hands a signed-in team person a pass for one call,
//! good for ten minutes: a JWT signed with HMAC-SHA256, as LiveKit takes. No device ever holds the secret.
//!
//! A call's name on LiveKit is made from the team and the chat room, so LiveKit never learns a room id. Anyone in the
//! team may join a call by name; what is said in it is encrypted end to end with a key shared only in the room's
//! encrypted chat, so being in the team without being in the room gets nothing but noise.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64URL;
use hmac::{Hmac, KeyInit, Mac};
use mobius_sync::chat::{CallAnswer, CallBody};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::store::No;
use crate::{Answer, App, bearer_team, blocking};

/// The LiveKit server beside this one.
#[derive(Clone)]
pub struct Calls {
    /// Its address as devices reach it (`wss://calls.example.com`).
    pub url: String,
    pub key: String,
    pub secret: String,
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
    Ok(Json(CallAnswer { url: calls.url, token, call }))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_pass_is_signed_with_the_secret_and_names_one_call() {
        let calls = Calls { url: "wss://calls.test".into(), key: "APIkey".into(), secret: "s".repeat(32) };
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
