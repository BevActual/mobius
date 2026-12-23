//! New mail the moment it comes: a connection to each account's server that waits, as IMAP IDLE has it (RFC 2177),
//! until the server says a message arrived. It only listens. Reading the mail is [`Mail::sync`]'s, on a connection of
//! its own, and the usual look every five minutes stays, for servers that cannot tell and for what changed elsewhere.
use std::io::{BufRead, ErrorKind, Write};
use std::time::{Duration, Instant, SystemTime};

use super::imap::Imap;

type Res<T> = Result<T, String>;

/// How long one wait lasts before it is started again: servers and routers drop a silent connection after about ten
/// minutes, and a connection that has gone is only noticed when something is sent.
pub const WAIT: Duration = Duration::from_secs(9 * 60);
/// Longer than this between two looks at the clock and the computer was asleep: the connection is not to be trusted.
const ASLEEP: Duration = Duration::from_secs(3 * 60);

/// What an untagged line says about how many messages there are: `* 23 EXISTS`, `* 3 EXPUNGE`. True for one more.
fn grew(line: &[u8], count: &mut u32) -> bool {
    let text = String::from_utf8_lossy(line);
    let mut words = text.split_whitespace();
    let (Some("*"), Some(n), Some(what)) = (words.next(), words.next().and_then(|n| n.parse::<u32>().ok()), words.next()) else { return false };
    if what.eq_ignore_ascii_case("EXISTS") {
        let more = n > *count;
        *count = n;
        return more;
    }
    if what.eq_ignore_ascii_case("EXPUNGE") {
        *count = count.saturating_sub(1);
    }
    false
}

/// How long to leave a server alone after its connection failed for the `failed`th time in a row.
pub fn rest_after(failed: u32) -> Duration {
    Duration::from_secs((5 << failed.min(6)).min(300))
}

/// A connection that was held this long was a good one.
const HELD: Duration = Duration::from_secs(60);

/// How many failures in a row to count once a connection that was held for `held` is gone. A good one starts the count
/// again, or a server that was away in the morning would be left alone for minutes when its line drops in the evening.
pub fn failed_after(failed: u32, held: Duration) -> u32 {
    if held >= HELD { 0 } else { failed }
}

impl Imap {
    /// Whether the server can say when mail comes.
    pub fn can_wait(&mut self) -> Res<bool> {
        Ok(self.run("CAPABILITY")?.iter().any(|l| String::from_utf8_lossy(l).split_whitespace().any(|w| w.eq_ignore_ascii_case("IDLE"))))
    }

    /// Opens a mailbox for reading only; how many messages it holds.
    pub fn count_in(&mut self, mailbox: &str) -> Res<u32> {
        let mut count = 0;
        for line in self.run(&format!("EXAMINE {}", super::imap::quote(mailbox)))? {
            grew(&line, &mut count);
        }
        Ok(count)
    }

    /// Waits until a message comes to the open mailbox (true), or `long` has gone by (false). `still` is asked now and
    /// then, whenever the connection's own read runs out of time, whether anyone wants to know any more.
    pub fn wait_for_mail(&mut self, count: &mut u32, long: Duration, still: &mut dyn FnMut() -> bool) -> Res<bool> {
        let tag = self.send("IDLE")?;
        let began = Instant::now();
        let mut looked = SystemTime::now();
        let mut part = Vec::new();
        let mut more = false;
        while !more && began.elapsed() < long {
            // A line that is cut short by the time limit stays in `part`, and the next read goes on with it.
            match self.reader.read_until(b'\n', &mut part) {
                Ok(_) if part.last() != Some(&b'\n') => return Err("The mail server closed the connection.".into()),
                Ok(_) => {
                    let line = std::mem::take(&mut part);
                    if line.starts_with(tag.as_bytes()) {
                        return Err("The mail server would not wait.".into());
                    }
                    if line.to_ascii_uppercase().starts_with(b"* BYE") {
                        return Err("The mail server closed the connection.".into());
                    }
                    more = grew(&line, count);
                }
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                Err(e) => return Err(e.to_string()),
            }
            if looked.elapsed().is_ok_and(|gone| gone > ASLEEP) {
                return Err("The computer was asleep.".into());
            }
            looked = SystemTime::now();
            if !still() {
                break;
            }
        }
        let stream = self.reader.get_mut();
        stream.write_all(b"DONE\r\n").and_then(|()| stream.flush()).map_err(|e| e.to_string())?;
        // What the server says while it stops waiting counts too.
        for line in self.finish(&tag)? {
            more |= grew(&line, count);
        }
        Ok(more)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::BufReader;
    use std::net::{TcpListener, TcpStream};

    /// A server that plays `script`: a line it waits for (by how it starts, after the tag), then what it answers.
    fn server(script: Vec<(&'static str, Vec<&'static str>)>) -> TcpStream {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut w, _) = listener.accept().unwrap();
            let mut r = BufReader::new(w.try_clone().unwrap());
            w.write_all(b"* OK ready\r\n").unwrap();
            let mut tag = String::new();
            for (wants, says) in script {
                let mut line = String::new();
                r.read_line(&mut line).unwrap();
                if wants == "DONE" {
                    assert_eq!(line, "DONE\r\n");
                } else {
                    let (t, rest) = line.split_once(' ').unwrap();
                    assert!(rest.starts_with(wants), "wanted {wants}, got {rest}");
                    tag = t.to_owned();
                }
                for s in says {
                    // A pause longer than the client's read limit, in the middle of a line.
                    if s == "…" { std::thread::sleep(Duration::from_millis(120)) } else { w.write_all(s.replace("TAG", &tag).as_bytes()).unwrap() }
                }
            }
        });
        let stream = TcpStream::connect(addr).unwrap();
        stream.set_read_timeout(Some(Duration::from_millis(40))).unwrap();
        stream
    }

    fn open(script: Vec<(&'static str, Vec<&'static str>)>) -> Imap {
        Imap::over(Box::new(server(script))).unwrap()
    }

    #[test]
    fn mail_that_comes_ends_the_wait_and_mail_that_goes_does_not() {
        let mut imap = open(vec![
            ("CAPABILITY", vec!["* CAPABILITY IMAP4rev1 IDLE\r\nTAG OK done\r\n"]),
            ("EXAMINE \"INBOX\"", vec!["* 3 EXISTS\r\n* 0 RECENT\r\nTAG OK done\r\n"]),
            ("IDLE", vec!["+ idling\r\n* 2 EXPUNGE\r\n* 2 EXISTS\r\n* 1 FETCH (FLAGS (\\Seen))\r\n* 3 EX", "…", "ISTS\r\n"]),
            ("DONE", vec!["TAG OK done\r\n"]),
            // One that comes just as the next wait ends is not lost.
            ("IDLE", vec!["+ idling\r\n"]),
            ("DONE", vec!["* 4 EXISTS\r\nTAG OK done\r\n"]),
        ]);
        assert!(imap.can_wait().unwrap());
        let mut count = imap.count_in("INBOX").unwrap();
        assert_eq!(count, 3);
        assert!(imap.wait_for_mail(&mut count, WAIT, &mut || true).unwrap());
        assert_eq!(count, 3);
        assert!(imap.wait_for_mail(&mut count, Duration::from_millis(60), &mut || true).unwrap());
        assert_eq!(count, 4);
    }

    #[test]
    fn a_wait_ends_when_its_time_is_up_or_nobody_wants_to_know() {
        let mut imap = open(vec![("IDLE", vec!["+ idling\r\n"]), ("DONE", vec!["TAG OK done\r\n"]), ("IDLE", vec!["+ idling\r\n"]), ("DONE", vec!["TAG OK done\r\n"])]);
        let mut count = 0;
        assert!(!imap.wait_for_mail(&mut count, Duration::from_millis(60), &mut || true).unwrap());
        assert!(!imap.wait_for_mail(&mut count, WAIT, &mut || false).unwrap());
    }

    #[test]
    fn a_server_that_cannot_wait_or_goes_away_says_so() {
        let mut imap = open(vec![("CAPABILITY", vec!["* CAPABILITY IMAP4rev1\r\nTAG OK done\r\n"]), ("IDLE", vec!["TAG BAD what\r\n"])]);
        assert!(!imap.can_wait().unwrap());
        assert!(imap.wait_for_mail(&mut 0, WAIT, &mut || true).is_err());
        let mut gone = open(vec![("IDLE", vec!["+ idling\r\n* BYE see you\r\n"])]);
        assert!(gone.wait_for_mail(&mut 0, WAIT, &mut || true).is_err());
        assert_eq!([rest_after(0), rest_after(1), rest_after(20)].map(|d| d.as_secs()), [5, 10, 300]);
        // Cut off as soon as it is let in: still leave it alone longer each time. Held a while: straight back.
        assert_eq!([failed_after(6, Duration::from_secs(2)), failed_after(6, HELD)], [6, 0]);
    }
}
