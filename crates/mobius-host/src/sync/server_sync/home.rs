//! One switch keeps a person's computers in step (docs/design/one-switch.md). The first computer runs the Mobius
//! server inside Mobius and lets the others in with a code; everything else (the rounds, merging, news) is as with a
//! server set up by hand, reached at an address on this computer that `mobius-computers` carries to the other one.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, MutexGuard, PoisonError};

use mobius_computers::{Hub, HubOptions, Line, Standing};
use mobius_sync::key::VaultKey;
use mobius_sync::remote::{HttpRemote, Remote};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Config, Res, SECRET, ServerSync, now_ms};

/// This computer's own key on the line.
const COMPUTER: &str = "server-sync:computer";
/// The most the sealed copy may take. It is on the person's own disk, so the disk is the limit.
const ROOM: u64 = 1 << 50;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Home {
    /// This is the computer the others are kept in step through.
    first: bool,
    /// What this computer and the first one are called.
    me: String,
    name: String,
    /// On the first computer: the port to ask for again. On the others: the first one's key, and where it last was.
    #[serde(default)]
    port: u16,
    #[serde(default)]
    hub: String,
    #[serde(default)]
    at: Vec<SocketAddr>,
    /// Why it is over for this computer: "removed" or "ended" on the first one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) over: Option<String>,
}

pub(super) enum Link {
    /// Dropped in this order: the line first, then the server behind it.
    First(Hub, mobius_server::Running),
    Other(Line),
}

impl Link {
    fn base(&self) -> String {
        match self {
            Link::First(_, server) => format!("http://{}", server.addr),
            Link::Other(line) => format!("http://{}", line.addr()),
        }
    }
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<[u8; 32]> {
    let b: Vec<u8> = (0..s.len()).step_by(2).filter_map(|i| s.get(i..i + 2).and_then(|b| u8::from_str_radix(b, 16).ok())).collect();
    b.try_into().ok()
}

impl ServerSync {
    fn home_dir(&self) -> PathBuf {
        self.state_dir.with_file_name("server-sync-home")
    }

    fn link(&self) -> MutexGuard<'_, Option<Link>> {
        self.link.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn home(&self) -> Option<Home> {
        self.lock().config.as_ref().and_then(|c| c.home.clone())
    }

    /// An error saying `why` when the computers are kept in step by the switch.
    pub(super) fn not_home(&self, why: &str) -> Res<()> {
        if self.home().is_some() { Err(why.into()) } else { Ok(()) }
    }

    /// Changes what is kept about the switch, if it is still on.
    fn keep_home(&self, change: impl FnOnce(&mut Home)) {
        let mut i = self.lock();
        if let Some(c) = i.config.as_mut()
            && let Some(h) = c.home.as_mut()
        {
            change(h);
            let c = c.clone();
            // Losing it costs a slower start next time.
            let _ = self.save(Some(&c));
        }
    }

    fn computer_key(&self) -> Res<[u8; 32]> {
        self.secrets.get(COMPUTER).as_deref().and_then(unhex).ok_or_else(|| "This computer's own key is missing. Turn this off, and on again.".to_string())
    }

    /// Where the server is reached from this computer, opening the line when it isn't yet.
    pub(super) fn base(&self, config: &Config) -> Res<String> {
        let Some(home) = &config.home else { return Ok(config.address.clone()) };
        let mut link = self.link();
        if let Some(l) = link.as_ref() {
            return Ok(l.base());
        }
        let l = if home.first { self.open_first(home, &self.key()?, None)? } else { Link::Other(Line::open(&self.computer_key()?, &home.hub, &home.at)?) };
        let base = l.base();
        let port = if let Link::First(hub, _) = &l { Some(hub.port()) } else { None };
        *link = Some(l);
        drop(link);
        if let Some(port) = port.filter(|p| *p != home.port) {
            self.keep_home(|h| h.port = port);
        }
        Ok(base)
    }

    /// Starts the server and lets the others reach it. `invite` lets this computer make its vault the first time.
    fn open_first(&self, home: &Home, key: &VaultKey, invite: Option<String>) -> Res<Link> {
        // Asked for first: when it is gone the switch was just turned off, and nothing may be made again.
        let mine = self.computer_key()?;
        let dir = self.home_dir();
        std::fs::create_dir_all(&dir).map_err(|e| format!("The folder for your computers' copy couldn't be made: {e}"))?;
        let store = mobius_server::store::Store::open(&dir.join("mobius-server.sqlite"), ROOM).map_err(|e| format!("The copy for your other computers couldn't be opened: {e:?}"))?;
        // Nobody else makes a vault here: a code nobody is told.
        let invite = match invite {
            Some(i) => i,
            None => mobius_sync::key::new_token()?,
        };
        let server = mobius_server::run_here(store, mobius_server::Config { invite: Some(invite), ..Default::default() }).map_err(|e| format!("The server for your other computers couldn't start: {e}"))?;
        let hub = Hub::open(HubOptions { key: mine, port: home.port, name: home.me.clone(), file: dir.join("computers.json"), server: server.addr, give: key.as_bytes().to_vec() })?;
        Ok(Link::First(hub, server))
    }

    /// When Mobius opens: the first computer answers the others at once, even while its own rounds are paused.
    pub(super) fn open_home(self: &Arc<Self>) {
        if !self.home().is_some_and(|h| h.first) {
            return;
        }
        let me = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("mobius-computers-open".into()).spawn(move || {
            if let Some(s) = me.upgrade()
                && let Some(c) = s.lock().config.clone()
            {
                // What went wrong shows with the next round, which tries again.
                let _ = s.base(&c);
            }
        });
    }

    fn may_start(&self) -> Res<()> {
        if self.lock().config.is_some() {
            return Err("Sync is already on. Turn it off first.".into());
        }
        if !self.secrets.available() {
            return Err("This computer has no secret store to keep the key in, so this can't be turned on.".into());
        }
        Ok(())
    }

    /// Turns the switch on here: this becomes the computer the others are kept in step through.
    pub fn keep_in_step(self: &Arc<Self>, name: &str) -> Res<Value> {
        self.may_start()?;
        let dir = self.home_dir();
        // Left by a run that was cut off while turning off.
        let _ = std::fs::remove_dir_all(&dir);
        let key = VaultKey::generate()?;
        let home = Home { first: true, me: name.into(), name: name.into(), ..Home::default() };
        let done = self.put_keys(&key, &mobius_computers::new_key()?).and_then(|()| {
            let invite = mobius_sync::key::new_token()?;
            let link = self.open_first(&home, &key, Some(invite.clone()))?;
            HttpRemote::new(&link.base(), &key.vault_id(), &key.token())?.join(Some(&invite))?;
            let port = if let Link::First(hub, _) = &link { hub.port() } else { 0 };
            self.begin(Home { port, ..home }, link)
        });
        if done.is_err() {
            self.forget_keys();
            let _ = std::fs::remove_dir_all(&dir);
        }
        done
    }

    /// The name of the computer on this network that shows this code, before joining it.
    pub fn find_computer(&self, code: &str) -> Res<Value> {
        Ok(json!({ "name": mobius_computers::look(code)? }))
    }

    /// Joins the computer that shows this code.
    pub fn join_computer(self: &Arc<Self>, code: &str, name: &str) -> Res<Value> {
        self.may_start()?;
        let mine = mobius_computers::new_key()?;
        let joined = mobius_computers::join(code, &mine, name)?;
        let key = VaultKey::from_bytes(joined.given.as_slice().try_into().map_err(|_| "What the other computer gave isn't a key.")?);
        let done = self.put_keys(&key, &mine).and_then(|()| {
            let line = Line::open(&mine, &joined.hub, &joined.at)?;
            self.begin(Home { me: name.into(), name: joined.name, hub: joined.hub, at: joined.at, ..Home::default() }, Link::Other(line))
        });
        if done.is_err() {
            self.forget_keys();
        }
        done
    }

    fn put_keys(&self, vault: &VaultKey, computer: &[u8; 32]) -> Res<()> {
        if self.secrets.put(SECRET, &hex(vault.as_bytes())) && self.secrets.put(COMPUTER, &hex(computer)) { Ok(()) } else { Err("The key could not be kept in this computer's secret store.".into()) }
    }

    fn forget_keys(&self) {
        self.secrets.delete(SECRET);
        self.secrets.delete(COMPUTER);
    }

    /// Keeps the settings and starts the rounds. The first one runs on its own: with many files it takes a while.
    fn begin(self: &Arc<Self>, home: Home, link: Link) -> Res<Value> {
        let _ = std::fs::remove_dir_all(&self.state_dir);
        std::fs::create_dir_all(&self.state_dir).map_err(|e| format!("could not make the sync folder: {e}"))?;
        let config = Config { address: String::new(), since: now_ms(), paused: false, home: Some(home) };
        self.save(Some(&config))?;
        *self.link() = Some(link);
        {
            let mut i = self.lock();
            i.config = Some(config);
            i.generation += 1;
            i.state = "syncing".into();
            i.message = None;
            i.last_sync = None;
            i.failures = 0;
            i.next = 0;
            i.now = true;
        }
        self.start();
        self.wake.notify_all();
        self.tell();
        Ok(self.status())
    }

    /// A code for one more computer (first computer only).
    pub fn computer_code(&self) -> Res<Value> {
        let config = self.lock().config.clone().ok_or("Keeping your computers in step is off.")?;
        self.base(&config)?;
        match self.link().as_ref() {
            Some(Link::First(hub, _)) => hub.code().map(|(code, until)| json!({ "code": code, "until": until })),
            _ => Err("Show the code on the computer the others are kept in step through.".into()),
        }
    }

    pub fn cancel_computer_code(&self) -> Res<Value> {
        if let Some(Link::First(hub, _)) = self.link().as_ref() {
            hub.cancel_code();
        }
        Ok(json!({ "ok": true }))
    }

    /// Takes a computer off the list: it stops at once and needs a new code to come back. Its files stay on it.
    pub fn remove_computer(&self, id: &str) -> Res<Value> {
        if let Some(Link::First(hub, _)) = self.link().as_ref() {
            hub.remove(id)?;
        }
        self.tell();
        Ok(self.status())
    }

    /// For Settings: who this computer is kept in step with. Null when the switch is off.
    pub(super) fn home_status(&self) -> Value {
        let (home, unsent) = {
            let i = self.lock();
            (i.config.as_ref().and_then(|c| c.home.clone()), i.unsent)
        };
        let Some(h) = home else { return Value::Null };
        let computers = match self.link().as_ref() {
            Some(Link::First(hub, _)) => hub.computers(),
            _ => Vec::new(),
        };
        let list: Vec<Value> = computers.into_iter().map(|c| json!({ "id": c.id, "name": c.name, "seen": c.seen, "here": c.here })).collect();
        json!({ "first": h.first, "me": h.me, "name": h.name, "computers": list, "waiting": unsent, "over": h.over })
    }

    /// After a try: keeps where the first computer was found, and whether it said this one is out.
    pub(super) fn note_home(&self) {
        let Some(h) = self.home().filter(|h| !h.first) else { return };
        let (standing, at) = match self.link().as_ref() {
            Some(Link::Other(line)) => (line.standing(), line.at()),
            _ => return,
        };
        let over = match standing {
            Standing::Removed => Some("removed".to_string()),
            Standing::Ended => Some("ended".to_string()),
            Standing::Fine | Standing::Away => None,
        };
        if over.is_some() && h.over != over {
            self.keep_home(|h| h.over = over);
            self.tell();
        } else if standing == Standing::Fine && at != h.at {
            self.keep_home(|h| h.at = at);
        }
    }

    /// Files that wait for the other computer. None on the first one: it has the server.
    pub(super) fn count_unsent(&self) -> usize {
        if !self.home().is_some_and(|h| !h.first) {
            return 0;
        }
        let count = || {
            let _round = self.rounds.lock().unwrap_or_else(PoisonError::into_inner);
            Ok::<_, String>(mobius_sync::round::Device::open(self.host.root()?, &self.state_dir, self.key()?)?.unsent())
        };
        count().unwrap_or(0)
    }

    /// A file was saved while the first computer is away: Settings says how many wait.
    pub(super) fn recount(&self) {
        let away = {
            let i = self.lock();
            i.failures > 0 && i.config.as_ref().is_some_and(|c| c.home.as_ref().is_some_and(|h| !h.first))
        };
        if away {
            let n = self.count_unsent();
            self.lock().unsent = n;
            self.tell();
        }
    }

    /// Turning off: the others are told, and the sealed copy here goes. The files stay on every computer.
    pub(super) fn close_home(&self) {
        self.secrets.delete(COMPUTER);
        let link = self.link().take();
        match &link {
            Some(Link::First(hub, _)) => hub.end(),
            Some(Link::Other(line)) => line.leave(),
            None => {}
        }
        drop(link);
        let _ = std::fs::remove_dir_all(self.home_dir());
    }
}
