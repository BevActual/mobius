//! The computer the others keep in step through: lets them in with a code, and passes what they ask to the Mobius
//! server running beside it.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD_NO_PAD as B64;
use iroh::endpoint::{Connection, ConnectionError};
use iroh::{Endpoint, EndpointId};
use iroh_mdns_address_lookup::MdnsAddressLookup;
use mobius_sync::pair::PairCode;
use serde_json::json;
use tokio::net::TcpStream;
use tokio::sync::Semaphore;

use crate::known::{CODE_MINUTES, Computer, Known, now_ms};
use crate::wire::{self, ENDED, LEFT, NOTHING, QUIET, REFUSED};
use crate::Res;

/// Calls open at once from computers not let in yet, and how long each has.
const STRANGERS: usize = 8;
const STRANGER_WAIT: Duration = Duration::from_secs(10);

pub struct HubOptions {
    /// This computer's own secret key.
    pub key: [u8; 32],
    /// The port to use when it is free, so the address stays the same from day to day (0: any).
    pub port: u16,
    /// What the others call this computer.
    pub name: String,
    /// Where the list of computers is kept.
    pub file: PathBuf,
    /// The Mobius server on this computer.
    pub server: SocketAddr,
    /// What a computer is given when it is let in: the vault key.
    pub give: Vec<u8>,
}

struct Shared {
    id: EndpointId,
    name: String,
    known: Known,
    server: SocketAddr,
    give: Vec<u8>,
    calls: Mutex<HashMap<u64, (String, Connection)>>,
    next: AtomicU64,
}

/// Open while this lives.
pub struct Hub {
    rt: Option<tokio::runtime::Runtime>,
    endpoint: Endpoint,
    shared: Arc<Shared>,
    _finder: MdnsAddressLookup,
}

impl Hub {
    pub fn open(o: HubOptions) -> Res<Hub> {
        let rt = wire::runtime()?;
        let known = Known::open(o.file)?;
        let (endpoint, finder) = rt.block_on(async {
            let e = wire::open(&o.key, o.port, true).await?;
            let f = wire::finder(&e, true, QUIET)?;
            Ok::<_, String>((e, f))
        })?;
        let shared = Arc::new(Shared { id: endpoint.id(), name: wire::name_ok(&o.name), known, server: o.server, give: o.give, calls: Mutex::default(), next: AtomicU64::new(0) });
        rt.spawn(take_calls(endpoint.clone(), shared.clone()));
        Ok(Hub { rt: Some(rt), endpoint, shared, _finder: finder })
    }

    /// This computer's public key.
    pub fn id(&self) -> String {
        self.shared.id.to_string()
    }

    /// The port in use, to ask for again next time.
    pub fn port(&self) -> u16 {
        self.endpoint.bound_sockets().into_iter().find(SocketAddr::is_ipv4).map_or(0, |a| a.port())
    }

    /// A code for one more computer: as shown, and until when it works (ms since 1970).
    pub fn code(&self) -> Res<(String, u64)> {
        let code = PairCode::generate()?;
        let said = wire::announce(&code, &self.shared.id, &self.shared.name)?;
        let shown = code.shown();
        self.shared.known.set_code(Some(code));
        self.announce(&said)?;
        Ok((shown, now_ms() + CODE_MINUTES * 60 * 1000))
    }

    /// Takes back the code shown.
    pub fn cancel_code(&self) {
        self.shared.known.set_code(None);
        let _ = self.announce(NOTHING);
    }

    fn announce(&self, said: &str) -> Res<()> {
        self.endpoint.set_user_data_for_address_lookup(Some(said.to_string().try_into().map_err(|_| "That computer's name is too long.")?));
        Ok(())
    }

    /// The computers let in.
    pub fn computers(&self) -> Vec<Computer> {
        self.shared.known.list()
    }

    /// Takes a computer off the list and hangs up on it: it can't connect again without a new code.
    pub fn remove(&self, id: &str) -> Res<bool> {
        let was = self.shared.known.remove(id)?;
        for (_, c) in self.shared.calls().values().filter(|(who, _)| who == id) {
            c.close(REFUSED.into(), b"removed");
        }
        Ok(was)
    }

    /// Hangs up on everyone, telling them the switch was turned off here.
    pub fn end(&self) {
        for (_, c) in self.shared.calls().values() {
            c.close(ENDED.into(), b"turned off");
        }
    }
}

impl Drop for Hub {
    fn drop(&mut self) {
        if let Some(rt) = self.rt.take() {
            // Closing says goodbye, so the others notice at once rather than after a few seconds.
            rt.block_on(async { tokio::time::timeout(Duration::from_secs(1), self.endpoint.close()).await }).ok();
            rt.shutdown_background();
        }
    }
}

impl Shared {
    fn calls(&self) -> MutexGuard<'_, HashMap<u64, (String, Connection)>> {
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
        let (shared, endpoint) = (shared.clone(), endpoint.clone());
        tokio::spawn(async move {
            let Ok(Ok(call)) = tokio::time::timeout(STRANGER_WAIT, incoming).await else { return };
            let who = call.remote_id();
            if shared.known.knows(&who.to_string()) {
                drop(place);
                serve(call, shared, who.to_string()).await;
            } else {
                // One not let in may only join, and only while a code is shown.
                if shared.known.code_open() && matches!(tokio::time::timeout(STRANGER_WAIT, let_in(&call, &shared)).await, Ok(true)) {
                    endpoint.set_user_data_for_address_lookup(NOTHING.to_string().try_into().ok());
                }
                call.close(REFUSED.into(), b"not let in");
            }
        });
    }
}

/// Answers a computer that says it has the code, then waits for it to hang up (hanging up here would throw away what
/// it hasn't read yet). It calls again as a known one.
async fn let_in(call: &Connection, shared: &Shared) -> bool {
    let Ok((mut tx, mut rx)) = call.accept_bi().await else { return false };
    let Ok(said) = wire::hear(&mut rx).await else { return false };
    let text = |k: &str| said.get(k).and_then(|v| v.as_str()).unwrap_or_default();
    let done = shared.known.let_in(&shared.id, &call.remote_id(), text("name"), text("proof"));
    let ok = done.is_ok();
    let answer = match done {
        Ok(()) => json!({ "name": shared.name, "given": B64.encode(&shared.give) }),
        Err(e) => json!({ "error": e }),
    };
    if wire::say(&mut tx, &answer).await.is_ok() {
        call.closed().await;
    }
    ok
}

async fn serve(call: Connection, shared: Arc<Shared>, who: String) {
    let n = shared.next.fetch_add(1, Ordering::Relaxed);
    shared.calls().insert(n, (who.clone(), call.clone()));
    // Taken off the list between the look and now: hang up here, as removing it didn't see this call.
    if !shared.known.knows(&who) {
        call.close(REFUSED.into(), b"removed");
    }
    shared.known.seen(&who, true);
    while let Ok((tx, rx)) = call.accept_bi().await {
        let server = shared.server;
        tokio::spawn(async move {
            if let Ok(tcp) = TcpStream::connect(server).await {
                wire::carry(tcp, tx, rx).await;
            }
        });
    }
    shared.calls().remove(&n);
    shared.known.seen(&who, false);
    if matches!(call.close_reason(), Some(ConnectionError::ApplicationClosed(c)) if c.error_code == LEFT.into()) {
        let _ = shared.known.remove(&who);
    }
}
