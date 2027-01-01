//! The line itself: signs in to the phone service and stays signed in, and takes the calls it passes on.
//!
//! One thread does all of it over one connection, to the service only: nobody else's packets are read. Sign-in is by
//! proof, so the password itself is never sent. Calls and their sound are not sealed, as on any ordinary phone line.

use crate::call::Call;
use crate::media::Media;
use crate::sip::{self, Message, Sound};
use std::collections::HashMap;
use std::net::{SocketAddr, ToSocketAddrs, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Asked for each time; the service may give less.
const SIGNED_IN_FOR: u64 = 300;
/// Said so that whatever stands between keeps the way open.
const STILL_HERE: Duration = Duration::from_secs(25);
/// No answer to a sign-in in this long, sent again meanwhile.
const NO_ANSWER: Duration = Duration::from_secs(8);
/// A wrong password is tried again this seldom: a service shuts out who keeps guessing.
const REFUSED_WAIT: Duration = Duration::from_secs(15 * 60);
/// An answer to a call that nobody took note of in this long.
const NEVER_TAKEN: Duration = Duration::from_secs(20);
const TICK: Duration = Duration::from_millis(40);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Where to sign in, and as whom.
#[derive(Clone)]
pub struct Service {
    /// `sip.example.com`, with `:5060` or another port when it isn't that one.
    pub server: String,
    pub user: String,
    pub password: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum State {
    Starting,
    Ready,
    /// In the person's words. The line goes on trying.
    Problem(String),
}

/// What to do with a call that comes in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    Take,
    /// The service then does what it does when nobody answers, such as its own voicemail.
    Leave,
}

pub struct Line {
    stop: Arc<AtomicBool>,
    state: Arc<Mutex<State>>,
    thread: Option<std::thread::JoinHandle<()>>,
}

/// What the owner of a line does for it.
pub struct Owner {
    pub may: Box<dyn Fn() -> Answer + Send>,
    /// A call that was answered. Runs on a thread of its own.
    pub call: Arc<dyn Fn(Call) + Send + Sync>,
    pub state: Box<dyn Fn(&State) + Send>,
}

impl Line {
    pub fn open(service: Service, owner: Owner) -> Line {
        let (stop, state) = (Arc::<AtomicBool>::default(), Arc::new(Mutex::new(State::Starting)));
        let desk = Desk { service, owner, stop: stop.clone(), state: state.clone() };
        Line { stop, state, thread: Some(std::thread::spawn(move || desk.run())) }
    }

    pub fn state(&self) -> State {
        lock(&self.state).clone()
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

/// A call going on, as the service knows it.
struct Dialog {
    /// Our answer, said again until it was taken note of.
    answer: Vec<u8>,
    branch: String,
    taken: bool,
    again: (Instant, Duration),
    since: Instant,
    over: Arc<AtomicBool>,
    sound: Arc<Mutex<Sound>>,
    sdp: String,
    tag: String,
    ours: String,
    theirs: String,
    /// Where to send word to, and through whom.
    target: String,
    routes: Vec<String>,
    /// Our word that it is over, until it is answered.
    bye: Option<(Vec<u8>, u32, Instant)>,
}

struct Desk {
    service: Service,
    owner: Owner,
    stop: Arc<AtomicBool>,
    state: Arc<Mutex<State>>,
}

/// A connection to the service and what is going on over it.
struct Link {
    socket: UdpSocket,
    local: SocketAddr,
    /// How the service sees us, which a router may have changed.
    seen: SocketAddr,
    calls: HashMap<String, Dialog>,
    register: Register,
}

struct Register {
    id: String,
    tag: String,
    number: u32,
    sent: Option<(Vec<u8>, Instant, Instant)>,
    proved: bool,
    due: Instant,
}

enum Ended {
    Stopped,
    /// Try again after this long.
    Again(Duration),
}

impl Desk {
    fn say(&self, state: State) {
        let mut now = lock(&self.state);
        if *now != state {
            *now = state.clone();
            drop(now);
            (self.owner.state)(&state);
        }
    }

    fn run(self) {
        let mut tries = 0u32;
        loop {
            match self.connect().map(|link| self.attend(link, &mut tries)) {
                Ok(Ended::Stopped) => return,
                Ok(Ended::Again(wait)) => {
                    if self.rest(wait) {
                        return;
                    }
                }
                Err(why) => {
                    self.say(State::Problem(why));
                    tries += 1;
                    if self.rest(backoff(tries)) {
                        return;
                    }
                }
            }
        }
    }

    /// True when the line was closed meanwhile.
    fn rest(&self, wait: Duration) -> bool {
        let until = Instant::now() + wait;
        while Instant::now() < until {
            if self.stop.load(Ordering::Relaxed) {
                return true;
            }
            std::thread::sleep(TICK);
        }
        self.stop.load(Ordering::Relaxed)
    }

    fn connect(&self) -> Result<Link, String> {
        let server = self.service.server.trim();
        let with_port = if server.rsplit_once(':').is_some_and(|(_, p)| p.parse::<u16>().is_ok()) { server.to_owned() } else { format!("{server}:5060") };
        let at = with_port.to_socket_addrs().ok().and_then(|mut a| { let all: Vec<_> = a.by_ref().collect(); all.iter().find(|a| a.is_ipv4()).or(all.first()).copied() }).ok_or_else(|| format!("Could not reach {server}. Check its name and your connection."))?;
        let socket = UdpSocket::bind(if at.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" }).and_then(|s| {
            // From here on only the service is heard.
            s.connect(at)?;
            s.set_read_timeout(Some(TICK))?;
            Ok(s)
        });
        let socket = socket.map_err(|_| format!("Could not reach {server}. Check your connection."))?;
        let local = socket.local_addr().map_err(|e| e.to_string())?;
        let register = Register { id: sip::token(), tag: sip::token(), number: 0, sent: None, proved: false, due: Instant::now() };
        Ok(Link { socket, local, seen: local, calls: HashMap::new(), register })
    }

    fn host(&self) -> &str {
        let s = self.service.server.trim();
        s.rsplit_once(':').filter(|(_, p)| p.parse::<u16>().is_ok()).map_or(s, |(h, _)| h)
    }

    fn sign_in(&self, link: &mut Link, asked: Option<&sip::Challenge>, seconds: u64) {
        let (host, user) = (self.host(), &self.service.user);
        let to = format!("sip:{host}");
        link.register.number += 1;
        let mut m = link.ask("REGISTER", &to)
            .with("from", format!("<sip:{user}@{host}>;tag={}", link.register.tag))
            .with("to", format!("<sip:{user}@{host}>"))
            .with("call-id", link.register.id.clone())
            .with("cseq", format!("{} REGISTER", link.register.number))
            .with("contact", format!("<sip:{user}@{}>", link.seen))
            .with("expires", seconds.to_string());
        if let Some(c) = asked {
            let (name, value) = sip::proof(c, user, &self.service.password, "REGISTER", &to, &sip::token());
            m = m.with(name, value);
        }
        let (m, now) = (m.write(), Instant::now());
        let _ = link.socket.send(&m);
        link.register.proved = asked.is_some();
        link.register.sent = Some((m, now, now));
    }

    fn attend(&self, mut link: Link, tries: &mut u32) -> Ended {
        let mut buf = vec![0u8; sip::MOST];
        let (mut beat, mut looked) = (Instant::now(), std::time::SystemTime::now());
        loop {
            if self.stop.load(Ordering::Relaxed) {
                for id in link.calls.keys().cloned().collect::<Vec<_>>() {
                    link.end(&id);
                }
                // Signed out, so a call isn't sent to a computer that won't take it.
                if matches!(*lock(&self.state), State::Ready) {
                    self.sign_out(&mut link, &mut buf);
                }
                return Ended::Stopped;
            }
            // The computer slept: what the service knew of us may be gone.
            let now = std::time::SystemTime::now();
            if now.duration_since(looked).is_ok_and(|d| d > Duration::from_secs(30)) {
                return Ended::Again(Duration::ZERO);
            }
            looked = now;
            if link.register.sent.is_none() && Instant::now() >= link.register.due {
                self.sign_in(&mut link, None, SIGNED_IN_FOR);
            }
            if let Some((m, first, last)) = &mut link.register.sent {
                if first.elapsed() > NO_ANSWER {
                    self.say(State::Problem(format!("{} does not answer. Mobius goes on trying.", self.host())));
                    *tries += 1;
                    return Ended::Again(backoff(*tries));
                }
                if last.elapsed() > Duration::from_secs(1) {
                    let _ = link.socket.send(m);
                    *last = Instant::now();
                }
            }
            if beat.elapsed() > STILL_HERE {
                let _ = link.socket.send(b"\r\n\r\n");
                beat = Instant::now();
            }
            link.look_after_calls();
            let Ok(n) = link.socket.recv(&mut buf) else { continue };
            let Some(m) = Message::read(&buf[..n]) else { continue };
            if m.code().is_some() {
                if let Some(wait) = self.answered(&mut link, &m, tries) {
                    return Ended::Again(wait);
                }
            } else {
                self.asked(&mut link, &m);
            }
        }
    }

    fn sign_out(&self, link: &mut Link, buf: &mut [u8]) {
        self.sign_in(link, None, 0);
        let until = Instant::now() + Duration::from_millis(600);
        while Instant::now() < until {
            let Some(m) = link.socket.recv(buf).ok().and_then(|n| Message::read(&buf[..n])) else { continue };
            if m.get("call-id") != Some(&link.register.id) {
                continue;
            }
            match (m.code(), sip::challenge(&m)) {
                (Some(401 | 407), Some(c)) if !link.register.proved => self.sign_in(link, Some(&c), 0),
                _ => return,
            }
        }
    }

    /// An answer to something we asked. Gives how long to wait when the line has to start over.
    fn answered(&self, link: &mut Link, m: &Message, tries: &mut u32) -> Option<Duration> {
        let (code, (number, method)) = (m.code()?, m.sequence()?);
        let id = m.get("call-id")?;
        if method == "BYE" {
            if code >= 200 && link.calls.get(id).is_some_and(|d| d.bye.as_ref().is_some_and(|(_, n, _)| *n == number)) {
                link.calls.remove(id);
            }
            return None;
        }
        if method != "REGISTER" || id != link.register.id || number != link.register.number || code < 200 {
            return None;
        }
        // How we look from the service's side: what it is to call us by.
        if let Some(via) = m.get("via") {
            let ip = sip::param(via, "received").and_then(|r| r.parse().ok()).unwrap_or(link.local.ip());
            let port = sip::param(via, "rport").and_then(|p| p.parse().ok()).unwrap_or(link.local.port());
            let seen = SocketAddr::new(ip, port);
            if seen != link.seen {
                link.seen = seen;
                if code < 300 {
                    self.sign_in(link, None, SIGNED_IN_FOR);
                    return None;
                }
            }
        }
        link.register.sent = None;
        match code {
            200..=299 => {
                let given = m.all("contact").find(|c| c.contains(&link.seen.to_string())).and_then(|c| sip::param(c, "expires")).or_else(|| m.get("expires")).and_then(|e| e.parse().ok()).unwrap_or(SIGNED_IN_FOR);
                link.register.due = Instant::now() + Duration::from_secs((given / 2).clamp(15, SIGNED_IN_FOR / 2));
                *tries = 0;
                self.say(State::Ready);
                None
            }
            401 | 407 if !link.register.proved => {
                match sip::challenge(m) {
                    Some(c) => self.sign_in(link, Some(&c), SIGNED_IN_FOR),
                    None => {
                        self.say(State::Problem(format!("{} asks for a kind of sign-in Mobius does not know.", self.host())));
                        return Some(REFUSED_WAIT);
                    }
                }
                None
            }
            401 | 403 | 404 | 407 => {
                self.say(State::Problem(format!("{} did not accept the user name or password.", self.host())));
                Some(REFUSED_WAIT)
            }
            _ => {
                self.say(State::Problem(format!("{} can’t sign the phone in right now ({code}). Mobius goes on trying.", self.host())));
                *tries += 1;
                Some(backoff(*tries))
            }
        }
    }

    /// The service asks something of us.
    fn asked(&self, link: &mut Link, m: &Message) {
        let (Some(method), Some(id)) = (m.method(), m.get("call-id")) else { return };
        let known = link.calls.get(id).map(|d| d.tag.clone());
        let plain = |code: u16, reason: &str| {
            let _ = link.socket.send(&Message::answer(m, code, reason, known.as_deref().unwrap_or("none")).write());
        };
        match (method, known.is_some()) {
            ("INVITE", false) => self.ring(link, m, id),
            ("INVITE", true) => link.again(m, id),
            ("ACK", true) => {
                if let Some(d) = link.calls.get_mut(id) {
                    d.taken = true;
                }
            }
            ("ACK", false) => {}
            ("BYE", true) => {
                plain(200, "OK");
                if let Some(d) = link.calls.remove(id) {
                    d.over.store(true, Ordering::Relaxed);
                }
            }
            // Answered at once, so there is nothing left to call off: they end it with a BYE.
            ("CANCEL", true) | ("OPTIONS", _) | ("NOTIFY" | "INFO" | "UPDATE", true) => plain(200, "OK"),
            ("BYE" | "CANCEL" | "NOTIFY" | "INFO" | "UPDATE", false) => plain(481, "No such call"),
            _ => plain(501, "Not done here"),
        }
    }

    fn ring(&self, link: &mut Link, m: &Message, id: &str) {
        let tag = sip::token();
        let no = |link: &Link, code: u16, reason: &str| {
            let _ = link.socket.send(&Message::answer(m, code, reason, &tag).write());
        };
        // One inside a call we don't know.
        if m.get("to").and_then(sip::tag_of).is_some() {
            return no(link, 481, "No such call");
        }
        let Some(sound) = sip::read_sound(&m.body) else { return no(link, 488, "No sound in common") };
        if (self.owner.may)() == Answer::Leave {
            return no(link, 480, "Nobody can answer now");
        }
        let _ = link.socket.send(&Message::answer(m, 180, "Ringing", &tag).write());
        let over = Arc::<AtomicBool>::default();
        let Ok(media) = Media::open(link.local.ip(), sound, over.clone()) else { return no(link, 480, "No way for the sound") };
        // Behind a router the sound's own port can't be known; the service sends it back to where ours came from.
        let sdp = sip::write_sound(media.at, sound.law, 1);
        let answer = Message::answer(m, 200, "OK", &tag).with("contact", format!("<sip:{}@{}>", self.service.user, link.seen)).with("allow", "INVITE, ACK, BYE, CANCEL, OPTIONS").saying("application/sdp", sdp.clone()).write();
        let _ = link.socket.send(&answer);
        let now = Instant::now();
        let first = |name: &str| m.get(name).unwrap_or("").to_owned();
        link.calls.insert(id.to_owned(), Dialog {
            answer,
            branch: m.branch().to_owned(),
            taken: false,
            again: (now, Duration::from_millis(500)),
            since: now,
            over: over.clone(),
            sound: media.target(),
            sdp,
            ours: format!("{};tag={tag}", first("to")),
            theirs: first("from"),
            target: m.get("contact").map_or_else(|| sip::address(&first("from")).to_owned(), |c| sip::address(c).to_owned()),
            routes: m.all("record-route").map(str::to_owned).collect(),
            tag,
            bye: None,
        });
        let (call, take) = (Call::new(sip::caller(m), media, over), self.owner.call.clone());
        std::thread::spawn(move || take(call));
    }
}

fn backoff(tries: u32) -> Duration {
    Duration::from_secs((5u64 << tries.min(6)).min(300))
}

impl Link {
    fn ask(&self, method: &str, to: &str) -> Message {
        Message::request(method, to)
            .with("via", format!("SIP/2.0/UDP {};branch=z9hG4bK{};rport", self.local, sip::token()))
            .with("max-forwards", "70")
            .with("user-agent", "Mobius")
    }

    /// The same call asked about again: our answer lost, or the sound going elsewhere.
    fn again(&mut self, m: &Message, id: &str) {
        let Some(d) = self.calls.get_mut(id) else { return };
        if m.branch() != d.branch {
            d.branch = m.branch().to_owned();
            if let Some(s) = sip::read_sound(&m.body) {
                *lock(&d.sound) = s;
            }
            d.answer = Message::answer(m, 200, "OK", &d.tag).with("contact", format!("<sip:{}>", self.seen)).saying("application/sdp", d.sdp.clone()).write();
            (d.taken, d.since, d.again) = (false, Instant::now(), (Instant::now(), Duration::from_millis(500)));
        }
        let _ = self.socket.send(&d.answer);
    }

    fn look_after_calls(&mut self) {
        let now = Instant::now();
        let mut ended = Vec::new();
        for (id, d) in &mut self.calls {
            if let Some((bye, _, sent)) = &d.bye {
                // Said for the last time a while ago: nobody is there to answer.
                if sent.elapsed() > Duration::from_secs(5) {
                    ended.push((id.clone(), true));
                } else if now >= d.again.0 {
                    let _ = self.socket.send(bye);
                    d.again = (now + d.again.1, d.again.1 * 2);
                }
                continue;
            }
            if !d.taken && now >= d.again.0 + d.again.1 {
                let _ = self.socket.send(&d.answer);
                d.again = (now, (d.again.1 * 2).min(Duration::from_secs(4)));
            }
            if d.over.load(Ordering::Relaxed) || (!d.taken && d.since.elapsed() > NEVER_TAKEN) {
                ended.push((id.clone(), false));
            }
        }
        for (id, gone) in ended {
            if gone { self.calls.remove(&id); } else { self.end(&id); }
        }
    }

    /// Tells the service the call is over.
    fn end(&mut self, id: &str) {
        let Some(d) = self.calls.get(id) else { return };
        if d.bye.is_some() {
            return;
        }
        d.over.store(true, Ordering::Relaxed);
        let mut m = self.ask("BYE", &d.target).with("from", d.ours.clone()).with("to", d.theirs.clone()).with("call-id", id).with("cseq", "1 BYE");
        for r in &d.routes {
            m = m.with("route", r.clone());
        }
        let m = m.write();
        let _ = self.socket.send(&m);
        if let Some(d) = self.calls.get_mut(id) {
            let now = Instant::now();
            d.again = (now + Duration::from_millis(500), Duration::from_secs(1));
            d.bye = Some((m, 1, now));
        }
    }
}
