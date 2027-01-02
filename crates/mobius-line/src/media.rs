//! A call's sound, both ways (RTP, RFC 3550): one packet each 20 ms out, whatever is or isn't being said, and the
//! packets that come in put in order.

use crate::sip::Sound;
use crate::{FRAME, g711::Law};
use std::collections::{BTreeMap, VecDeque};
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const EVERY: Duration = Duration::from_millis(20);
/// Packets held back for one that is late: 80 ms.
const HOLD: usize = 4;
/// Nothing at all for this long: the other end is gone without saying so.
const GONE: Duration = Duration::from_secs(30);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub struct Media {
    pub at: SocketAddr,
    /// What is still to be said.
    out: Arc<Mutex<VecDeque<i16>>>,
    frames: Receiver<Vec<i16>>,
    to: Arc<Mutex<Sound>>,
    over: Arc<AtomicBool>,
}

/// A packet's place, its kind and its sound. None when it is no packet of ours.
fn open(packet: &[u8]) -> Option<(u32, u16, u8, &[u8])> {
    let (&first, &second) = (packet.first()?, packet.get(1)?);
    if first >> 6 != 2 {
        return None;
    }
    let mut from = 12 + usize::from(first & 0x0f) * 4;
    if first & 0x10 != 0 {
        let words = u16::from_be_bytes([*packet.get(from + 2)?, *packet.get(from + 3)?]);
        from += 4 + usize::from(words) * 4;
    }
    let spare = if first & 0x20 != 0 { usize::from(*packet.last()?) } else { 0 };
    let sound = packet.get(from..packet.len().checked_sub(spare)?)?;
    let who = u32::from_be_bytes(packet.get(8..12)?.try_into().ok()?);
    Some((who, u16::from_be_bytes([packet[2], packet[3]]), second & 0x7f, sound))
}

/// Puts packets in order. One that never comes is silence of its length.
#[derive(Default)]
struct Order {
    who: Option<u32>,
    next: u16,
    held: BTreeMap<u16, Vec<i16>>,
}

impl Order {
    fn take(&mut self, who: u32, number: u16, sound: Vec<i16>) -> Vec<Vec<i16>> {
        let ahead = number.wrapping_sub(self.next);
        // A new voice, or a jump no network makes: start again from here.
        if self.who != Some(who) || (200..0xff00).contains(&ahead) {
            (self.who, self.next) = (Some(who), number);
            self.held.clear();
        } else if ahead >= 0xff00 {
            return Vec::new();
        }
        self.held.insert(number, sound);
        let mut out = Vec::new();
        loop {
            if let Some(sound) = self.held.remove(&self.next) {
                out.push(sound);
            } else if self.held.len() > HOLD {
                out.push(vec![0; FRAME]);
            } else {
                return out;
            }
            self.next = self.next.wrapping_add(1);
        }
    }
}

impl Media {
    /// Opens a way for the sound at this computer's address `ip`, going to and coming from `to`.
    pub fn open(ip: IpAddr, to: Sound, over: Arc<AtomicBool>) -> std::io::Result<Media> {
        let socket = UdpSocket::bind((ip, 0))?;
        socket.set_read_timeout(Some(Duration::from_millis(60)))?;
        let at = socket.local_addr()?;
        let (tx, frames) = channel();
        let media = Media { at, out: Arc::default(), frames, to: Arc::new(Mutex::new(to)), over };
        let (ears, out, to, over) = (socket.try_clone()?, media.out.clone(), media.to.clone(), media.over.clone());
        std::thread::spawn(move || speak(&socket, &out, &to, &over));
        let (to, over) = (media.to.clone(), media.over.clone());
        std::thread::spawn(move || listen(&ears, &tx, &to, &over));
        Ok(media)
    }

    /// Where the sound goes, for the call to change while it lasts.
    pub fn target(&self) -> Arc<Mutex<Sound>> {
        self.to.clone()
    }

    pub fn say(&self, sound: &[i16]) {
        lock(&self.out).extend(sound);
    }

    pub fn hush(&self) {
        lock(&self.out).clear();
    }

    pub fn saying(&self) -> bool {
        !lock(&self.out).is_empty()
    }

    /// The next 20 ms heard. None when nothing came in `wait`.
    pub fn next(&self, wait: Duration) -> Option<Vec<i16>> {
        self.frames.recv_timeout(wait).ok()
    }
}

impl Drop for Media {
    fn drop(&mut self) {
        self.over.store(true, Ordering::Relaxed);
    }
}

fn speak(socket: &UdpSocket, out: &Mutex<VecDeque<i16>>, to: &Mutex<Sound>, over: &AtomicBool) {
    let seed = crate::sip::token();
    let who = u32::from_str_radix(&seed[..8], 16).unwrap_or(1);
    let (mut number, mut time) = (u16::from_str_radix(&seed[8..12], 16).unwrap_or(0), u32::from_str_radix(&seed[12..20], 16).unwrap_or(0));
    let mut due = Instant::now();
    let mut first = true;
    while !over.load(Ordering::Relaxed) {
        let Sound { to, law } = *lock(to);
        let mut packet = Vec::with_capacity(12 + FRAME);
        packet.extend([0x80, law.number() | if first { 0x80 } else { 0 }]);
        packet.extend(number.to_be_bytes());
        packet.extend(time.to_be_bytes());
        packet.extend(who.to_be_bytes());
        {
            let mut out = lock(out);
            packet.extend((0..FRAME).map(|_| law.pack(out.pop_front().unwrap_or(0))));
        }
        // One that can't go now is like one lost on the way.
        let _ = socket.send_to(&packet, to);
        (number, time, first) = (number.wrapping_add(1), time.wrapping_add(160), false);
        due += EVERY;
        let now = Instant::now();
        match due.checked_duration_since(now) {
            Some(wait) => std::thread::sleep(wait),
            // The computer was held up, or slept: go on from now and don't send it all at once.
            None if now - due > EVERY * 10 => due = now,
            None => {}
        }
    }
}

fn listen(socket: &UdpSocket, tx: &Sender<Vec<i16>>, to: &Mutex<Sound>, over: &AtomicBool) {
    let (mut order, mut rest, mut buf) = (Order::default(), Vec::<i16>::new(), [0u8; 2048]);
    let mut last = Instant::now();
    while !over.load(Ordering::Relaxed) {
        match socket.recv_from(&mut buf) {
            Ok((n, from)) => {
                {
                    let mut to = lock(to);
                    // Only the address the call named. Its port may be another: then that is where it listens too.
                    if from.ip() != to.to.ip() {
                        continue;
                    }
                    to.to = from;
                }
                let Some((who, number, kind, sound)) = open(&buf[..n]) else { continue };
                last = Instant::now();
                // Keys pressed and the like have no sound, but have a place in the order.
                let sound = match kind {
                    0 => sound.iter().map(|b| Law::Mu.open(*b)).collect(),
                    8 => sound.iter().map(|b| Law::A.open(*b)).collect(),
                    _ => Vec::new(),
                };
                for sound in order.take(who, number, sound) {
                    rest.extend(sound);
                }
            }
            // Some lines send nothing while nobody talks: that is silence too.
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                if last.elapsed() > GONE {
                    over.store(true, Ordering::Relaxed);
                }
                rest.extend([0; FRAME * 3]);
            }
            // On Windows, word that a packet of ours found nobody.
            Err(_) => std::thread::sleep(Duration::from_millis(5)),
        }
        while rest.len() >= FRAME {
            if tx.send(rest.drain(..FRAME).collect()).is_err() {
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packets_are_put_in_order_and_a_lost_one_is_silence() {
        let mut o = Order::default();
        let p = |n: i16| vec![n; FRAME];
        let mut got = Vec::new();
        for n in [65_534u16, 65_535, 1, 0, 2, 4, 5, 6, 7, 8, 3] {
            #[allow(clippy::cast_possible_wrap)]
            got.extend(o.take(1, n, p(n as i16)));
        }
        let first: Vec<i16> = got.iter().map(|f| f[0]).collect();
        assert_eq!(first, [-2, -1, 0, 1, 2, 0, 4, 5, 6, 7, 8], "3 came too late");
        assert_eq!(o.take(2, 500, p(9)), [p(9)], "another voice starts anew");
    }

    #[test]
    fn what_is_no_sound_is_left_alone() {
        assert!(open(&[]).is_none() && open(&[0x80, 0]).is_none() && open(&[0; 40]).is_none());
        assert!(open(&[0xbf; 14]).is_none(), "more named than there is");
        let mut ok = vec![0x80, 0x80, 0, 7, 0, 0, 0, 0, 0, 0, 0, 3];
        ok.extend([1, 2, 3]);
        assert_eq!(open(&ok), Some((3, 7, 0, &[1u8, 2, 3][..])));
    }
}
