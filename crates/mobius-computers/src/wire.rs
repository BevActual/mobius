//! What the two ends share: how an end is opened, how it is found, and the few words said before the line is used.

use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD_NO_PAD as B64;
use iroh::endpoint::{QuicTransportConfig, RecvStream, SendStream, presets};
use iroh::{Endpoint, EndpointId, RelayMode, SecretKey};
use iroh_mdns_address_lookup::MdnsAddressLookup;
use mobius_sync::pair::PairCode;
use mobius_sync::seal;
use tokio::io::{AsyncRead, AsyncWrite, copy_bidirectional, join};
use tokio::net::TcpStream;

use crate::Res;

/// The name both ends give this line. A change older versions can't follow gets a new number.
pub const ALPN: &[u8] = b"mobius/computers/1";
/// The name a computer is announced under on the network.
const SERVICE: &str = "mobius";
/// Close codes: this computer isn't let in (or was taken off the list), and the switch was turned off.
pub const REFUSED: u32 = 1;
pub const ENDED: u32 = 2;
/// The close code a computer sends when it leaves for good, so it goes from the hub's list.
pub const LEFT: u32 = 3;
/// The longest name announced, in bytes: what is announced must stay under 245 characters.
const NAME_BYTES: usize = 60;
/// The longest thing said while joining.
const MAX_SAID: usize = 4096;
/// What is announced while no code is shown.
pub const NOTHING: &str = "-";

/// How often an end that isn't looking for anything asks the network who is there. It answers others at once anyway.
pub const QUIET: Duration = Duration::from_secs(60);
pub const LOOKING: Duration = Duration::from_millis(700);

pub fn runtime() -> Res<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).thread_name("mobius-computers").enable_all().build().map_err(|e| format!("The line between your computers couldn't start: {e}"))
}

/// Opens an end with this computer's key, on `port` when that is free (0: any).
pub async fn open(key: &[u8; 32], port: u16, answers: bool) -> Res<Endpoint> {
    let make = |port: u16| {
        // A computer that went to sleep or left is noticed in a few seconds.
        let quic = QuicTransportConfig::builder().keep_alive_interval(Duration::from_secs(4)).max_idle_timeout(Some(Duration::from_secs(15).try_into().map_err(|_| "bad timeout")?)).build();
        let mut b = Endpoint::builder(presets::Minimal).secret_key(SecretKey::from_bytes(key)).relay_mode(RelayMode::Disabled).transport_config(quic);
        if answers {
            b = b.alpns(vec![ALPN.to_vec()]);
        }
        b.bind_addr(SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))).map_err(|e| e.to_string())
    };
    if port != 0
        && let Ok(e) = make(port)?.bind().await
    {
        return Ok(e);
    }
    make(0)?.bind().await.map_err(|e| format!("The line between your computers couldn't open: {e}"))
}

/// Starts finding (and with `announce`, being found) on the network.
pub fn finder(endpoint: &Endpoint, announce: bool, every: Duration) -> Res<MdnsAddressLookup> {
    let m = MdnsAddressLookup::builder().service_name(SERVICE).advertise(announce).discovery_cadence(every).build(endpoint.id()).map_err(|e| format!("Mobius couldn't look on this network: {e}"))?;
    endpoint.address_lookup().map_err(|e| e.to_string())?.add(m.clone());
    Ok(m)
}

/// A computer's name as shown and sent: no control characters, not too long.
pub fn name_ok(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim().chars().filter(|c| !c.is_control()) {
        if out.len() + c.len_utf8() > NAME_BYTES {
            break;
        }
        out.push(c);
    }
    if out.trim().is_empty() { "Computer".into() } else { out.trim().to_string() }
}

/// What the hub announces while a code is shown: its name, which only the code opens, tied to its own key, so nobody
/// else on the network can pass it off as theirs.
pub fn announce(code: &PairCode, hub: &EndpointId, name: &str) -> Res<String> {
    Ok(B64.encode(seal::seal(&code.derived("mobius computers found v1"), "found", &hub.to_string(), name.as_bytes())?))
}

/// The hub's name, if what it announces was made with this code.
pub fn announced(code: &PairCode, hub: &EndpointId, said: &str) -> Option<String> {
    let blob = B64.decode(said).ok()?;
    String::from_utf8(seal::open(&code.derived("mobius computers found v1"), "found", &hub.to_string(), &blob).ok()?).ok().map(|n| name_ok(&n))
}

/// Shows the hub that this computer has the code, good only between these two computers.
pub fn proof(code: &PairCode, hub: &EndpointId, me: &EndpointId) -> String {
    B64.encode(code.derived(&format!("mobius computers join v1 {hub} {me}")))
}

pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

pub async fn say(tx: &mut SendStream, what: &serde_json::Value) -> Res<()> {
    tx.write_all(&serde_json::to_vec(what).map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
    tx.finish().map_err(|e| e.to_string())
}

pub async fn hear(rx: &mut RecvStream) -> Res<serde_json::Value> {
    let b = rx.read_to_end(MAX_SAID).await.map_err(|e| e.to_string())?;
    serde_json::from_slice(&b).map_err(|e| e.to_string())
}

/// Carries one connection: what the program on this side says goes along the line, and the answer comes back.
pub async fn carry(mut tcp: TcpStream, tx: SendStream, rx: RecvStream) {
    fn both(rx: impl AsyncRead + Unpin, tx: impl AsyncWrite + Unpin) -> impl AsyncRead + AsyncWrite + Unpin {
        join(rx, tx)
    }
    let _ = tcp.set_nodelay(true);
    let _ = copy_bidirectional(&mut tcp, &mut both(rx, tx)).await;
}
