//! The other computers' end: finding the hub with a code, joining, and the line kept to it afterwards.

use std::collections::BTreeSet;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::STANDARD_NO_PAD as B64;
use futures_util::StreamExt;
use iroh::endpoint::{Connection, ConnectionError};
use iroh::{Endpoint, EndpointAddr, EndpointId};
use iroh_mdns_address_lookup::DiscoveryEvent;
use mobius_sync::pair::PairCode;
use serde_json::json;
use tokio::net::TcpListener;

use crate::Res;
use crate::wire::{self, ALPN, ENDED, LEFT, LOOKING, REFUSED};

/// How long looking for a computer with a code may take, and connecting to one already known.
const LOOK: Duration = Duration::from_secs(8);
const DIAL: Duration = Duration::from_secs(8);
/// After a try that failed, asks within this long fail at once.
const REST: Duration = Duration::from_secs(2);

const NOT_FOUND: &str = "No computer on this network shows that code. Check the code, that Mobius is open on the other computer, and that both are on the same network.";

struct Found {
    at: EndpointAddr,
    name: String,
}

async fn find(endpoint: &Endpoint, code: &PairCode) -> Res<Option<Found>> {
    let finder = wire::finder(endpoint, false, LOOKING)?;
    let mut news = finder.subscribe().await;
    let look = async {
        while let Some(e) = news.next().await {
            if let DiscoveryEvent::Discovered { endpoint_info, .. } = e
                && let Some(said) = endpoint_info.user_data()
                && let Some(name) = wire::announced(code, &endpoint_info.endpoint_id, said.as_ref())
            {
                return Some(Found { at: endpoint_info.into(), name });
            }
        }
        None
    };
    Ok(tokio::time::timeout(LOOK, look).await.ok().flatten())
}

/// The name of the computer on this network that shows this code, if one does.
pub fn look(code: &str) -> Res<Option<String>> {
    let code = PairCode::read(code)?;
    let rt = wire::runtime()?;
    let found = rt.block_on(async {
        let e = wire::open(&crate::new_key()?, 0, false).await?;
        let found = find(&e, &code).await;
        let _ = tokio::time::timeout(Duration::from_secs(1), e.close()).await;
        found
    });
    rt.shutdown_background();
    Ok(found?.map(|f| f.name))
}

/// What joining brings.
pub struct Joined {
    /// The other computer's public key and name.
    pub hub: String,
    pub name: String,
    /// What it gave: the vault key.
    pub given: Vec<u8>,
    /// Where it was, to try first next time.
    pub at: Vec<SocketAddr>,
}

/// Joins the computer that shows this code, as `name`.
pub fn join(code: &str, key: &[u8; 32], name: &str) -> Res<Joined> {
    let code = PairCode::read(code)?;
    let rt = wire::runtime()?;
    let joined = rt.block_on(async {
        let e = wire::open(key, 0, false).await?;
        let joined = ask(&e, &code, name).await;
        let _ = tokio::time::timeout(Duration::from_secs(1), e.close()).await;
        joined
    });
    rt.shutdown_background();
    joined
}

async fn ask(e: &Endpoint, code: &PairCode, name: &str) -> Res<Joined> {
    let f = find(e, code).await?.ok_or(NOT_FOUND)?;
    let cut = |x: String| format!("{} was found but didn't answer: {x}", f.name);
    let talk = async {
        let call = e.connect(f.at.clone(), ALPN).await.map_err(|x| x.to_string())?;
        let (mut tx, mut rx) = call.open_bi().await.map_err(|x| x.to_string())?;
        wire::say(&mut tx, &json!({ "name": wire::name_ok(name), "proof": wire::proof(code, &f.at.id, &e.id()) })).await?;
        let said = wire::hear(&mut rx).await;
        call.close(0u32.into(), b"thanks");
        said
    };
    let said = tokio::time::timeout(DIAL * 2, talk).await.map_err(|_| cut("it took too long".into()))?.map_err(cut)?;
    if let Some(e) = said.get("error").and_then(|v| v.as_str()) {
        return Err(e.to_string());
    }
    let given = said.get("given").and_then(|v| v.as_str()).and_then(|g| B64.decode(g).ok()).ok_or_else(|| cut("its answer can't be read".into()))?;
    Ok(Joined { hub: f.at.id.to_string(), name: f.name, given, at: f.at.ip_addrs().copied().collect() })
}

/// How this computer stands with the hub.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Standing {
    /// Connected, or not tried yet.
    Fine,
    /// It can't be reached now.
    Away,
    /// It took this computer off its list.
    Removed,
    /// The switch was turned off there.
    Ended,
}

struct Shared {
    endpoint: Endpoint,
    hub: EndpointId,
    /// Where it was found before, tried beside looking for it.
    at: Mutex<BTreeSet<SocketAddr>>,
    line: tokio::sync::Mutex<(Option<Connection>, Option<Instant>)>,
    standing: Mutex<Standing>,
}

/// A line to the hub. Programs on this computer reach the hub's server through [`Line::addr`].
pub struct Line {
    rt: Option<tokio::runtime::Runtime>,
    shared: Arc<Shared>,
    addr: SocketAddr,
}

impl Line {
    pub fn open(key: &[u8; 32], hub: &str, at: &[SocketAddr]) -> Res<Line> {
        let hub: EndpointId = hub.parse().map_err(|_| "The other computer's key kept here is damaged. Leave, and join again with a new code.")?;
        let rt = wire::runtime()?;
        let (endpoint, tcp) = rt.block_on(async {
            let e = wire::open(key, 0, false).await?;
            let t = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.map_err(|e| e.to_string())?;
            Ok::<_, String>((e, t))
        })?;
        let addr = tcp.local_addr().map_err(|e| e.to_string())?;
        let shared = Arc::new(Shared { endpoint, hub, at: Mutex::new(at.iter().copied().collect()), line: tokio::sync::Mutex::default(), standing: Mutex::new(Standing::Fine) });
        let s = shared.clone();
        rt.spawn(async move {
            loop {
                let Ok((tcp, _)) = tcp.accept().await else {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                    continue;
                };
                let s = s.clone();
                tokio::spawn(async move {
                    // With no line the connection is dropped, which reads as a server that can't be reached.
                    let Some(call) = s.call().await else { return };
                    if let Ok((tx, rx)) = call.open_bi().await {
                        wire::carry(tcp, tx, rx).await;
                    }
                });
            }
        });
        Ok(Line { rt: Some(rt), shared, addr })
    }

    /// Where the hub's server is reached on this computer.
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn standing(&self) -> Standing {
        self.shared.standing()
    }

    /// Leaves for good: if the hub can hear it, this computer goes from its list.
    pub fn leave(&self) {
        if let Some(rt) = &self.rt {
            rt.block_on(async {
                if let Some(c) = &self.shared.line.lock().await.0 {
                    c.close(LEFT.into(), b"left");
                }
            });
        }
    }

    /// Where the hub was last found, to try first next time.
    pub fn at(&self) -> Vec<SocketAddr> {
        self.shared.at.lock().unwrap_or_else(PoisonError::into_inner).iter().copied().collect()
    }
}

impl Drop for Line {
    fn drop(&mut self) {
        if let Some(rt) = self.rt.take() {
            rt.block_on(async { tokio::time::timeout(Duration::from_secs(1), self.shared.endpoint.close()).await }).ok();
            rt.shutdown_background();
        }
    }
}

impl Shared {
    fn standing(&self) -> Standing {
        *self.standing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn stand(&self, s: Standing) {
        *self.standing.lock().unwrap_or_else(PoisonError::into_inner) = s;
    }

    /// The line, made again when it is gone. Asks that come while it is being made wait for the same one.
    async fn call(self: &Arc<Self>) -> Option<Connection> {
        let mut line = self.line.lock().await;
        if let Some(c) = line.0.as_ref().filter(|c| c.close_reason().is_none()) {
            return Some(c.clone());
        }
        // It said this computer is out: only joining again, with a new key, changes that.
        if matches!(self.standing(), Standing::Removed | Standing::Ended) {
            return None;
        }
        if line.1.is_some_and(|t| t.elapsed() < REST) {
            return None;
        }
        let call = self.dial().await;
        *line = (call.clone(), call.is_none().then(Instant::now));
        drop(line);
        let Some(call) = call else {
            self.stand(Standing::Away);
            return None;
        };
        self.stand(Standing::Fine);
        let (me, watched) = (self.clone(), call.clone());
        tokio::spawn(async move {
            let why = watched.closed().await;
            me.stand(match why {
                ConnectionError::ApplicationClosed(c) if c.error_code == REFUSED.into() => Standing::Removed,
                ConnectionError::ApplicationClosed(c) if c.error_code == ENDED.into() => Standing::Ended,
                _ => Standing::Away,
            });
        });
        Some(call)
    }

    async fn dial(&self) -> Option<Connection> {
        let known = self.at.lock().unwrap_or_else(PoisonError::into_inner).clone();
        // Looks on the network only while connecting, so a line that is up says nothing to the network.
        let finder = wire::finder(&self.endpoint, false, LOOKING).ok();
        let to = known.iter().fold(EndpointAddr::new(self.hub), |a, ip| a.with_ip_addr(*ip));
        let call = tokio::time::timeout(DIAL, self.endpoint.connect(to, ALPN)).await.ok().and_then(Result::ok);
        if call.is_some()
            && let Some(info) = self.endpoint.remote_info(self.hub).await
        {
            let at: BTreeSet<SocketAddr> = info.addrs().filter_map(|a| if let iroh::TransportAddr::Ip(ip) = a.addr() { Some(*ip) } else { None }).collect();
            if !at.is_empty() {
                *self.at.lock().unwrap_or_else(PoisonError::into_inner) = at;
            }
        }
        if let Ok(l) = self.endpoint.address_lookup() {
            l.clear();
        }
        drop(finder);
        call
    }
}
