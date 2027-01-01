//! A phone service made up for tests: it lets one line in by its password and calls it, all on this computer.
//! The one who calls talks and listens with the same `Call` as we do.

use crate::call::Call;
use crate::g711::Law;
use crate::media::Media;
use crate::sip::{self, Caller, Message, Sound};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HERE: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[derive(Default)]
struct Seen {
    line: Option<(SocketAddr, String)>,
    waiting: HashMap<String, Sender<Message>>,
    calls: HashMap<String, Arc<AtomicBool>>,
    refused: u32,
}

pub struct Fake {
    socket: Arc<UdpSocket>,
    at: SocketAddr,
    seen: Arc<Mutex<Seen>>,
    /// So many of the next messages get lost.
    lose: Arc<AtomicU32>,
    stop: Arc<AtomicBool>,
    law: Law,
}

impl Fake {
    pub fn start(user: &str, password: &str) -> std::io::Result<Fake> {
        Fake::start_at(0, user, password)
    }

    pub fn start_at(port: u16, user: &str, password: &str) -> std::io::Result<Fake> {
        let socket = Arc::new(UdpSocket::bind((HERE, port))?);
        socket.set_read_timeout(Some(Duration::from_millis(30)))?;
        let fake = Fake { at: socket.local_addr()?, socket, seen: Arc::default(), lose: Arc::default(), stop: Arc::default(), law: Law::Mu };
        let (socket, seen, lose, stop) = (fake.socket.clone(), fake.seen.clone(), fake.lose.clone(), fake.stop.clone());
        let (user, password) = (user.to_owned(), password.to_owned());
        std::thread::spawn(move || {
            let (mut buf, nonce) = (vec![0u8; sip::MOST], sip::token());
            while !stop.load(Ordering::Relaxed) {
                hang_up(&socket, &seen);
                let Ok((n, from)) = socket.recv_from(&mut buf) else { continue };
                let Some(m) = Message::read(&buf[..n]) else { continue };
                if lose.load(Ordering::Relaxed) > 0 {
                    lose.fetch_sub(1, Ordering::Relaxed);
                    continue;
                }
                let id = m.get("call-id").unwrap_or("").to_owned();
                match m.method() {
                    Some("REGISTER") => {
                        let proved = m.get("authorization").is_some_and(|a| sip::proved(a, &user, &password, "REGISTER", &nonce));
                        let back = if proved {
                            let away = m.get("expires") == Some("0");
                            lock(&seen).line = (!away).then(|| (from, sip::address(m.get("contact").unwrap_or("")).to_owned()));
                            Message::answer(&m, 200, "OK", "fake").with("contact", m.get("contact").unwrap_or("")).with("expires", m.get("expires").unwrap_or("60"))
                        } else {
                            lock(&seen).refused += 1;
                            Message::answer(&m, 401, "Who is this", "fake").with("www-authenticate", format!("Digest realm=\"pretend\", nonce=\"{nonce}\", qop=\"auth\", algorithm=MD5"))
                        };
                        let _ = socket.send_to(&back.write(), from);
                    }
                    Some("BYE") => {
                        let _ = socket.send_to(&Message::answer(&m, 200, "OK", "fake").write(), from);
                        if let Some(over) = lock(&seen).calls.remove(&id) {
                            over.store(true, Ordering::Relaxed);
                        }
                    }
                    Some(_) => {}
                    None => {
                        if let Some(tx) = lock(&seen).waiting.get(&id) {
                            let _ = tx.send(m);
                        }
                    }
                }
            }
        });
        Ok(fake)
    }

    /// Packs sound the European way.
    #[must_use]
    pub fn with_law(mut self, law: Law) -> Fake {
        self.law = law;
        self
    }

    pub fn server(&self) -> String {
        self.at.to_string()
    }

    /// Whether a line is signed in.
    pub fn has_line(&self) -> bool {
        lock(&self.seen).line.is_some()
    }

    /// How often someone was asked for, or had, the wrong password.
    pub fn refused(&self) -> u32 {
        lock(&self.seen).refused
    }

    pub fn lose(&self, n: u32) {
        self.lose.store(n, Ordering::Relaxed);
    }

    /// Calls the line. Gives the call once it is answered, or the number it was turned down with.
    pub fn call(&self, from: &Caller) -> Result<Call, u16> {
        let (at, contact) = lock(&self.seen).line.clone().ok_or(404u16)?;
        let (id, tag, over) = (sip::token(), sip::token(), Arc::<AtomicBool>::default());
        // Where the sound goes is known once it is answered.
        let media = Media::open(HERE, Sound { to: SocketAddr::new(HERE, 9), law: self.law }, over.clone()).map_err(|_| 500u16)?;
        let who = if from.number.is_empty() { "\"Anonymous\" <sip:anonymous@anonymous.invalid>".to_owned() } else { format!("\"{}\" <sip:{}@{}>", from.name, from.number, self.at) };
        let (from_header, to_header) = (format!("{who};tag={tag}"), format!("<{contact}>"));
        let ask = |method: &str, number: u32, to: &str| {
            Message::request(method, &contact).with("via", format!("SIP/2.0/UDP {};branch=z9hG4bK{}{method}", self.at, sip::token())).with("max-forwards", "70").with("from", from_header.clone()).with("to", to.to_owned()).with("call-id", id.clone()).with("cseq", format!("{number} {method}")).with("contact", format!("<sip:pretend@{}>", self.at))
        };
        let (tx, rx) = channel();
        {
            let mut seen = lock(&self.seen);
            seen.waiting.insert(id.clone(), tx);
            seen.calls.insert(id.clone(), over.clone());
        }
        let invite = ask("INVITE", 1, &to_header).saying("application/sdp", sip::write_sound(media.at, self.law, 1)).write();
        let began = Instant::now();
        let given = |seen: &Mutex<Seen>, code: u16| {
            let mut seen = lock(seen);
            seen.waiting.remove(&id);
            seen.calls.remove(&id);
            code
        };
        loop {
            if began.elapsed() > Duration::from_secs(5) {
                return Err(given(&self.seen, 408));
            }
            let _ = self.socket.send_to(&invite, at);
            let Ok(m) = rx.recv_timeout(Duration::from_millis(500)) else { continue };
            let mut m = m;
            while m.code().is_some_and(|c| c < 200) {
                let Ok(next) = rx.recv_timeout(Duration::from_secs(2)) else { return Err(given(&self.seen, 408)) };
                m = next;
            }
            let to = m.get("to").unwrap_or("").to_owned();
            let ack = ask("ACK", 1, &to).write();
            let _ = self.socket.send_to(&ack, at);
            let code = m.code().unwrap_or(500);
            let Some(sound) = (code == 200).then(|| sip::read_sound(&m.body)).flatten() else { return Err(given(&self.seen, code)) };
            *lock(&media.target()) = sound;
            // Kept for when the caller puts the phone down.
            lock(&self.seen).waiting.remove(&id);
            lock(&BYES).push((over.clone(), ask("BYE", 2, &to).write(), at, self.at));
            return Ok(Call::new(from.clone(), media, over));
        }
    }
}

type Bye = (Arc<AtomicBool>, Vec<u8>, SocketAddr, SocketAddr);
/// What each caller says when they put the phone down.
static BYES: Mutex<Vec<Bye>> = Mutex::new(Vec::new());

fn hang_up(socket: &UdpSocket, seen: &Mutex<Seen>) {
    let Ok(here) = socket.local_addr() else { return };
    let mut byes = lock(&BYES);
    byes.retain(|(over, bye, to, from)| {
        if *from != here || !over.load(Ordering::Relaxed) {
            return true;
        }
        // Not when the other end said so first.
        if lock(seen).calls.values().any(|o| Arc::ptr_eq(o, over)) {
            let _ = socket.send_to(bye, to);
        }
        false
    });
    lock(seen).calls.retain(|_, over| !over.load(Ordering::Relaxed));
}

impl Drop for Fake {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}
