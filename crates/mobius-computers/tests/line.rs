//! Two ends in one process, over this machine's own network.
#![allow(clippy::unwrap_used)]

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::time::{Duration, Instant};

use mobius_computers::{Hub, HubOptions, Line, Standing, join, look, new_key};

/// A stand-in for the server: answers what it was sent, in capitals.
fn server() -> SocketAddr {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            std::thread::spawn(move || {
                let mut s = s;
                let mut b = [0u8; 1024];
                while let Ok(n) = s.read(&mut b) {
                    if n == 0 || s.write_all(b[..n].to_ascii_uppercase().as_slice()).is_err() {
                        return;
                    }
                }
            });
        }
    });
    at
}

fn ask(at: SocketAddr, what: &str) -> Option<String> {
    let mut s = TcpStream::connect(at).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(20))).ok()?;
    s.write_all(what.as_bytes()).ok()?;
    let mut b = vec![0u8; what.len()];
    s.read_exact(&mut b).ok()?;
    String::from_utf8(b).ok()
}

fn wait(what: &str, mut ok: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(30);
    while !ok() {
        assert!(Instant::now() < end, "timed out: {what}");
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn a_code_lets_one_computer_in_and_removing_it_shuts_it_out() {
    let dir = tempfile::tempdir().unwrap();
    let key = new_key().unwrap();
    let hub = |port| Hub::open(HubOptions { key, port, name: "Studio PC".into(), file: dir.path().join("computers.json"), server: server(), give: b"vault key".to_vec() }).unwrap();
    let h = hub(0);
    let port = h.port();
    let (code, _) = h.code().unwrap();
    assert_eq!(look(&code).unwrap().as_deref(), Some("Studio PC"));
    assert!(look("AAAA-BBBB-CCCC-DDDD").unwrap().is_none(), "another code finds nothing");

    let laptop = new_key().unwrap();
    let j = join(&code, &laptop, "Laptop").unwrap();
    assert_eq!((j.name.as_str(), j.given.as_slice(), &j.hub), ("Studio PC", b"vault key".as_slice(), &h.id()));
    assert!(join(&code, &new_key().unwrap(), "Another").is_err(), "a code works once");
    assert_eq!(h.computers().iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Laptop"]);

    let line = Line::open(&laptop, &j.hub, &j.at).unwrap();
    assert_eq!(ask(line.addr(), "hello").as_deref(), Some("HELLO"));
    wait("the laptop shows as here", || h.computers()[0].here);
    // One that was never let in gets nothing.
    let stranger = Line::open(&new_key().unwrap(), &j.hub, &j.at).unwrap();
    assert_eq!(ask(stranger.addr(), "hello"), None);

    // The hub goes and comes back somewhere else: the line finds it again by itself.
    drop(h);
    wait("the laptop notices", || line.standing() == Standing::Away);
    assert_eq!(ask(line.addr(), "hello"), None);
    let h = hub(0);
    assert_eq!(h.computers().len(), 1, "the list is kept");
    assert!(!h.computers()[0].here);
    wait("the line is made again", || ask(line.addr(), "again").as_deref() == Some("AGAIN"));

    let id = h.computers()[0].id.clone();
    assert!(h.remove(&id).unwrap());
    wait("the laptop is told", || line.standing() == Standing::Removed);
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(ask(line.addr(), "hello"), None);
    wait("and stays out", || line.standing() == Standing::Removed);
    let _ = port;
}

#[test]
fn the_same_port_is_used_again_and_turning_off_is_told() {
    let dir = tempfile::tempdir().unwrap();
    let key = new_key().unwrap();
    let hub = |port| Hub::open(HubOptions { key, port, name: "Desk".into(), file: dir.path().join("computers.json"), server: server(), give: vec![1] }).unwrap();
    let h = hub(0);
    let (code, _) = h.code().unwrap();
    let laptop = new_key().unwrap();
    let j = join(&code, &laptop, "Laptop").unwrap();
    let port = h.port();
    drop(h);
    let h = hub(port);
    assert_eq!(h.port(), port);
    let (code, _) = h.code().unwrap();
    h.cancel_code();
    assert!(join(&code, &new_key().unwrap(), "Late").is_err(), "a code taken back lets nobody in");
    let line = Line::open(&laptop, &j.hub, &j.at).unwrap();
    assert_eq!(ask(line.addr(), "x").as_deref(), Some("X"));
    h.end();
    wait("the laptop is told", || line.standing() == Standing::Ended);
}
