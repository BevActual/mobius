//! Team chat through a real server (docs/design/mobius-team-chat.md, step C1): chat accounts made only for team people
//! with a registration token that never leaves the server, the team's space, and `/_matrix` passed through to the
//! homeserver for people in a team and nobody else. The homeserver here is a small stand-in for Tuwunel.

#![allow(clippy::unwrap_used)]

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::extract::{Json, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use mobius_server::store::Store;
use mobius_server::{Chat, Config};
use mobius_sync::account::{self, Bundle, MEMBER, TeamRemote};
use mobius_sync::chat;
use mobius_sync::key::VaultKey;
use serde_json::{Value, json};

/// Accounts by name: their password.
type Accounts = Arc<Mutex<HashMap<String, String>>>;

fn bearer(h: &HeaderMap) -> Option<String> {
    h.get("authorization")?.to_str().ok()?.strip_prefix("Bearer tok-").map(str::to_string)
}

/// A homeserver that knows registration with a token, password sign-in, whoami and an empty sync.
fn homeserver() -> String {
    let accounts: Accounts = Arc::default();
    let register = |State(a): State<Accounts>, Json(b): Json<Value>| async move {
        if b["auth"].is_null() {
            return (StatusCode::UNAUTHORIZED, Json(json!({ "session": "s1", "flows": [{ "stages": ["m.login.registration_token"] }] })));
        }
        if b["auth"]["token"] != "reg-token" || b["auth"]["session"] != "s1" {
            return (StatusCode::UNAUTHORIZED, Json(json!({ "errcode": "M_FORBIDDEN" })));
        }
        let name = b["username"].as_str().unwrap_or("").to_string();
        let mut a = a.lock().unwrap();
        if a.contains_key(&name) {
            return (StatusCode::BAD_REQUEST, Json(json!({ "errcode": "M_USER_IN_USE" })));
        }
        a.insert(name.clone(), b["password"].as_str().unwrap_or("").to_string());
        (StatusCode::OK, Json(json!({ "user_id": format!("@{name}:chat.test") })))
    };
    let login = |State(a): State<Accounts>, Json(b): Json<Value>| async move {
        let name = b["identifier"]["user"].as_str().unwrap_or("").trim_start_matches('@').split(':').next().unwrap_or("").to_string();
        if a.lock().unwrap().get(&name).is_some_and(|p| b["password"] == p.as_str()) {
            (StatusCode::OK, Json(json!({ "user_id": format!("@{name}:chat.test"), "access_token": format!("tok-{name}") })))
        } else {
            (StatusCode::FORBIDDEN, Json(json!({ "errcode": "M_FORBIDDEN" })))
        }
    };
    let whoami = |h: HeaderMap| async move {
        match bearer(&h) {
            Some(n) => (StatusCode::OK, Json(json!({ "user_id": format!("@{n}:chat.test") }))),
            None => (StatusCode::UNAUTHORIZED, Json(json!({ "errcode": "M_UNKNOWN_TOKEN" }))),
        }
    };
    let app = axum::Router::new()
        .route("/_matrix/client/versions", get(|| async { Json(json!({ "versions": ["v1.11"] })) }))
        .route("/_matrix/client/v3/register", post(register))
        .route("/_matrix/client/v3/login", post(login))
        .route("/_matrix/client/v3/logout", post(|| async { Json(json!({})) }))
        .route("/_matrix/client/v3/account/whoami", get(whoami))
        .route("/_matrix/client/v3/sync", get(|h: HeaderMap| async move { Json(json!({ "next_batch": "s1", "for": bearer(&h) })) }))
        .with_state(accounts);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async move {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            tx.send(l.local_addr().unwrap()).unwrap();
            axum::serve(l, app).await.unwrap();
        });
    });
    format!("http://{}", rx.recv().unwrap())
}

fn start(chat: Option<Chat>) -> String {
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: None, chat, calls: None }).unwrap();
    format!("http://{addr}")
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().http_status_as_error(false).build().into()
}

/// A request to the Mobius server's `/_matrix`: its status and answer.
fn matrix(base: &str, method: &str, path: &str, token: Option<&str>, body: Option<Value>) -> (u16, Value) {
    let url = format!("{base}{path}");
    let a = agent();
    let mut r = match (method, body) {
        ("GET", _) => {
            let mut q = a.get(&url);
            if let Some(t) = token {
                q = q.header("Authorization", &format!("Bearer {t}"));
            }
            q.call().unwrap()
        }
        (_, b) => {
            let mut q = a.post(&url).header("Content-Type", "application/json");
            if let Some(t) = token {
                q = q.header("Authorization", &format!("Bearer {t}"));
            }
            q.send(b.unwrap_or(json!({})).to_string()).unwrap()
        }
    };
    let status = r.status().as_u16();
    (status, serde_json::from_str(&r.body_mut().read_to_string().unwrap_or_default()).unwrap_or(Value::Null))
}

fn person(name: &str) -> (account::NewAccount, Bundle) {
    let b = Bundle::new(&VaultKey::generate().unwrap()).unwrap();
    (account::new_account(&format!("{}@example.com", name.to_lowercase()), name, &format!("{name}'s long password"), name, &b).unwrap(), b)
}

fn sign_in_to_chat(base: &str, user: &str, password: &str) -> (u16, Value) {
    matrix(base, "POST", "/_matrix/client/v3/login", None, Some(json!({ "type": "m.login.password", "identifier": { "type": "m.id.user", "user": user }, "password": password })))
}

#[test]
fn team_people_get_chat_accounts_and_only_they_reach_the_homeserver() {
    let base = start(Some(Chat { url: homeserver(), token: "reg-token".into() }));
    let (ann_new, ann_b) = person("Ann");
    let ann = account::make_team(&base, "Bevington Systems", ann_new, None).unwrap();
    let ann_r = TeamRemote::new(&base, &ann.team, &ann.token).unwrap();
    let ann_pw = chat::password(&ann_b).unwrap();
    let ann_chat = ann_r.chat_account(&ann_pw).unwrap();
    assert_eq!(ann_chat.user, format!("@p{}:chat.test", ann.account));
    assert_eq!(ann_r.chat_account(&ann_pw).unwrap(), ann_chat, "asked again, the same account");

    // Ben joins and gets his; Ann records the team's space; both see it and who is who.
    let code = ann_r.invite(MEMBER).unwrap().code;
    let (ben_new, ben_b) = person("Ben");
    let ben = account::join(&base, &ann.team, &code, ben_new).unwrap();
    let ben_r = TeamRemote::new(&base, &ann.team, &ben.token).unwrap();
    let ben_pw = chat::password(&ben_b).unwrap();
    let ben_chat = ben_r.chat_account(&ben_pw).unwrap();
    assert!(ben_r.set_chat_space("!space:chat.test").is_err(), "only admins record the space");
    assert!(ann_r.set_chat_space("not a room").is_err());
    ann_r.set_chat_space("!space:chat.test").unwrap();
    let seen = ben_r.chat().unwrap();
    assert_eq!(seen.space.as_deref(), Some("!space:chat.test"));
    assert_eq!(seen.people.get(&ann.account), Some(&ann_chat.user));
    assert_eq!(seen.people.get(&ben.account), Some(&ben_chat.user));

    // Through the Mobius server: versions are open; Ben signs in with his chat password and syncs.
    assert_eq!(matrix(&base, "GET", "/_matrix/client/versions", None, None).0, 200);
    let (status, signed) = sign_in_to_chat(&base, &ben_chat.user, &ben_pw);
    assert_eq!(status, 200, "{signed}");
    let ben_tok = signed["access_token"].as_str().unwrap().to_string();
    let (status, sync) = matrix(&base, "GET", "/_matrix/client/v3/sync", Some(&ben_tok), None);
    assert_eq!((status, sync["next_batch"].as_str()), (200, Some("s1")));

    // Nobody registers through it, nobody unknown signs in, and nothing goes through without a sign-in.
    let (status, _) = matrix(&base, "POST", "/_matrix/client/v3/register", None, Some(json!({ "username": "mallory", "password": "x" })));
    assert_eq!(status, 403);
    assert_eq!(sign_in_to_chat(&base, "@mallory:chat.test", "x").0, 403);
    assert_eq!(matrix(&base, "GET", "/_matrix/client/v3/sync", None, None).0, 401);
    assert_eq!(matrix(&base, "GET", "/_matrix/federation/v1/version", None, None).0, 404);

    // Ann takes Ben out of the team: his chat sign-in is turned away at once, and he can't sign in again.
    ann_r.remove(&ben.account).unwrap();
    let (status, answer) = matrix(&base, "GET", "/_matrix/client/v3/sync", Some(&ben_tok), None);
    assert_eq!((status, answer["errcode"].as_str()), (403, Some("M_FORBIDDEN")));
    assert_eq!(sign_in_to_chat(&base, &ben_chat.user, &ben_pw).0, 403);
    assert!(!ann_r.chat().unwrap().people.contains_key(&ben.account));
}

#[test]
fn a_persons_runner_gets_its_own_chat_account_that_goes_with_the_person() {
    let base = start(Some(Chat { url: homeserver(), token: "reg-token".into() }));
    let (ann_new, ann_b) = person("Ann");
    let ann = account::make_team(&base, "Bevington Systems", ann_new, None).unwrap();
    let ann_r = TeamRemote::new(&base, &ann.team, &ann.token).unwrap();
    let code = ann_r.invite(MEMBER).unwrap().code;
    let (ben_new, ben_b) = person("Ben");
    let ben = account::join(&base, &ann.team, &code, ben_new).unwrap();
    let ben_r = TeamRemote::new(&base, &ann.team, &ben.token).unwrap();
    let pw = chat::runner_password(&ben_b).unwrap();
    assert_ne!(pw, chat::password(&ben_b).unwrap(), "not the person's own password");
    let runner = ben_r.runner_chat_account(&pw).unwrap();
    assert_eq!(runner.user, format!("@p{}r:chat.test", ben.account));
    assert_eq!(ben_r.runner_chat_account(&pw).unwrap(), runner, "asked again, the same account");
    assert!(!ben_r.chat().unwrap().people.values().any(|u| *u == runner.user), "not listed as a person");
    let (status, signed) = sign_in_to_chat(&base, &runner.user, &pw);
    assert_eq!(status, 200, "{signed}");
    let _ = ann_b;
    // Ben leaves the team: his runner's chat goes with him.
    ann_r.remove(&ben.account).unwrap();
    assert_eq!(sign_in_to_chat(&base, &runner.user, &pw).0, 403);
}

#[test]
fn a_server_without_chat_says_so() {
    let base = start(None);
    let (ann_new, ann_b) = person("Ann");
    let ann = account::make_team(&base, "T", ann_new, None).unwrap();
    let ann_r = TeamRemote::new(&base, &ann.team, &ann.token).unwrap();
    assert!(ann_r.chat_account(&chat::password(&ann_b).unwrap()).unwrap_err().contains("--chat"));
    assert!(ann_r.chat().is_err());
    assert_eq!(matrix(&base, "GET", "/_matrix/client/versions", None, None).0, 404);
}

#[test]
fn a_team_person_gets_a_short_pass_for_a_call_and_nobody_else_does() {
    let calls = mobius_server::Calls::beside("wss://calls.test".into(), "APIkey".into(), "s".repeat(40));
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: None, chat: None, calls: Some(calls) }).unwrap();
    let base = format!("http://{addr}");
    let (ann_new, _) = person("Ann");
    let ann = account::make_team(&base, "T", ann_new, None).unwrap();
    let ann_r = TeamRemote::new(&base, &ann.team, &ann.token).unwrap();
    let pass = ann_r.call_token("!general:chat.test").unwrap();
    assert_eq!(pass.url, "wss://calls.test");
    assert!(pass.call.starts_with('t') && !pass.call.contains("general"), "LiveKit isn't told the room");
    assert_eq!(ann_r.call_token("!general:chat.test").unwrap().call, pass.call, "the same room is the same call");
    assert_ne!(ann_r.call_token("!other:chat.test").unwrap().call, pass.call);
    assert!(ann_r.call_token("general").is_err());
    let stranger = TeamRemote::new(&base, &ann.team, &"0".repeat(64)).unwrap();
    assert!(stranger.call_token("!general:chat.test").is_err());
    // A server without LiveKit says so.
    let plain = start(None);
    let (cy_new, _) = person("Cy");
    let cy = account::make_team(&plain, "T", cy_new, None).unwrap();
    assert!(TeamRemote::new(&plain, &cy.team, &cy.token).unwrap().call_token("!a:x").unwrap_err().contains("--livekit"));
}

/// A pretend calls server: `GET /` answers OK, and any request asking to upgrade is switched and then echoed back.
fn pretend_livekit() -> String {
    use std::io::{BufRead, BufReader, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for s in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let mut reader = BufReader::new(s.try_clone().unwrap());
                let mut head = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                        break;
                    }
                    head.push_str(&line);
                }
                let mut s = s;
                if head.to_ascii_lowercase().contains("upgrade: websocket") {
                    let path = head.split_whitespace().nth(1).unwrap_or("").to_string();
                    write!(s, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n").unwrap();
                    s.write_all(format!("{path}\n").as_bytes()).unwrap();
                    let mut buf = [0u8; 1024];
                    while let Ok(n) = reader.read(&mut buf) {
                        if n == 0 || s.write_all(&buf[..n]).is_err() {
                            break;
                        }
                    }
                } else {
                    let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK");
                }
            });
        }
    });
    format!("http://{at}")
}

#[test]
fn calls_the_server_runs_are_reached_through_its_own_address() {
    use std::io::{BufRead, BufReader, Read, Write};
    let calls = mobius_server::Calls { url: String::new(), key: "mobius".into(), secret: "s".repeat(48), here: Some(pretend_livekit()), tls: false };
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: None, chat: None, calls: Some(calls) }).unwrap();
    let base = format!("http://{addr}");
    let (ann_new, _) = person("Ann");
    let ann = account::make_team(&base, "T", ann_new, None).unwrap();
    let pass = TeamRemote::new(&base, &ann.team, &ann.token).unwrap().call_token("!general:chat.test").unwrap();
    assert_eq!(pass.url, format!("ws://{addr}/livekit"), "devices reach calls at this server's own address");
    // Its HTTP checks pass through...
    let mut s = std::net::TcpStream::connect(addr).unwrap();
    write!(s, "GET /livekit/ HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n").unwrap();
    let mut answer = String::new();
    s.read_to_string(&mut answer).unwrap();
    assert!(answer.starts_with("HTTP/1.1 200") && answer.ends_with("OK"), "{answer}");
    // ...and so does its signalling, as a WebSocket, with the pass in the address.
    let mut s = std::net::TcpStream::connect(addr).unwrap();
    s.set_read_timeout(Some(std::time::Duration::from_secs(5))).unwrap();
    write!(s, "GET /livekit/rtc?access_token={} HTTP/1.1\r\nHost: {addr}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n", pass.token).unwrap();
    let mut reader = BufReader::new(s.try_clone().unwrap());
    let mut status = String::new();
    reader.read_line(&mut status).unwrap();
    assert!(status.starts_with("HTTP/1.1 101"), "{status}");
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        if line == "\r\n" {
            break;
        }
    }
    let mut path = String::new();
    reader.read_line(&mut path).unwrap();
    assert_eq!(path.trim(), format!("/rtc?access_token={}", pass.token), "the /livekit prefix is taken off");
    s.write_all(b"hello calls").unwrap();
    let mut echo = [0u8; 11];
    reader.read_exact(&mut echo).unwrap();
    assert_eq!(&echo, b"hello calls");
    // A server behind an HTTPS proxy hands out wss://.
    let mut s = std::net::TcpStream::connect(addr).unwrap();
    let body = json!({ "room": "!general:chat.test" }).to_string();
    write!(s, "POST /v1/teams/{}/calls HTTP/1.1\r\nHost: {addr}\r\nX-Forwarded-Proto: https\r\nX-Forwarded-Host: team.example.com\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", ann.team, ann.token, body.len()).unwrap();
    let mut answer = String::new();
    s.read_to_string(&mut answer).unwrap();
    assert!(answer.contains("\"url\":\"wss://team.example.com/livekit\""), "{answer}");
}

/// With a real LiveKit program (`MOBIUS_LIVEKIT=<file> cargo test -p mobius-server --test chat -- --ignored`): the server
/// starts it, and a pass it hands out joins a call through `/livekit`.
#[test]
#[ignore = "needs a LiveKit program in MOBIUS_LIVEKIT"]
fn a_real_livekit_run_by_the_server_takes_its_passes() {
    use std::io::{BufRead, BufReader, Read, Write};
    let program = std::path::PathBuf::from(std::env::var("MOBIUS_LIVEKIT").unwrap());
    let data = tempfile::tempdir().unwrap();
    let net = mobius_server::builtin::CallsNet { tcp: 27881, udp: 27882, ip: None };
    let lk = mobius_server::builtin::BuiltInCalls::start(data.path(), Some(program), &net).unwrap();
    let calls = mobius_server::Calls { url: String::new(), key: lk.key.clone(), secret: lk.secret.clone(), here: Some(lk.url.clone()), tls: false };
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: None, chat: None, calls: Some(calls) }).unwrap();
    let base = format!("http://{addr}");
    let (ann_new, _) = person("Ann");
    let ann = account::make_team(&base, "T", ann_new, None).unwrap();
    let pass = TeamRemote::new(&base, &ann.team, &ann.token).unwrap().call_token("!general:chat.test").unwrap();
    let mut s = std::net::TcpStream::connect(addr).unwrap();
    s.set_read_timeout(Some(std::time::Duration::from_secs(10))).unwrap();
    write!(s, "GET /livekit/rtc?access_token={}&protocol=16 HTTP/1.1\r\nHost: {addr}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n", pass.token).unwrap();
    let mut reader = BufReader::new(s);
    let mut status = String::new();
    reader.read_line(&mut status).unwrap();
    assert!(status.starts_with("HTTP/1.1 101"), "{status}");
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).unwrap();
        if line == "\r\n" {
            break;
        }
    }
    // LiveKit's first message is the join answer: a binary frame.
    let mut frame = [0u8; 2];
    reader.read_exact(&mut frame).unwrap();
    assert_eq!(frame[0] & 0x0f, 2, "a binary frame");
    // A pass signed with another secret is turned away.
    let mut s = std::net::TcpStream::connect(addr).unwrap();
    write!(s, "GET /livekit/rtc/validate?access_token={}x HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n", pass.token).unwrap();
    let mut answer = String::new();
    s.read_to_string(&mut answer).unwrap();
    assert!(!answer.starts_with("HTTP/1.1 200"), "{answer}");
}
