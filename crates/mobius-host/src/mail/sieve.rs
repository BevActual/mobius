//! The away reply, kept on the mail server and sent by it (RFC 5804 ManageSieve, RFC 5230 vacation): Mobius never
//! sends mail on its own, so it writes the server a Sieve script and the server answers while you are away, whether
//! or not Mobius is open. Mobius's script is called `mobius-away`; if you already had another script running, it is
//! kept running through `include` and comes back on its own when the away reply is turned off.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};

use super::imap::{Stream, tls_config};

type Res<T> = Result<T, String>;

/// The name Mobius's script has on the server.
pub const SCRIPT: &str = "mobius-away";
/// The port ManageSieve listens on.
pub const PORT: u16 = 4190;
/// Services that keep their away reply in their own web settings and offer no ManageSieve.
const WEB_ONLY: [(&str, &str); 5] = [
    ("gmail.com", "Gmail's own settings (Settings › General › Vacation responder)"),
    ("googlemail.com", "Gmail's own settings (Settings › General › Vacation responder)"),
    ("mail.me.com", "iCloud Mail's settings on icloud.com (Vacation)"),
    ("yahoo.com", "Yahoo Mail's settings (Vacation response)"),
    ("fastmail.com", "Fastmail's settings (Mail › Vacation response)"),
];
const MAX_LINE: usize = 1 << 20;
const MAX_SUBJECT: usize = 200;
const MAX_BODY: usize = 4000;

/// The away reply as Mobius shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Away {
    pub on: bool,
    pub subject: String,
    pub body: String,
    /// First and last day it answers (YYYY-MM-DD), each optional.
    pub start: Option<String>,
    pub end: Option<String>,
    /// Answers each sender at most once in this many days.
    pub days: u32,
}

impl Away {
    /// Tidied: one-line subject, trimmed lengths, days 1 to 30, real dates only, start before end.
    #[must_use]
    pub fn tidy(mut self) -> Away {
        self.subject = self.subject.replace(['\r', '\n', '\t'], " ").trim().chars().take(MAX_SUBJECT).collect();
        self.body = self.body.replace("\r\n", "\n").trim_end().chars().take(MAX_BODY).collect();
        self.days = self.days.clamp(1, 30);
        let day = |d: Option<String>| d.filter(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_ok());
        self.start = day(self.start);
        self.end = day(self.end);
        if let (Some(s), Some(e)) = (&self.start, &self.end) {
            if s > e {
                std::mem::swap(&mut self.start, &mut self.end);
            }
        }
        self
    }
}

/// What the account's server can do about an away reply.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AwayState {
    /// The server keeps an away reply Mobius can set.
    pub available: bool,
    /// Why not, or where to set it instead.
    pub why: Option<String>,
    /// Whether first and last days can be set (the server knows the date).
    pub dates: bool,
    pub away: Away,
}

impl AwayState {
    #[must_use]
    pub fn not_here(why: impl Into<String>) -> AwayState {
        AwayState { available: false, why: Some(why.into()), dates: false, away: Away { days: 1, ..Away::default() } }
    }
}

/// Where to set an away reply for an account Mobius can't set one on, by its server's name.
#[must_use]
pub fn web_only(host: &str) -> Option<&'static str> {
    let host = host.to_ascii_lowercase();
    WEB_ONLY.iter().find(|(d, _)| host == *d || host.ends_with(&format!(".{d}"))).map(|(_, w)| *w)
}

/// A Sieve string, quoted.
fn quoted(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

/// Mobius's script for this away reply, and what it keeps running (`keep`: the script that was running before).
#[must_use]
pub fn script(away: &Away, address: &str, keep: Option<&str>) -> String {
    let dated = away.start.is_some() || away.end.is_some();
    let mut needs = vec!["vacation"];
    if dated {
        needs.extend(["date", "relational"]);
    }
    if keep.is_some() {
        needs.push("include");
    }
    let saved = serde_json::json!({ "away": away, "keep": keep });
    let mut out = String::new();
    out.push_str("# The away reply, set in Mobius. Changes made here are replaced the next time it is set there.\n");
    out.push_str(&format!("# mobius: {saved}\n"));
    out.push_str(&format!("require [{}];\n", needs.iter().map(|n| quoted(n)).collect::<Vec<_>>().join(", ")));
    let mut when = Vec::new();
    if let Some(s) = &away.start {
        when.push(format!("currentdate :value \"ge\" \"date\" {}", quoted(s)));
    }
    if let Some(e) = &away.end {
        when.push(format!("currentdate :value \"le\" \"date\" {}", quoted(e)));
    }
    let subject = if away.subject.is_empty() { String::new() } else { format!(" :subject {}", quoted(&away.subject)) };
    let reply = format!("vacation :days {}{subject} :addresses [{}] {};", away.days, quoted(address), quoted(&away.body.replace('\n', "\r\n")));
    if when.is_empty() {
        out.push_str(&reply);
        out.push('\n');
    } else {
        out.push_str(&format!("if allof({}) {{\n  {reply}\n}}\n", when.join(", ")));
    }
    if let Some(k) = keep {
        out.push_str(&format!("include :personal {};\n", quoted(k)));
    }
    out
}

/// The away reply and the kept script Mobius wrote into a script, if it is Mobius's.
#[must_use]
pub fn read_script(text: &str) -> Option<(Away, Option<String>)> {
    let line = text.lines().find_map(|l| l.strip_prefix("# mobius: "))?;
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    let away: Away = serde_json::from_value(v.get("away")?.clone()).ok()?;
    let keep = v.get("keep").and_then(|k| k.as_str()).map(str::to_owned);
    Some((away.tidy(), keep))
}

/// A ManageSieve connection.
pub struct Sieve {
    reader: BufReader<Box<dyn Stream>>,
    /// The Sieve extensions the server has (`vacation`, `date`, `include`, …).
    pub extensions: Vec<String>,
    starttls: bool,
    sasl: Vec<String>,
}

/// One answer: its lines before the result, and whether it was OK, with what the server said.
struct Answer {
    lines: Vec<String>,
    ok: bool,
    said: String,
}

impl Sieve {
    /// Connects to `host` on the ManageSieve port and makes it secure (STARTTLS) before anything else is sent.
    pub fn connect(host: &str, port: u16) -> Res<Sieve> {
        let tcp = TcpStream::connect_timeout(
            &std::net::ToSocketAddrs::to_socket_addrs(&(host, port)).map_err(|e| e.to_string())?.next().ok_or("That is not a server name.")?,
            Duration::from_secs(8),
        )
        .map_err(|e| format!("Could not reach {host}: {e}"))?;
        let _ = tcp.set_read_timeout(Some(Duration::from_secs(30)));
        let _ = tcp.set_write_timeout(Some(Duration::from_secs(30)));
        let mut plain = Sieve::over(Box::new(tcp.try_clone().map_err(|e| e.to_string())?))?;
        if !plain.starttls {
            return Err("The mail server's filter service doesn't offer a secure connection.".into());
        }
        let answer = plain.run("STARTTLS")?;
        if !answer.ok {
            return Err(format!("The mail server's filter service would not secure the connection: {}", answer.said));
        }
        drop(plain);
        let name = rustls::pki_types::ServerName::try_from(host.to_owned()).map_err(|_| "That is not a server name.".to_owned())?;
        let conn = rustls::ClientConnection::new(tls_config()?, name).map_err(|e| e.to_string())?;
        Sieve::over(Box::new(rustls::StreamOwned::new(conn, tcp)))
    }

    /// Over a stream (plain in tests, or once secure): reads the server's capabilities.
    pub fn over(stream: Box<dyn Stream>) -> Res<Sieve> {
        let mut s = Sieve { reader: BufReader::new(stream), extensions: Vec::new(), starttls: false, sasl: Vec::new() };
        let hello = s.answer()?;
        if !hello.ok {
            return Err("The mail server's filter service did not say hello.".into());
        }
        s.capabilities(&hello.lines);
        Ok(s)
    }

    fn capabilities(&mut self, lines: &[String]) {
        for line in lines {
            let words = strings(line);
            let Some(name) = words.first() else { continue };
            let value = words.get(1).cloned().unwrap_or_default();
            match name.to_ascii_uppercase().as_str() {
                "SIEVE" => self.extensions = value.split_whitespace().map(str::to_ascii_lowercase).collect(),
                "STARTTLS" => self.starttls = true,
                "SASL" => self.sasl = value.split_whitespace().map(str::to_ascii_uppercase).collect(),
                _ => {}
            }
        }
    }

    #[must_use]
    pub fn has(&self, extension: &str) -> bool {
        self.extensions.iter().any(|e| e == extension)
    }

    /// One line, with a literal (`{12}` or `{12+}`) that ends it read in whole.
    fn line(&mut self) -> Res<String> {
        let mut out = Vec::new();
        loop {
            let mut part = Vec::new();
            let n = self.reader.read_until(b'\n', &mut part).map_err(|e| e.to_string())?;
            if n == 0 {
                return Err("The mail server's filter service closed the connection.".into());
            }
            out.extend_from_slice(&part);
            if out.len() > MAX_LINE {
                return Err("The mail server's filter service sent too much.".into());
            }
            let trimmed = part.strip_suffix(b"\r\n").or_else(|| part.strip_suffix(b"\n")).unwrap_or(&part);
            let Some(open) = trimmed.iter().rposition(|c| *c == b'{') else { break };
            if trimmed.last() != Some(&b'}') {
                break;
            }
            let digits = std::str::from_utf8(&trimmed[open + 1..trimmed.len() - 1]).unwrap_or("").trim_end_matches('+');
            let Ok(n) = digits.parse::<usize>() else { break };
            if n > MAX_LINE {
                return Err("A filter script is too big.".into());
            }
            let mut literal = vec![0; n];
            self.reader.read_exact(&mut literal).map_err(|e| e.to_string())?;
            out.extend_from_slice(&literal);
        }
        Ok(String::from_utf8_lossy(&out).into_owned())
    }

    fn answer(&mut self) -> Res<Answer> {
        let mut lines = Vec::new();
        loop {
            let line = self.line()?;
            let head = line.trim_start().to_ascii_uppercase();
            let done = ["OK", "NO", "BYE"].iter().find(|w| head.starts_with(*w) && head[w.len()..].chars().next().is_none_or(|c| !c.is_ascii_alphanumeric()));
            if let Some(w) = done {
                let said = strings(&line).into_iter().last().unwrap_or_default();
                return Ok(Answer { lines, ok: *w == "OK", said });
            }
            lines.push(line);
        }
    }

    fn run(&mut self, command: &str) -> Res<Answer> {
        let stream = self.reader.get_mut();
        stream.write_all(command.as_bytes()).map_err(|e| e.to_string())?;
        stream.write_all(b"\r\n").map_err(|e| e.to_string())?;
        stream.flush().map_err(|e| e.to_string())?;
        self.answer()
    }

    fn must(&mut self, command: &str, what: &str) -> Res<Vec<String>> {
        let a = self.run(command)?;
        if a.ok { Ok(a.lines) } else { Err(format!("The mail server would not {what}: {}", a.said)) }
    }

    /// Signs in with the account's address and password (SASL PLAIN, over the secure connection).
    pub fn login(&mut self, user: &str, password: &str) -> Res<()> {
        if !self.sasl.is_empty() && !self.sasl.iter().any(|m| m == "PLAIN") {
            return Err("The mail server's filter service doesn't take a password sign-in.".into());
        }
        let token = base64::engine::general_purpose::STANDARD.encode(format!("\0{user}\0{password}"));
        let a = self.run(&format!("AUTHENTICATE \"PLAIN\" {}", quoted(&token)))?;
        if a.ok { Ok(()) } else { Err("The mail server's filter service did not accept this account's password.".into()) }
    }

    /// The scripts on the server, and which one runs.
    pub fn scripts(&mut self) -> Res<Vec<(String, bool)>> {
        let lines = self.must("LISTSCRIPTS", "list its filters")?;
        Ok(lines
            .iter()
            .filter_map(|l| {
                let name = strings(l).into_iter().next()?;
                Some((name, l.to_ascii_uppercase().contains(" ACTIVE")))
            })
            .collect())
    }

    pub fn get(&mut self, name: &str) -> Res<String> {
        let lines = self.must(&format!("GETSCRIPT {}", quoted(name)), "read a filter")?;
        let all = lines.join("");
        // `{n}\r\n<script>`: the script is what follows the literal's count.
        Ok(all.split_once("}\r\n").or_else(|| all.split_once("}\n")).map_or(all.clone(), |(_, s)| s.to_owned()))
    }

    pub fn put(&mut self, name: &str, text: &str) -> Res<()> {
        self.must(&format!("PUTSCRIPT {} {{{}+}}\r\n{text}", quoted(name), text.len()), "keep the away reply").map(|_| ())
    }

    /// Makes `name` the script that runs; an empty name stops them all.
    pub fn activate(&mut self, name: &str) -> Res<()> {
        self.must(&format!("SETACTIVE {}", quoted(name)), "turn the filter on or off").map(|_| ())
    }

    pub fn logout(mut self) {
        let _ = self.run("LOGOUT");
    }
}

/// The quoted strings of a line, and its bare words, in order (`"SIEVE" "fileinto vacation"` → two).
fn strings(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut chars = line.trim_end().chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                let mut s = String::new();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => {
                            if let Some(n) = chars.next() {
                                s.push(n);
                            }
                        }
                        '"' => break,
                        _ => s.push(c),
                    }
                }
                out.push(s);
            }
            c if c.is_whitespace() || c == '(' || c == ')' => {}
            _ => {
                let mut s = String::from(c);
                while let Some(&n) = chars.peek() {
                    if n.is_whitespace() || n == '"' {
                        break;
                    }
                    s.push(n);
                    chars.next();
                }
                out.push(s);
            }
        }
    }
    out
}

/// Reads the away reply from the server.
pub fn read_away(s: &mut Sieve) -> Res<AwayState> {
    if !s.has("vacation") {
        return Ok(AwayState::not_here("This account's mail server has no away reply Mobius can set."));
    }
    let scripts = s.scripts()?;
    let ours = scripts.iter().find(|(n, _)| n == SCRIPT);
    let away = match ours {
        Some((_, active)) => read_script(&s.get(SCRIPT)?).map(|(a, _)| Away { on: *active, ..a }).unwrap_or_default(),
        None => Away::default(),
    };
    let away = Away { days: if away.days == 0 { 1 } else { away.days }, ..away };
    Ok(AwayState { available: true, why: None, dates: s.has("date") && s.has("relational"), away })
}

/// Sets the away reply on the server: writes Mobius's script and runs it (keeping a script that already ran), or turns
/// it off and gives the run back to that script.
pub fn write_away(s: &mut Sieve, away: Away, address: &str) -> Res<AwayState> {
    if !s.has("vacation") {
        return Err("This account's mail server has no away reply Mobius can set.".into());
    }
    let mut away = away.tidy();
    let dates = s.has("date") && s.has("relational");
    if !dates {
        away.start = None;
        away.end = None;
    }
    let scripts = s.scripts()?;
    let running = scripts.iter().find(|(_, a)| *a).map(|(n, _)| n.clone());
    let before = if scripts.iter().any(|(n, _)| n == SCRIPT) { read_script(&s.get(SCRIPT)?).and_then(|(_, k)| k) } else { None };
    // What runs when Mobius's script doesn't: what ran before it, or what runs now if that isn't Mobius's.
    let keep = match running.as_deref() {
        Some(SCRIPT) => before,
        Some(other) => Some(other.to_owned()),
        None => None,
    }
    .filter(|k| scripts.iter().any(|(n, _)| n == k));
    if away.on && keep.is_some() && !s.has("include") {
        return Err(format!("This mail server already runs filters of its own (\u{201c}{}\u{201d}) and can't run the away reply beside them. Set the away reply where those filters are kept.", keep.unwrap_or_default()));
    }
    s.put(SCRIPT, &script(&away, address, keep.as_deref()))?;
    if away.on {
        s.activate(SCRIPT)?;
    } else if running.as_deref() == Some(SCRIPT) {
        s.activate(keep.as_deref().unwrap_or(""))?;
    }
    Ok(AwayState { available: true, why: None, dates, away })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// A ManageSieve server for tests: its scripts, which runs, and the commands it was sent.
    pub struct Fake {
        pub scripts: Vec<(String, String)>,
        pub active: Option<String>,
        pub extensions: &'static str,
        pub said: Vec<String>,
    }

    pub fn fake_server(fake: Arc<Mutex<Fake>>) -> std::net::SocketAddr {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(stream) = stream else { break };
                let fake = fake.clone();
                std::thread::spawn(move || serve(stream, &fake));
            }
        });
        addr
    }

    fn serve(stream: TcpStream, fake: &Arc<Mutex<Fake>>) {
        let mut out = stream.try_clone().unwrap();
        let mut reader = BufReader::new(stream);
        let ext = fake.lock().unwrap().extensions;
        let _ = write!(out, "\"IMPLEMENTATION\" \"Fake\"\r\n\"SIEVE\" \"{ext}\"\r\n\"SASL\" \"PLAIN\"\r\nOK \"Hello\"\r\n");
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 {
                return;
            }
            let line = line.trim_end().to_owned();
            let mut f = fake.lock().unwrap();
            f.said.push(line.clone());
            let words = strings(&line);
            let reply = match words.first().map(String::as_str) {
                Some("AUTHENTICATE") => {
                    let plain = base64::engine::general_purpose::STANDARD.decode(&words[2]).unwrap();
                    if plain.ends_with(b"\0app-pass") { "OK".to_owned() } else { "NO \"Bad\"".to_owned() }
                }
                Some("LISTSCRIPTS") => {
                    let mut r = String::new();
                    for (n, _) in &f.scripts {
                        r.push_str(&format!("\"{n}\"{}\r\n", if f.active.as_deref() == Some(n) { " ACTIVE" } else { "" }));
                    }
                    r + "OK"
                }
                Some("GETSCRIPT") => match f.scripts.iter().find(|(n, _)| *n == words[1]) {
                    Some((_, t)) => format!("{{{}}}\r\n{t}\r\nOK", t.len()),
                    None => "NO \"No such script\"".to_owned(),
                },
                Some("PUTSCRIPT") => {
                    let n: usize = words[2].trim_matches(|c| c == '{' || c == '}' || c == '+').parse().unwrap();
                    let mut body = vec![0; n];
                    reader.read_exact(&mut body).unwrap();
                    let mut rest = String::new();
                    let _ = reader.read_line(&mut rest);
                    let text = String::from_utf8(body).unwrap();
                    f.scripts.retain(|(s, _)| *s != words[1]);
                    f.scripts.push((words[1].clone(), text));
                    "OK".to_owned()
                }
                Some("SETACTIVE") => {
                    f.active = if words[1].is_empty() { None } else { Some(words[1].clone()) };
                    "OK".to_owned()
                }
                Some("LOGOUT") => {
                    let _ = write!(out, "OK\r\n");
                    return;
                }
                _ => "NO \"What?\"".to_owned(),
            };
            drop(f);
            let _ = write!(out, "{reply}\r\n");
        }
    }

    fn open(addr: std::net::SocketAddr) -> Sieve {
        let mut s = Sieve::over(Box::new(TcpStream::connect(addr).unwrap())).unwrap();
        s.login("ana@example.org", "app-pass").unwrap();
        s
    }

    #[test]
    fn an_away_reply_is_kept_on_the_server_beside_filters_already_there_and_gives_them_back() {
        let fake = Arc::new(Mutex::new(Fake { scripts: vec![("roundcube".into(), "require \"fileinto\";\n".into())], active: Some("roundcube".into()), extensions: "fileinto vacation date relational include", said: vec![] }));
        let addr = fake_server(fake.clone());
        let mut s = open(addr);
        let state = read_away(&mut s).unwrap();
        assert!(state.available && state.dates && !state.away.on);
        let away = Away { on: true, subject: "Away \"till\" Monday".into(), body: "Back on the 5th.\nAsk Bo for anything urgent.".into(), start: Some("2026-12-31".into()), end: Some("2026-12-20".into()), days: 99 };
        let set = write_away(&mut s, away, "ana@example.org").unwrap();
        assert_eq!((set.away.start.as_deref(), set.away.end.as_deref(), set.away.days), (Some("2026-12-20"), Some("2026-12-31"), 30));
        {
            let f = fake.lock().unwrap();
            assert_eq!(f.active.as_deref(), Some(SCRIPT));
            let text = &f.scripts.iter().find(|(n, _)| n == SCRIPT).unwrap().1;
            assert!(text.contains("require [\"vacation\", \"date\", \"relational\", \"include\"];"), "{text}");
            assert!(text.contains("currentdate :value \"ge\" \"date\" \"2026-12-20\""));
            assert!(text.contains(":subject \"Away \\\"till\\\" Monday\""));
            assert!(text.contains("include :personal \"roundcube\";"));
        }
        // Read back as set, from a new connection.
        s.logout();
        let mut s = open(addr);
        let back = read_away(&mut s).unwrap();
        assert!(back.away.on);
        assert_eq!(back.away.subject, "Away \"till\" Monday");
        // Setting it again doesn't lose what to give back; turning it off gives the run back.
        write_away(&mut s, Away { subject: "Away".into(), ..back.away.clone() }, "ana@example.org").unwrap();
        write_away(&mut s, Away { on: false, ..back.away }, "ana@example.org").unwrap();
        assert_eq!(fake.lock().unwrap().active.as_deref(), Some("roundcube"));
        let mut s = open(addr);
        let off = read_away(&mut s).unwrap();
        assert!(!off.away.on && off.away.body.starts_with("Back on the 5th."));
    }

    #[test]
    fn a_server_without_include_is_not_overrun_and_one_without_vacation_says_so() {
        let fake = Arc::new(Mutex::new(Fake { scripts: vec![("mine".into(), "keep;".into())], active: Some("mine".into()), extensions: "fileinto vacation", said: vec![] }));
        let mut s = open(fake_server(fake.clone()));
        let err = write_away(&mut s, Away { on: true, body: "Away".into(), ..Away::default() }, "ana@example.org").unwrap_err();
        assert!(err.contains("\u{201c}mine\u{201d}"), "{err}");
        assert_eq!(fake.lock().unwrap().active.as_deref(), Some("mine"));
        // No date extension: the dates are dropped rather than refused.
        let fake2 = Arc::new(Mutex::new(Fake { scripts: vec![], active: None, extensions: "vacation", said: vec![] }));
        let mut s = open(fake_server(fake2.clone()));
        let set = write_away(&mut s, Away { on: true, body: "Away".into(), start: Some("2026-12-20".into()), ..Away::default() }, "ana@example.org").unwrap();
        assert!(!set.dates && set.away.start.is_none());
        assert!(!fake2.lock().unwrap().scripts[0].1.contains("currentdate"));
        let none = Arc::new(Mutex::new(Fake { scripts: vec![], active: None, extensions: "fileinto", said: vec![] }));
        let mut s = open(fake_server(none));
        assert!(!read_away(&mut s).unwrap().available);
        assert!(web_only("imap.gmail.com").is_some() && web_only("imap.mail.me.com").is_some() && web_only("mail.example.org").is_none());
    }
}
