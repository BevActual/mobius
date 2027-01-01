//! The phone lines of Messages: kept open while Mobius runs, and their calls answered with the voice and the AI the
//! person chose (apps/messages/phone.rs holds what is said and kept).
use super::*;
use crate::apps::messages::phone::{self, Helps};
use mobius_line::{Answer, Call, Line, RATE, State, line::Owner, line::Service};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};

/// How often what is needed to answer is looked at again.
const LOOK: Duration = Duration::from_secs(15);
/// Calls answered at the same time. One more goes to the phone service's own voicemail.
const AT_ONCE: u32 = 2;
/// Not ready is tried again this seldom, unless the voice chosen changes.
const AGAIN: Duration = Duration::from_secs(5 * 60);

/// One line that is open.
struct Open {
    line: Line,
    greeting: Arc<Greeting>,
}

/// What is said first, ready beforehand so that it comes at once. Without it no call is taken.
#[derive(Default)]
struct Greeting {
    name: String,
    sound: Mutex<Option<Arc<Vec<i16>>>>,
    /// The voice settings it was made with, when, and why it couldn't be.
    made: Mutex<Option<(String, std::time::Instant, Option<String>)>>,
    going: AtomicU32,
}

/// A call being answered, counted until it is let go: also when answering it panics, or the line would count it for ever
/// and leave every later call to the service.
struct Going<'a>(&'a AtomicU32);

impl<'a> Going<'a> {
    fn one_more(count: &'a AtomicU32) -> Self {
        count.fetch_add(1, Ordering::Relaxed);
        Self(count)
    }
}

impl Drop for Going<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

#[derive(Default)]
pub(super) struct Lines {
    open: Mutex<HashMap<String, Open>>,
}

struct Here(Arc<Bridge>);

impl Helps for Here {
    fn listen(&self, sound: &[i16]) -> Option<String> {
        self.0.phone_words(sound).ok()
    }

    fn speak(&self, text: &str) -> Option<Vec<i16>> {
        self.0.phone_sound(text).ok()
    }

    fn think(&self, system: &str, ask: &str, shape: &Value, most: Duration) -> Option<Value> {
        let b = self.0.clone();
        if b.core.status() != Status::Ready || !b.agent.settings()["configured"].as_bool().unwrap_or(false) {
            return None;
        }
        let job = crate::assistant::ask_each::Job {
            conversation: "phone".into(), system: system.into(),
            asks: vec![crate::assistant::ask_each::Ask { id: "say".into(), prompt: ask.into() }],
            max_tokens: Some(160), format: Some(("phone".into(), shape.clone())), ..Default::default()
        };
        // Whoever is on the phone can't wait for a slow model: what comes too late is let go.
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(b.ask_each(&job, &mut |_, _| {}));
        });
        let said = rx.recv_timeout(most).ok()?.ok()?.into_iter().next()?.1.ok()?;
        let (from, to) = (said.find('{')?, said.rfind('}')?);
        serde_json::from_str(said.get(from..=to)?).ok()
    }

    fn now(&self) -> i64 {
        crate::watching::now_ms()
    }
}

fn wav(sound: &[i16], rate: u32) -> Vec<u8> {
    let bytes = u32::try_from(sound.len() * 2).unwrap_or(u32::MAX);
    let mut out = Vec::with_capacity(44 + sound.len() * 2);
    out.extend(b"RIFF");
    out.extend((36 + bytes).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1, 0, 1, 0]);
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend([2, 0, 16, 0]);
    out.extend(b"data");
    out.extend(bytes.to_le_bytes());
    out.extend(sound.iter().flat_map(|s| s.to_le_bytes()));
    out
}

impl Bridge {
    /// What was said on the line, in words, by whoever listens in Mobius.
    fn phone_words(&self, sound: &[i16]) -> Result<String, String> {
        let heard = self.listen(&wav(&mobius_line::g711::at_rate(sound, RATE, 16_000), 16_000), "audio/wav", None);
        if heard["ok"] == true { Ok(heard["text"].as_str().unwrap_or("").to_owned()) } else { Err(heard["error"].as_str().unwrap_or("Listening did not work.").to_owned()) }
    }

    fn phone_sound(&self, text: &str) -> Result<Vec<i16>, String> {
        use base64::Engine as _;
        let said = self.speak(text);
        let audio = said["audio"].as_str().ok_or_else(|| said["error"].as_str().unwrap_or("Speaking did not work.").to_owned())?;
        let (kind, data) = audio.split_once(";base64,").ok_or("The voice gave no sound.")?;
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "The voice gave no sound.")?;
        let name = if kind.contains("wav") { "said.wav" } else { "said.mp3" };
        let sound = mobius_audio::hear::decode::read(&bytes, name)?.sound;
        // As loud as a voice on the phone is: neither a whisper nor cut off at the top.
        let top = sound.left.iter().fold(0f32, |m, s| m.max(s.abs())).max(0.01);
        #[allow(clippy::cast_possible_truncation)]
        let loud: Vec<i16> = sound.left.iter().map(|s| (s / top * 20_000.0) as i16).collect();
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        Ok(mobius_line::g711::at_rate(&loud, sound.rate as u32, RATE))
    }

    fn voice_chosen(&self) -> String {
        let p = lock(&self.preferences).get();
        ["listenWith", "listenFallback", "listenUrl", "dictationModel", "listenModel", "speakWith", "speakFallback", "speakUrl", "speakModel", "speakVoice", "speakSpeed"].iter().map(|k| p[*k].to_string()).collect::<Vec<_>>().join("|") + if self.only_here.is_on() { "|here" } else { "" }
    }

    /// Opens the lines set up, and looks after them for as long as the bridge lives.
    pub(super) fn start_phones(self: &Arc<Self>) {
        let names = Arc::downgrade(self);
        self.messages.calls.use_names(Box::new(move || names.upgrade().map(|b| b.contacts.all(None).into_iter().flat_map(|c| { let name = c.name; c.phones.into_iter().map(move |p| (p.value, name.clone())) }).collect()).unwrap_or_default()));
        for (id, signs_in) in self.messages.phones() {
            self.open_phone(&id, &signs_in);
        }
        let weak = Arc::downgrade(self);
        std::thread::spawn(move || {
            while let Some(bridge) = weak.upgrade() {
                bridge.look_at_phones();
                drop(bridge);
                std::thread::sleep(LOOK);
            }
        });
    }

    fn open_phone(self: &Arc<Self>, id: &str, signs_in: &Value) {
        let text = |k: &str| signs_in[k].as_str().unwrap_or("").to_owned();
        let greeting = Arc::new(Greeting { name: text("name"), ..Greeting::default() });
        let (may, call, state) = (greeting.clone(), (Arc::downgrade(self), greeting.clone(), id.to_owned()), (Arc::downgrade(self), id.to_owned()));
        let owner = Owner {
            may: Box::new(move || if lock(&may.sound).is_some() && may.going.load(Ordering::Relaxed) < AT_ONCE { Answer::Take } else { Answer::Leave }),
            call: Arc::new(move |c| {
                if let Some(b) = call.0.upgrade() {
                    b.take_call(&call.2, &call.1, c);
                }
            }),
            state: Box::new(move |_| {
                // On a thread of its own: closing a line waits for this one.
                let (weak, id) = (state.0.clone(), state.1.clone());
                std::thread::spawn(move || { if let Some(b) = weak.upgrade() { b.say_phone_state(&id); } });
            }),
        };
        let line = Line::open(Service { server: text("server"), user: text("user"), password: text("password") }, owner);
        let was = lock(&self.lines.open).insert(id.to_owned(), Open { line, greeting });
        // Closed out of the lock: it waits for its thread.
        drop(was);
    }

    /// Closes a line. Calls no longer come here.
    pub(super) fn close_phone(&self, id: &str) {
        let was = lock(&self.lines.open).remove(id);
        drop(was);
    }

    /// Makes each greeting anew when the voice chosen changed, and tries again when it could not be made.
    fn look_at_phones(&self) {
        let all: Vec<(String, Arc<Greeting>)> = lock(&self.lines.open).iter().map(|(id, o)| (id.clone(), o.greeting.clone())).collect();
        for (id, greeting) in all {
            let chosen = self.voice_chosen();
            let good = lock(&greeting.made).as_ref().is_some_and(|(with, when, problem)| *with == chosen && (problem.is_none() || when.elapsed() < AGAIN));
            if good {
                continue;
            }
            // Said and heard back once: both are needed, and both are then loaded for the first call.
            let tried = self.phone_sound(&phone::greeting(&greeting.name)).and_then(|s| self.phone_words(&s).map(|_| s));
            let (sound, problem) = match tried {
                Ok(s) => (Some(Arc::new(s)), None),
                Err(e) => (None, Some(e)),
            };
            *lock(&greeting.sound) = sound;
            *lock(&greeting.made) = Some((chosen, std::time::Instant::now(), problem));
            self.say_phone_state(&id);
        }
    }

    /// What keeps a line from answering, shown with its account.
    fn say_phone_state(&self, id: &str) {
        let problem = {
            let open = lock(&self.lines.open);
            let Some(o) = open.get(id) else { return };
            match o.line.state() {
                State::Problem(p) => Some(p),
                _ => lock(&o.greeting.made).as_ref().and_then(|(_, _, p)| p.clone()).map(|p| format!("Calls are not answered yet. {p}")),
            }
        };
        self.messages.set_problem(id, problem);
        (self.emit)("mobius:messages-changed", json!({ "account": id, "channel": null }));
    }

    fn take_call(self: &Arc<Self>, id: &str, greeting: &Greeting, call: Call) {
        let Some(hello) = lock(&greeting.sound).clone() else { return };
        let Some(line) = self.messages.phone_line(id) else { return };
        let going = Going::one_more(&greeting.going);
        self.warm_voice();
        let mut kept = phone::answer(call, &greeting.name, &hello, &Here(self.clone()));
        drop(going);
        kept.line = line;
        if let Err(e) = self.messages.calls.keep(kept) {
            self.messages.set_problem(id, Some(e));
        }
        (self.emit)("mobius:messages-changed", json!({ "account": id, "channel": null }));
    }

    /// Signs in to a phone service and keeps the line once it let us in.
    pub(super) fn add_phone(&self, asked: &Value) -> Result<Value, String> {
        let text = |k: &str, what: &str| asked[k].as_str().map(str::trim).filter(|t| !t.is_empty() && t.len() <= 200).map(str::to_owned).ok_or_else(|| format!("Type {what}."));
        let plain = |t: String| if t.contains(|c: char| c.is_control() || c.is_whitespace() || "<>\"@;/".contains(c)) { Err("The server and the user name are one word each, as the phone service shows them.".to_owned()) } else { Ok(t) };
        let server = plain(text("server", "the phone service’s server")?.trim_start_matches("sip:").to_owned())?;
        let user = plain(text("user", "the user name")?)?;
        let (password, name) = (text("password", "the password")?, text("name", "what Mobius should call you")?);
        let service = Service { server: server.clone(), user: user.clone(), password: password.clone() };
        // Calls that come while it is tried are left to the service.
        let trial = Line::open(service, Owner { may: Box::new(|| Answer::Leave), call: Arc::new(|_| {}), state: Box::new(|_| {}) });
        let until = std::time::Instant::now() + Duration::from_secs(12);
        loop {
            match trial.state() {
                State::Ready => break,
                State::Problem(p) => return Err(p.replace(" Mobius goes on trying.", "")),
                State::Starting if std::time::Instant::now() > until => return Err(format!("{server} does not answer.")),
                State::Starting => std::thread::sleep(Duration::from_millis(50)),
            }
        }
        drop(trial);
        let signs_in = json!({ "server": server, "user": user, "password": password, "name": name });
        let kept = self.messages.keep_phone(&signs_in)?;
        if let (Some(id), Some(me)) = (kept["id"].as_str(), self.me.get().and_then(std::sync::Weak::upgrade)) {
            me.open_phone(id, &signs_in);
            // Whether it can answer is found out while the person reads that it is connected.
            std::thread::spawn(move || me.look_at_phones());
        }
        Ok(kept)
    }

    /// The calls that wait for the person, from every line, for Needs you.
    pub(super) fn calls_waiting(&self) -> Value {
        Value::Array(self.messages.phones().into_iter().filter_map(|(id, _)| self.messages.phone_line(&id).map(|line| (id, line))).flat_map(|(id, line)| self.messages.calls.waiting(&id, &line)).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_that_panics_is_not_counted_for_ever() {
        let count = AtomicU32::new(0);
        let fell = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _going = Going::one_more(&count);
            assert_eq!(count.load(Ordering::Relaxed), 1);
            panic!("on a call");
        }));
        assert!(fell.is_err());
        assert_eq!(count.load(Ordering::Relaxed), 0);
    }
}
