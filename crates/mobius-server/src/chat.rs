//! Team chat (docs/design/mobius-team-chat.md, step C1). The chat is Matrix, on a homeserver the team runs beside this
//! server (Tuwunel, Apache-2.0, on 127.0.0.1 with federation off). This server:
//!
//! - makes each team person's chat account with the homeserver's registration token, which never leaves it;
//! - keeps which account is whose and the team's space;
//! - passes `/_matrix/client` and `/_matrix/media` through to the homeserver, so people use one address and one
//!   certificate, and lets through only people still in a team: a removed person's devices are turned away at once.

use std::collections::HashMap;
use std::sync::{Arc, PoisonError};
use std::time::{Duration, Instant};

use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use http_body_util::BodyExt;
use hyper_util::client::legacy::Client;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::rt::TokioExecutor;
use mobius_sync::chat::{AccountBody, ChatAccount, ChatAnswer, SpaceBody, localpart};
use serde_json::{Value, json};

use crate::store::No;
use crate::{Answer, App, bearer_team, blocking};

/// The homeserver beside this server.
#[derive(Clone)]
pub struct Chat {
    /// Where it answers, as this server reaches it (`http://127.0.0.1:6167`).
    pub url: String,
    /// Its registration token.
    pub token: String,
}

impl std::fmt::Debug for Chat {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Chat({})", self.url)
    }
}

/// How long a chat sign-in is trusted before the homeserver is asked again who it is.
const KNOWN_FOR: Duration = Duration::from_secs(5 * 60);
/// The largest sign-in request passed through (it is read to see who is signing in).
const MAX_LOGIN: usize = 64 * 1024;

pub(crate) struct Link {
    pub chat: Chat,
    client: Client<HttpConnector, Body>,
    /// Chat sign-ins already seen, by their SHA-256: whose they are, and when that was found.
    known: std::sync::Mutex<HashMap<Vec<u8>, (String, Instant)>>,
}

impl Link {
    pub fn new(chat: Chat) -> Link {
        Link { chat: Chat { url: chat.url.trim_end_matches('/').to_string(), ..chat }, client: Client::builder(TokioExecutor::new()).build_http(), known: std::sync::Mutex::new(HashMap::new()) }
    }

    /// Forgets every chat sign-in seen, so the next request of each is checked again (someone left a team).
    pub fn forget(&self) {
        self.known.lock().unwrap_or_else(PoisonError::into_inner).clear();
    }

    async fn call(&self, method: Method, path: &str, auth: Option<&str>, body: Option<&Value>) -> Result<(StatusCode, Value), No> {
        let mut req = axum::http::Request::builder().method(method).uri(format!("{}{path}", self.chat.url));
        if let Some(a) = auth {
            req = req.header(header::AUTHORIZATION, format!("Bearer {a}"));
        }
        let body = match body {
            Some(b) => {
                req = req.header(header::CONTENT_TYPE, "application/json");
                Body::from(b.to_string())
            }
            None => Body::empty(),
        };
        let r = self.client.request(req.body(body).map_err(|e| No::Broken(e.to_string()))?).await.map_err(|_| unreachable_chat())?;
        let status = r.status();
        let bytes = http_body_util::Limited::new(r.into_body(), 1 << 20).collect().await.map_err(|_| unreachable_chat())?.to_bytes();
        Ok((status, serde_json::from_slice(&bytes).unwrap_or(Value::Null)))
    }

    /// Makes the chat account `name` with the registration token, in Matrix's two steps. If it is there already (its
    /// record here was lost), signing in with the same password proves it is this person's.
    async fn register(&self, name: &str, password: &str) -> Result<String, No> {
        let mut body = json!({ "username": name, "password": password, "inhibit_login": true, "initial_device_display_name": "Mobius server" });
        let (status, answer) = self.call(Method::POST, "/_matrix/client/v3/register", None, Some(&body)).await?;
        let (status, answer) = if status == StatusCode::UNAUTHORIZED {
            body["auth"] = json!({ "type": "m.login.registration_token", "token": self.chat.token, "session": answer["session"] });
            self.call(Method::POST, "/_matrix/client/v3/register", None, Some(&body)).await?
        } else {
            (status, answer)
        };
        if status.is_success() {
            return answer["user_id"].as_str().map(str::to_string).ok_or_else(|| No::Broken("The chat server didn't say which account it made.".into()));
        }
        if answer["errcode"] == "M_USER_IN_USE" {
            let login = json!({ "type": "m.login.password", "identifier": { "type": "m.id.user", "user": name }, "password": password, "initial_device_display_name": "Mobius server" });
            let (status, answer) = self.call(Method::POST, "/_matrix/client/v3/login", None, Some(&login)).await?;
            if let (true, Some(user), Some(token)) = (status.is_success(), answer["user_id"].as_str(), answer["access_token"].as_str()) {
                let _ = self.call(Method::POST, "/_matrix/client/v3/logout", Some(token), Some(&json!({}))).await;
                return Ok(user.to_string());
            }
            return Err(No::BadRequest("This person's chat account is there already, with another password.".into()));
        }
        Err(No::Broken(format!("The chat server refused the account ({} {}).", status.as_u16(), answer["errcode"].as_str().unwrap_or(""))))
    }

    /// Who a chat sign-in is, as the homeserver says (and remembered for a while).
    async fn whose(&self, token: &str) -> Result<Option<String>, No> {
        use sha2::Digest;
        let key = sha2::Sha256::digest(token.as_bytes()).to_vec();
        {
            let known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some((user, at)) = known.get(&key)
                && at.elapsed() < KNOWN_FOR
            {
                return Ok(Some(user.clone()));
            }
        }
        let (status, answer) = self.call(Method::GET, "/_matrix/client/v3/account/whoami", Some(token), None).await?;
        let Some(user) = answer["user_id"].as_str().filter(|_| status.is_success()) else { return Ok(None) };
        let mut known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        if known.len() > 10_000 {
            known.retain(|_, (_, at)| at.elapsed() < KNOWN_FOR);
        }
        known.insert(key, (user.to_string(), Instant::now()));
        Ok(Some(user.to_string()))
    }
}

fn unreachable_chat() -> No {
    No::Broken("The chat server beside this Mobius server didn't answer.".into())
}

fn link(app: &App) -> Result<&Link, No> {
    app.chat.as_ref().ok_or_else(|| No::Missing("This Mobius server has no chat. Its owner starts it with --chat.".into()))
}

/// `POST /v1/teams/{team}/chat/account`: this person's chat account, made the first time.
pub(crate) async fn chat_account(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<AccountBody>) -> Answer<ChatAccount> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let link = link(&app)?;
    if body.password.len() < 32 || body.password.len() > 256 {
        return Err(No::BadRequest("Not a chat password.".into()));
    }
    let (a, tm) = (app.clone(), team.clone());
    let (account, user) = blocking(move || a.store.chat_who(&tm, &t)).await?;
    if let Some(user) = user {
        return Ok(Json(ChatAccount { user }));
    }
    let user = link.register(&localpart(&account), &body.password).await?;
    let (a, u) = (app.clone(), user.clone());
    blocking(move || a.store.set_chat_account(&team, &account, &u)).await?;
    Ok(Json(ChatAccount { user }))
}

/// `POST /v1/teams/{team}/chat/runner`: makes the asker's runner's chat account (R2), or answers it.
pub(crate) async fn runner_chat(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<AccountBody>) -> Answer<ChatAccount> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    let link = link(&app)?;
    if body.password.len() < 32 || body.password.len() > 256 {
        return Err(No::BadRequest("Not a chat password.".into()));
    }
    let (a, tm) = (app.clone(), team.clone());
    let (account, user) = blocking(move || a.store.runner_chat_who(&tm, &t)).await?;
    if let Some(user) = user {
        return Ok(Json(ChatAccount { user }));
    }
    let user = link.register(&mobius_sync::chat::runner_localpart(&account), &body.password).await?;
    let (a, u) = (app.clone(), user.clone());
    blocking(move || a.store.set_runner_chat(&team, &account, &u)).await?;
    Ok(Json(ChatAccount { user }))
}

/// `GET /v1/teams/{team}/chat`: the team's space and who is who.
pub(crate) async fn chat(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap) -> Answer<ChatAnswer> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    link(&app)?;
    Ok(Json(blocking(move || app.store.chat(&team, &t)).await?))
}

/// `PUT /v1/teams/{team}/chat`: records the team's space (admins).
pub(crate) async fn set_chat(State(app): State<Arc<App>>, Path(team): Path<String>, headers: HeaderMap, Json(body): Json<SpaceBody>) -> Answer<Value> {
    let t = bearer_team(&team, &headers)?;
    app.allow(&t)?;
    link(&app)?;
    blocking(move || app.store.set_chat_space(&team, &t, &body.space)).await?;
    Ok(Json(json!({ "ok": true })))
}

/// A Matrix-shaped refusal, as Matrix clients expect.
fn refuse(status: StatusCode, errcode: &str, error: &str) -> Response {
    (status, Json(json!({ "errcode": errcode, "error": error }))).into_response()
}

/// The sign-in a Matrix request carries: its bearer header or `access_token` in its query.
fn matrix_token(req: &Request) -> Option<String> {
    if let Some(t) = req.headers().get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")) {
        return Some(t.to_string());
    }
    req.uri().query()?.split('&').find_map(|kv| kv.strip_prefix("access_token=")).map(str::to_string)
}

/// The account a password sign-in names, as its name on the homeserver.
fn login_name(body: &Value) -> Option<String> {
    if body["type"] != "m.login.password" {
        return None;
    }
    let user = body["identifier"]["user"].as_str().or_else(|| body["user"].as_str())?;
    let name = user.strip_prefix('@').map_or(user, |u| u.split(':').next().unwrap_or(""));
    (!name.is_empty() && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())).then(|| name.to_string())
}

/// Headers that belong to one hop only.
fn hop(name: &header::HeaderName) -> bool {
    matches!(name.as_str(), "connection" | "keep-alive" | "proxy-authenticate" | "proxy-authorization" | "te" | "trailer" | "transfer-encoding" | "upgrade" | "host")
}

/// `/_matrix/*`: passed through to the homeserver for people in a team here, and refused for everyone else.
pub(crate) async fn pass(State(app): State<Arc<App>>, req: Request) -> Response {
    let Some(link) = app.chat.as_ref() else { return refuse(StatusCode::NOT_FOUND, "M_UNRECOGNIZED", "This Mobius server has no chat.") };
    let path = req.uri().path().to_string();
    if !(path.starts_with("/_matrix/client/") || path.starts_with("/_matrix/media/")) {
        return refuse(StatusCode::NOT_FOUND, "M_UNRECOGNIZED", "Only chat is passed through here.");
    }
    if path.contains("/register") {
        return refuse(StatusCode::FORBIDDEN, "M_FORBIDDEN", "Chat accounts are made by the Mobius server, from a team's accounts.");
    }
    let login = path.ends_with("/login");
    let open = path.ends_with("/versions") || (login && req.method() == Method::GET);
    let (parts, body) = req.into_parts();
    let body = if login && parts.method == Method::POST {
        let Ok(bytes) = http_body_util::Limited::new(body, MAX_LOGIN).collect().await.map(|b| b.to_bytes()) else {
            return refuse(StatusCode::PAYLOAD_TOO_LARGE, "M_TOO_LARGE", "That sign-in is too large.");
        };
        let ask: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        let Some(name) = login_name(&ask) else { return refuse(StatusCode::FORBIDDEN, "M_FORBIDDEN", "Sign in to team chat from Mobius, with your team account.") };
        let a = app.clone();
        if !tokio::task::spawn_blocking(move || a.store.chat_name_allowed(&name)).await.unwrap_or(false) {
            return refuse(StatusCode::FORBIDDEN, "M_FORBIDDEN", "That account isn't in a team on this server.");
        }
        Body::from(bytes)
    } else if open {
        body
    } else {
        let req = Request::from_parts(parts.clone(), Body::empty());
        let Some(token) = matrix_token(&req) else { return refuse(StatusCode::UNAUTHORIZED, "M_MISSING_TOKEN", "Sign in to team chat first.") };
        if app.allow(&token).is_err() {
            return refuse(StatusCode::TOO_MANY_REQUESTS, "M_LIMIT_EXCEEDED", "Too many requests: try again in a moment.");
        }
        let user = match link.whose(&token).await {
            Ok(Some(u)) => u,
            Ok(None) => return refuse(StatusCode::UNAUTHORIZED, "M_UNKNOWN_TOKEN", "That chat sign-in has ended."),
            Err(e) => return e.into_response(),
        };
        let a = app.clone();
        if !tokio::task::spawn_blocking(move || a.store.chat_allowed(&user)).await.unwrap_or(false) {
            return refuse(StatusCode::FORBIDDEN, "M_FORBIDDEN", "That account isn't in a team on this server any more.");
        }
        body
    };
    let uri = format!("{}{}", link.chat.url, parts.uri.path_and_query().map_or(path.as_str(), |p| p.as_str()));
    let mut out = axum::http::Request::builder().method(parts.method.clone()).uri(uri);
    for (k, v) in &parts.headers {
        if !hop(k) {
            out = out.header(k, v);
        }
    }
    let Ok(out) = out.body(body) else { return refuse(StatusCode::BAD_REQUEST, "M_UNRECOGNIZED", "Not a request.") };
    match link.client.request(out).await {
        Ok(r) => {
            let (mut parts, body) = r.into_parts();
            let hops: Vec<_> = parts.headers.keys().filter(|k| hop(k)).cloned().collect();
            for k in hops {
                parts.headers.remove(k);
            }
            parts.headers.entry(header::CACHE_CONTROL).or_insert(HeaderValue::from_static("no-store"));
            Response::from_parts(parts, Body::new(body))
        }
        Err(_) => refuse(StatusCode::BAD_GATEWAY, "M_UNKNOWN", "The chat server beside this Mobius server didn't answer."),
    }
}
