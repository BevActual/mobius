//! The link itself: takes calls from phones, lets a new one in with the code, and hands what a known one asks to Mobius.
//!
//! Each question is one stream: four bytes with the length of a JSON head, the head, then a body (a photo, a recording,
//! or nothing). The answer has the same shape. `{"kind":"connect","code":…,"name":…}` is answered here; every other head
//! goes to [`Answer`].

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use iroh::endpoint::{Connection, RecvStream, SendStream, presets};
use iroh::{Endpoint, RelayMode, RelayUrl, SecretKey};
use serde_json::{Value, json};
use tokio::sync::Semaphore;

use crate::phones::{Phone, Phones};
use crate::{CODE_MINUTES, Res};

/// The name both ends give this protocol. A change that older phones can't follow gets a new number.
pub const ALPN: &[u8] = b"mobius/phone/1";
/// The longest JSON head, and the longest photo or recording.
pub const MAX_HEAD: usize = 256 * 1024;
pub const MAX_BODY: usize = 50 * 1024 * 1024;
/// The close code a phone gets when it isn't let in, or was removed.
pub const REFUSED: u32 = 1;
/// Questions answered at once, for all phones together: each may hold a body in memory.
const AT_ONCE: usize = 4;
/// Calls open at once from phones that aren't let in yet.
const STRANGERS: usize = 8;
const STRANGER_WAIT: Duration = Duration::from_secs(20);
/// How long one question may take to arrive.
const ASK_WAIT: Duration = Duration::from_secs(300);

/// What answers a known phone. Called on a thread that may wait.
pub trait Answer: Send + Sync + 'static {
    fn answer(&self, phone: &Phone, head: Value, body: Vec<u8>) -> Res<(Value, Vec<u8>)>;
}

struct Shared {
    phones: Phones,
    answer: Arc<dyn Answer>,
    /// Open calls of known phones, so removing one hangs up.
    calls: Mutex<HashMap<u64, (String, Connection)>>,
    next: AtomicU64,
    asks: Arc<Semaphore>,
}

/// The computer's end, open while this lives.
pub struct Link {
    endpoint: Endpoint,
    relay: RelayUrl,
    shared: Arc<Shared>,
}

impl Link {
    /// Opens the computer's end. A phone's page is in a browser, which reaches the computer only through the relay, so no
    /// port is opened on the network and Windows has nothing to ask about. `key` is the computer's own secret, from the
    /// system's secret store. Must be called in a tokio runtime.
    pub async fn open(key: [u8; 32], relay: &str, phones: Phones, answer: Arc<dyn Answer>) -> Res<Link> {
        let relay: RelayUrl = relay.parse().map_err(|e| format!("That isn't a relay's address: {e}"))?;
        let endpoint = Endpoint::builder(presets::Minimal)
            .clear_ip_transports()
            .secret_key(SecretKey::from_bytes(&key))
            .relay_mode(RelayMode::custom([relay.clone()]))
            .alpns(vec![ALPN.to_vec()])
            .bind()
            .await
            .map_err(|e| format!("The link to phones couldn't open: {e}"))?;
        let shared = Arc::new(Shared { phones, answer, calls: Mutex::default(), next: AtomicU64::new(0), asks: Arc::new(Semaphore::new(AT_ONCE)) });
        tokio::spawn(take_calls(endpoint.clone(), shared.clone()));
        Ok(Link { endpoint, relay, shared })
    }

    /// What the code on the screen holds: the computer's public key, the relay, and a one-time word.
    pub fn invite(&self) -> Res<Value> {
        let code = self.shared.phones.new_code()?;
        Ok(json!({ "computer": self.endpoint.id().to_string(), "relay": self.relay.to_string(), "code": code, "minutes": CODE_MINUTES }))
    }

    pub fn cancel_invite(&self) {
        self.shared.phones.cancel_code();
    }

    pub fn phones(&self) -> Vec<Phone> {
        self.shared.phones.list()
    }

    /// Forgets a phone and hangs up on it.
    pub fn remove(&self, id: &str) -> Res<bool> {
        let was = self.shared.phones.remove(id)?;
        for (_, c) in self.shared.calls().values().filter(|(who, _)| who == id) {
            c.close(REFUSED.into(), b"removed");
        }
        Ok(was)
    }

    /// Waits until the relay can be reached.
    pub async fn online(&self) {
        self.endpoint.online().await;
    }

    pub async fn close(&self) {
        self.endpoint.close().await;
    }
}

impl Shared {
    fn calls(&self) -> std::sync::MutexGuard<'_, HashMap<u64, (String, Connection)>> {
        self.calls.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

async fn take_calls(endpoint: Endpoint, shared: Arc<Shared>) {
    let strangers = Arc::new(Semaphore::new(STRANGERS));
    while let Some(incoming) = endpoint.accept().await {
        // Who calls is known only after the handshake, so each call holds a stranger's place until then.
        let Ok(place) = strangers.clone().try_acquire_owned() else {
            incoming.refuse();
            continue;
        };
        let shared = shared.clone();
        tokio::spawn(async move {
            let Ok(Ok(call)) = tokio::time::timeout(STRANGER_WAIT, incoming).await else { return };
            let who = call.remote_id().to_string();
            if !shared.phones.knows(&who) && !matches!(tokio::time::timeout(STRANGER_WAIT, let_in(&call, &shared, &who)).await, Ok(true)) {
                call.close(REFUSED.into(), b"not connected");
                return;
            }
            drop(place);
            serve(call, shared, who).await;
        });
    }
}

/// A phone not known yet may say one thing: the code.
async fn let_in(call: &Connection, shared: &Shared, who: &str) -> bool {
    let Ok((mut tx, mut rx)) = call.accept_bi().await else { return false };
    let Ok((head, _)) = read(&mut rx, 0).await else { return false };
    if head["kind"] != "connect" {
        return false;
    }
    let (name, code) = (head["name"].as_str().unwrap_or_default(), head["code"].as_str().unwrap_or_default());
    let done = shared.phones.let_in(who, name, code);
    let ok = done.is_ok();
    let said = write(&mut tx, done.map(|p| (json!({ "name": p.name }), Vec::new()))).await.is_ok();
    if !ok && said {
        // Hanging up throws away what the phone hasn't read yet, so it hangs up first, or a few seconds pass.
        let _ = tokio::time::timeout(Duration::from_secs(5), call.closed()).await;
    }
    ok
}

async fn serve(call: Connection, shared: Arc<Shared>, who: String) {
    let n = shared.next.fetch_add(1, Ordering::Relaxed);
    shared.calls().insert(n, (who.clone(), call.clone()));
    while let Ok((mut tx, mut rx)) = call.accept_bi().await {
        let Ok(place) = shared.asks.clone().acquire_owned().await else { break };
        let (shared, who) = (shared.clone(), who.clone());
        tokio::spawn(async move {
            let _place = place;
            let Ok(asked) = tokio::time::timeout(ASK_WAIT, read(&mut rx, MAX_BODY)).await else { return };
            let said = match asked {
                Err(e) => Err(e),
                // Looked up again for each question: it may have been removed since it called.
                Ok((head, body)) => match shared.phones.list().into_iter().find(|p| p.id == who) {
                    None => Err("This phone was removed on your computer.".into()),
                    Some(phone) => {
                        let answer = shared.answer.clone();
                        tokio::task::spawn_blocking(move || answer.answer(&phone, head, body)).await.unwrap_or_else(|_| Err("Mobius couldn't answer that.".into()))
                    }
                },
            };
            let _ = write(&mut tx, said).await;
        });
    }
    shared.calls().remove(&n);
}

async fn read(rx: &mut RecvStream, most: usize) -> Res<(Value, Vec<u8>)> {
    let cut = |_| "The message was cut short.".to_string();
    let mut len = [0u8; 4];
    rx.read_exact(&mut len).await.map_err(cut)?;
    let len = u32::from_be_bytes(len) as usize;
    if len > MAX_HEAD {
        return Err("The message is too long.".into());
    }
    let mut head = vec![0; len];
    rx.read_exact(&mut head).await.map_err(cut)?;
    let head = serde_json::from_slice(&head).map_err(|_| "The message can't be read.")?;
    let body = rx.read_to_end(most).await.map_err(|_| "That is too large, or it was cut short.")?;
    Ok((head, body))
}

async fn write(tx: &mut SendStream, said: Res<(Value, Vec<u8>)>) -> Res<()> {
    let (head, body) = match said {
        Ok((v, b)) => (json!({ "ok": v }), b),
        Err(e) => (json!({ "error": e }), Vec::new()),
    };
    let head = serde_json::to_vec(&head).map_err(|e| e.to_string())?;
    let len = u32::try_from(head.len()).map_err(|e| e.to_string())?;
    for part in [&len.to_be_bytes()[..], &head, &body] {
        tx.write_all(part).await.map_err(|e| e.to_string())?;
    }
    tx.finish().map_err(|e| e.to_string())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    struct Nobody;
    impl Answer for Nobody {
        fn answer(&self, _: &Phone, _: Value, _: Vec<u8>) -> Res<(Value, Vec<u8>)> {
            Err("No.".into())
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn waiting_for_phones_opens_no_port_on_the_network() {
        let dir = tempfile::tempdir().unwrap();
        let link = Link::open([7; 32], "http://127.0.0.1:1", Phones::open(dir.path().join("phones.json")).unwrap(), Arc::new(Nobody)).await.unwrap();
        assert_eq!(link.endpoint.bound_sockets(), Vec::new());
    }
}
