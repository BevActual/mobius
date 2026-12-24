//! A computer and phones talking through a real relay on this machine.
#![allow(clippy::unwrap_used)]

use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use iroh::endpoint::{Connection, presets};
use iroh::{Endpoint, EndpointAddr, RelayMode, SecretKey};
use iroh_relay::server::{RelayConfig, Server, ServerConfig};
use mobius_phone::{ALPN, Answer, Link, Phone, Phones, Res};
use serde_json::{Value, json};

struct Echo;
impl Answer for Echo {
    fn answer(&self, phone: &Phone, head: Value, body: Vec<u8>) -> Res<(Value, Vec<u8>)> {
        match head["kind"].as_str() {
            Some("photo") => Ok((json!({ "from": phone.name, "size": body.len() }), body.into_iter().rev().take(3).collect())),
            _ => Err("No.".into()),
        }
    }
}

/// A phone: it reaches the computer through the relay alone, as a web page has to.
async fn call(key: u8, to: &Value) -> Connection {
    let relay: iroh::RelayUrl = to["relay"].as_str().unwrap().parse().unwrap();
    let ep = Endpoint::builder(presets::Minimal).clear_ip_transports().secret_key(SecretKey::from_bytes(&[key; 32])).relay_mode(RelayMode::custom([relay.clone()])).bind().await.unwrap();
    let addr = EndpointAddr::new(to["computer"].as_str().unwrap().parse().unwrap()).with_relay_url(relay);
    let c = ep.connect(addr, ALPN).await.unwrap();
    // Keep the phone's end alive for the length of the test.
    std::mem::forget(ep);
    c
}

async fn say(c: &Connection, head: Value, body: &[u8]) -> Result<(Value, Vec<u8>), String> {
    let (mut tx, mut rx) = c.open_bi().await.map_err(|e| e.to_string())?;
    let head = head.to_string().into_bytes();
    let all = [&(head.len() as u32).to_be_bytes()[..], &head, body].concat();
    tx.write_all(&all).await.map_err(|e| e.to_string())?;
    tx.finish().map_err(|e| e.to_string())?;
    let got = rx.read_to_end(1 << 20).await.map_err(|e| e.to_string())?;
    let n = u32::from_be_bytes(got[..4].try_into().unwrap()) as usize;
    Ok((serde_json::from_slice(&got[4..4 + n]).unwrap(), got[4 + n..].to_vec()))
}

#[tokio::test(flavor = "multi_thread")]
async fn a_phone_connects_once_and_is_known_until_removed() {
    let mut config = ServerConfig::default();
    config.relay = Some(RelayConfig::new((Ipv4Addr::LOCALHOST, 0)));
    let relay = Server::spawn(config).await.unwrap();
    let url = format!("http://{}", relay.http_addr().unwrap());
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("phones.json");
    let link = Link::open([7; 32], &url, Phones::open(file).unwrap(), Arc::new(Echo)).await.unwrap();
    tokio::time::timeout(Duration::from_secs(20), link.online()).await.unwrap();
    let invite = link.invite().unwrap();
    let photo = json!({ "kind": "photo" });

    // Someone without the code can't ask anything, and a wrong code is said to be wrong.
    assert!(say(&call(1, &invite).await, photo.clone(), b"x").await.is_err());
    let wrong = say(&call(1, &invite).await, json!({ "kind": "connect", "code": "nope" }), b"").await.unwrap();
    assert!(wrong.0["error"].as_str().unwrap().contains("isn't the code"));
    assert!(link.phones().is_empty());

    let connect = json!({ "kind": "connect", "code": invite["code"], "name": "Ana's phone" });
    let ana = call(2, &invite).await;
    assert_eq!(say(&ana, connect.clone(), b"").await.unwrap().0, json!({ "ok": { "name": "Ana's phone" } }));
    let big = vec![9u8; 3_000_000];
    assert_eq!(say(&ana, photo.clone(), &big).await.unwrap(), (json!({ "ok": { "from": "Ana's phone", "size": 3_000_000 } }), vec![9, 9, 9]));
    assert_eq!(say(&ana, json!({ "kind": "other" }), b"").await.unwrap().0, json!({ "error": "No." }));

    // The code is used up, and the same phone comes back without one.
    assert!(say(&call(3, &invite).await, connect, b"").await.unwrap().0["error"].is_string());
    let back = call(2, &invite).await;
    assert!(say(&back, photo.clone(), b"abc").await.unwrap().0["ok"].is_object());

    // Removed: its open call ends, and it isn't let in again. (The relay carries to the newest call of a key only, so an
    // older one of the same phone, `ana`, hears nothing: the page has to be open once.)
    assert!(link.remove(&link.phones()[0].id).unwrap());
    tokio::time::timeout(Duration::from_secs(5), back.closed()).await.unwrap();
    assert!(say(&back, photo.clone(), b"").await.is_err());
    assert!(say(&call(2, &invite).await, photo, b"").await.is_err());
    link.close().await;
}
