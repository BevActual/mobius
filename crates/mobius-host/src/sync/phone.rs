//! Mobius on a phone (docs/design/phone.md): the link to the phones the person connected, and the way a phone's question
//! reaches the window. The window answers, because what waits (Foresight, questions, approvals) and what Keep, Send and
//! Allow do are the window's: a phone presses the same buttons and gets no way of its own to act.
//!
//! Nothing is opened, and no relay is reached, until the person shows a code or has a phone connected.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{SyncSender, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use base64::Engine;
use mobius_phone::{Answer, Link, Phone, Phones};
use serde_json::{Value, json};

use crate::bridge::Emit;
use crate::sync::phone_push::Push;
use crate::sign_in::secrets::Secrets;

type Res<T> = Result<T, String>;

/// Where this computer's own key for phones is kept.
const SECRET: &str = "phone:key";
/// The free relay iroh's makers run, for development and hobby use; `MOBIUS_PHONE_RELAY` names another. Before this changes,
/// the new one goes in `OURS` in apps/phone/src/link.ts and the page is published, so connected phones follow.
const RELAY: &str = "https://usw1-1.relay.n0.iroh.link";
/// How long the window has to answer.
const ANSWER_WAIT: Duration = Duration::from_secs(60);
/// What a phone may ask. Anything else is refused here, before the window hears of it.
const KINDS: [&str; 7] = ["waiting", "open", "do", "ask", "chat", "capture", "look"];
/// The largest photo or recording taken, in bytes: the window's own limit for a recording.
const MOST_BODY: usize = 12 * 1024 * 1024;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

struct Asked {
    answer: SyncSender<Res<Value>>,
    body: Vec<u8>,
}

/// Questions the window has not answered yet.
struct Asks {
    emit: Emit,
    next: AtomicU64,
    open: Mutex<HashMap<u64, Asked>>,
    wait: Duration,
    push: Arc<Push>,
}

impl Answer for Asks {
    fn answer(&self, phone: &Phone, head: Value, body: Vec<u8>) -> Res<(Value, Vec<u8>)> {
        let kind = head["kind"].as_str().unwrap_or_default();
        // Whether to tell this phone when something waits: answered here, as the window has no part in it.
        if kind == "notify" {
            if let Some(to) = head.get("endpoint") {
                self.push.set(&phone.id, to.as_str())?;
            }
            return Ok((json!({ "key": self.push.key()?, "on": self.push.has(&phone.id) }), Vec::new()));
        }
        if !KINDS.contains(&kind) {
            return Err("Mobius on your computer doesn't know that. Update it, then try again.".into());
        }
        if body.len() > MOST_BODY {
            return Err("That is too large to send.".into());
        }
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (answer, answered) = sync_channel(1);
        lock(&self.open).insert(id, Asked { answer, body });
        (self.emit)("mobius:phone-asked", json!({ "id": id, "phone": phone.name, "ask": head }));
        let said = answered.recv_timeout(self.wait);
        lock(&self.open).remove(&id);
        said.unwrap_or_else(|_| Err("Mobius on your computer didn't answer. Is its window open?".into())).map(|v| (v, Vec::new()))
    }
}

struct Running {
    runtime: tokio::runtime::Runtime,
    link: Link,
}

pub struct PhoneLink {
    file: PathBuf,
    secrets: Arc<dyn Secrets>,
    asks: Arc<Asks>,
    relay: String,
    running: Mutex<Option<Running>>,
}

impl PhoneLink {
    pub fn new(data_dir: &Path, secrets: Arc<dyn Secrets>, emit: Emit) -> Arc<PhoneLink> {
        let relay = std::env::var("MOBIUS_PHONE_RELAY").unwrap_or_else(|_| RELAY.to_owned());
        let push = Arc::new(Push::new(data_dir.join("phones-told.json"), secrets.clone()));
        let asks = Arc::new(Asks { emit, next: AtomicU64::new(1), open: Mutex::default(), wait: ANSWER_WAIT, push });
        Arc::new(PhoneLink { file: data_dir.join("phones.json"), secrets, asks, relay, running: Mutex::new(None) })
    }

    /// Opens the link when a phone is connected already. Off the start of the app: it waits on the network.
    pub fn start(self: &Arc<Self>) {
        if Phones::open(self.file.clone()).is_ok_and(|p| p.list().is_empty()) {
            return;
        }
        let me = self.clone();
        std::thread::spawn(move || {
            if let Err(e) = me.with(|_| Ok(())) {
                eprintln!("[phone] the link didn't open: {e}");
            }
        });
    }

    fn key(&self) -> Res<[u8; 32]> {
        if let Some(b) = self.secrets.get(SECRET).and_then(|t| base64::engine::general_purpose::STANDARD.decode(t).ok()).and_then(|b| b.try_into().ok()) {
            return Ok(b);
        }
        if !self.secrets.available() {
            return Err("This computer has no secret store to keep a key in, so a phone can't be connected.".into());
        }
        let mut key = [0u8; 32];
        getrandom::fill(&mut key).map_err(|e| format!("no random numbers: {e}"))?;
        if !self.secrets.put(SECRET, &base64::engine::general_purpose::STANDARD.encode(key)) {
            return Err("The key for phones could not be kept in this computer's secret store.".into());
        }
        Ok(key)
    }

    /// Does something with the link, opening it first if it isn't.
    fn with<T>(&self, act: impl FnOnce(&Link) -> Res<T>) -> Res<T> {
        let mut running = lock(&self.running);
        if running.is_none() {
            let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("mobius-phone").enable_all().build().map_err(|e| e.to_string())?;
            let link = runtime.block_on(Link::open(self.key()?, &self.relay, Phones::open(self.file.clone())?, self.asks.clone()))?;
            *running = Some(Running { runtime, link });
        }
        running.as_ref().map_or_else(|| Err("The link to phones isn't open.".into()), |r| act(&r.link))
    }

    /// The phones connected, without opening anything.
    fn list(&self) -> Res<Value> {
        let phones = match lock(&self.running).as_ref() {
            Some(r) => r.link.phones(),
            None => Phones::open(self.file.clone())?.list(),
        };
        Ok(json!(phones.iter().map(|p| json!({ "id": p.id, "name": p.name, "added": p.added * 1000 })).collect::<Vec<_>>()))
    }

    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let asked = args.first().and_then(Value::as_u64);
        let said = match method {
            "phones" => self.list(),
            // Shown once the relay is reached, so a code that is scanned works.
            "invite" => {
                let up = self.with(|_| Ok(())).and_then(|()| self.reached());
                up.and_then(|()| self.with(Link::invite))
            }
            "cancelInvite" => {
                if let Some(r) = lock(&self.running).as_ref() {
                    r.link.cancel_invite();
                }
                Ok(json!({ "ok": true }))
            }
            "remove" => text(0).ok_or_else(|| "a phone is needed".to_owned()).and_then(|id| {
                self.asks.push.set(id, None)?;
                self.with(|l| l.remove(id))
            }).map(|gone| json!({ "ok": gone })),
            // Something new waits: the phones that asked are told, off this call, as it waits on the network.
            "tell" => {
                let push = self.asks.push.clone();
                std::thread::spawn(move || push.tell());
                Ok(json!({ "ok": true }))
            }
            // The photo or recording that came with a question.
            "body" => Ok(json!(asked.and_then(|id| lock(&self.asks.open).get(&id).map(|a| base64::engine::general_purpose::STANDARD.encode(&a.body))))),
            "answer" => {
                let sent = asked.and_then(|id| lock(&self.asks.open).remove(&id)).is_some_and(|a| {
                    let said = args.get(1).cloned().unwrap_or(Value::Null);
                    a.answer.send(match said["error"].as_str() {
                        Some(e) => Err(e.to_owned()),
                        None => Ok(said["ok"].clone()),
                    }).is_ok()
                });
                Ok(json!({ "ok": sent }))
            }
            _ => return None,
        };
        Some(said.unwrap_or_else(|message| json!({ "ok": false, "message": message })))
    }

    fn reached(&self) -> Res<()> {
        let running = lock(&self.running);
        let Some(r) = running.as_ref() else { return Err("The link to phones isn't open.".into()) };
        r.runtime.block_on(async { tokio::time::timeout(Duration::from_secs(15), r.link.online()).await }).map_err(|_| "The relay that carries messages to a phone can't be reached. Check the connection, then try again.".to_owned())
    }
}

impl Drop for PhoneLink {
    fn drop(&mut self) {
        if let Some(r) = lock(&self.running).take() {
            r.runtime.shutdown_background();
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::sign_in::secrets::MemorySecrets;

    fn link(emit: Emit) -> (tempfile::TempDir, Arc<PhoneLink>) {
        let dir = tempfile::tempdir().unwrap();
        let l = PhoneLink::new(dir.path(), Arc::new(MemorySecrets::new(true)), emit);
        (dir, l)
    }
    fn ana() -> Phone {
        Phone { id: "a".into(), name: "Ana's phone".into(), added: 1 }
    }

    #[test]
    fn a_question_reaches_the_window_and_its_answer_goes_back() {
        let seen: Arc<Mutex<Vec<Value>>> = Arc::default();
        let sink = seen.clone();
        let (_dir, l) = link(Arc::new(move |name, v| if name == "mobius:phone-asked" { sink.lock().unwrap().push(v) }));
        let asks = l.asks.clone();
        let asking = std::thread::spawn(move || asks.answer(&ana(), json!({ "kind": "capture" }), vec![1, 2, 3]));
        while seen.lock().unwrap().is_empty() {
            std::thread::sleep(Duration::from_millis(5));
        }
        let asked = seen.lock().unwrap()[0].clone();
        assert_eq!(asked["phone"], "Ana's phone");
        assert_eq!(l.call("body", &[asked["id"].clone()]), Some(json!("AQID")));
        assert_eq!(l.call("answer", &[asked["id"].clone(), json!({ "ok": { "name": "Lunch" } })]), Some(json!({ "ok": true })));
        assert_eq!(asking.join().unwrap().unwrap().0, json!({ "name": "Lunch" }));
        // Answered once: a second answer has nothing to go to.
        assert_eq!(l.call("answer", &[asked["id"].clone(), json!({ "ok": 1 })]), Some(json!({ "ok": false })));
        assert_eq!(l.call("body", &[asked["id"].clone()]), Some(Value::Null));
    }

    #[test]
    fn what_a_phone_may_ask_is_a_short_list_and_an_error_goes_back_as_one() {
        let emitted = Arc::new(AtomicU64::new(0));
        let count = emitted.clone();
        let (_dir, l) = link(Arc::new(move |_, _| { count.fetch_add(1, Ordering::Relaxed); }));
        for kind in ["", "tools", "files.read", "connect"] {
            assert!(l.asks.answer(&ana(), json!({ "kind": kind }), vec![]).is_err());
        }
        assert!(l.asks.answer(&ana(), json!({ "kind": "capture" }), vec![0; MOST_BODY + 1]).is_err());
        assert_eq!(emitted.load(Ordering::Relaxed), 0);
        let asks = l.asks.clone();
        let asking = std::thread::spawn(move || asks.answer(&ana(), json!({ "kind": "waiting" }), vec![]));
        while l.call("answer", &[json!(1), json!({ "error": "No." })]) != Some(json!({ "ok": true })) {
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(asking.join().unwrap().unwrap_err(), "No.");
    }

    #[test]
    fn a_phone_asks_to_be_told_without_the_window() {
        let (_dir, l) = link(Arc::new(|_, _| panic!("the window has no part in it")));
        let ask = |v: Value| l.asks.answer(&ana(), v, vec![]).map(|(v, _)| v);
        assert_eq!(ask(json!({ "kind": "notify" })).unwrap()["on"], false);
        assert_eq!(ask(json!({ "kind": "notify", "endpoint": "https://web.push.apple.com/a" })).unwrap()["on"], true);
        assert!(ask(json!({ "kind": "notify", "endpoint": "https://example.com/a" })).is_err());
        assert_eq!(ask(json!({ "kind": "notify", "endpoint": null })).unwrap()["on"], false);
    }

    #[test]
    fn a_window_that_never_answers_is_not_waited_for_for_ever() {
        let asks = Asks { emit: Arc::new(|_, _| {}), next: AtomicU64::new(1), open: Mutex::default(), wait: Duration::from_millis(30), push: link(Arc::new(|_, _| {})).1.asks.push.clone() };
        assert!(asks.answer(&ana(), json!({ "kind": "waiting" }), vec![]).unwrap_err().contains("didn't answer"));
        assert!(lock(&asks.open).is_empty());
    }

    #[test]
    fn nothing_opens_until_a_phone_is_wanted_and_the_key_stays_the_same() {
        let (_dir, l) = link(Arc::new(|_, _| {}));
        l.start();
        assert_eq!(l.call("phones", &[]), Some(json!([])));
        assert!(lock(&l.running).is_none());
        assert_eq!(l.key().unwrap(), l.key().unwrap());
        assert_eq!(l.call("eval", &[]), None);
    }
}
