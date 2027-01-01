//! The words a phone service and a phone say to each other (SIP, RFC 3261): reading and writing them, signing in, and
//! a call's description (SDP). Everything here came over the network, so nothing in it is taken on trust.

use crate::g711::Law;
use std::fmt::Write as _;
use std::net::{IpAddr, SocketAddr};

/// The longest message read: more than one packet holds.
pub const MOST: usize = 65_535;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Start {
    Request { method: String, to: String },
    Response { code: u16, reason: String },
}

#[derive(Clone, Debug)]
pub struct Message {
    pub start: Start,
    /// In the order they came, names as the short or long form's long one, in small letters.
    headers: Vec<(String, String)>,
    pub body: String,
}

fn long_name(name: &str) -> String {
    let name = name.trim().to_ascii_lowercase();
    match name.as_str() {
        "v" => "via",
        "f" => "from",
        "t" => "to",
        "i" => "call-id",
        "m" => "contact",
        "c" => "content-type",
        "l" => "content-length",
        other => other,
    }
    .to_owned()
}

impl Message {
    pub fn request(method: &str, to: &str) -> Message {
        Message { start: Start::Request { method: method.to_owned(), to: to.to_owned() }, headers: Vec::new(), body: String::new() }
    }

    /// An answer to `asked`, with what every answer repeats of it. `tag` names our end of the call.
    pub fn answer(asked: &Message, code: u16, reason: &str, tag: &str) -> Message {
        let mut m = Message { start: Start::Response { code, reason: reason.to_owned() }, headers: Vec::new(), body: String::new() };
        for (name, value) in &asked.headers {
            match name.as_str() {
                "via" | "from" | "call-id" | "cseq" => m.headers.push((name.clone(), value.clone())),
                "record-route" if code < 300 => m.headers.push((name.clone(), value.clone())),
                "to" => m.headers.push((name.clone(), if code > 100 && tag_of(value).is_none() { format!("{value};tag={tag}") } else { value.clone() })),
                _ => {}
            }
        }
        m
    }

    #[must_use]
    pub fn with(mut self, name: &str, value: impl Into<String>) -> Message {
        self.headers.push((name.to_ascii_lowercase(), value.into()));
        self
    }

    #[must_use]
    pub fn saying(mut self, kind: &str, body: String) -> Message {
        self.headers.push(("content-type".to_owned(), kind.to_owned()));
        self.body = body;
        self
    }

    pub fn read(bytes: &[u8]) -> Option<Message> {
        let text = String::from_utf8_lossy(bytes);
        let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
        let mut lines = head.split("\r\n");
        let first = lines.next()?;
        let start = if let Some(rest) = first.strip_prefix("SIP/2.0 ") {
            let (code, reason) = rest.split_once(' ').unwrap_or((rest, ""));
            Start::Response { code: code.parse().ok().filter(|c| (100..700).contains(c))?, reason: reason.to_owned() }
        } else {
            let mut parts = first.split(' ');
            let (method, to, version) = (parts.next()?, parts.next()?, parts.next()?);
            if version != "SIP/2.0" || method.is_empty() || !method.bytes().all(|b| b.is_ascii_uppercase()) {
                return None;
            }
            Start::Request { method: method.to_owned(), to: to.to_owned() }
        };
        let mut headers: Vec<(String, String)> = Vec::new();
        for line in lines {
            if line.starts_with([' ', '\t']) {
                // A long header goes on here.
                let (_, value) = headers.last_mut()?;
                value.push(' ');
                value.push_str(line.trim());
                continue;
            }
            let (name, value) = line.split_once(':')?;
            headers.push((long_name(name), value.trim().to_owned()));
        }
        let m = Message { start, headers, body: body.to_owned() };
        // Without these nothing can be answered.
        (m.get("call-id").is_some() && m.get("cseq").is_some() && m.get("via").is_some() && m.get("from").is_some() && m.get("to").is_some()).then_some(m)
    }

    pub fn write(&self) -> Vec<u8> {
        let mut out = match &self.start {
            Start::Request { method, to } => format!("{method} {to} SIP/2.0\r\n"),
            Start::Response { code, reason } => format!("SIP/2.0 {code} {reason}\r\n"),
        };
        for (name, value) in &self.headers {
            // One value is one line, whatever it was made from.
            let value: String = value.chars().filter(|c| !c.is_control()).collect();
            let _ = write!(out, "{name}: {value}\r\n");
        }
        let _ = write!(out, "content-length: {}\r\n\r\n", self.body.len());
        out.push_str(&self.body);
        out.into_bytes()
    }

    pub fn get(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }

    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> {
        self.headers.iter().filter(move |(n, _)| n == name).map(|(_, v)| v.as_str())
    }

    pub fn method(&self) -> Option<&str> {
        match &self.start {
            Start::Request { method, .. } => Some(method),
            Start::Response { .. } => None,
        }
    }

    pub fn code(&self) -> Option<u16> {
        match &self.start {
            Start::Response { code, .. } => Some(*code),
            Start::Request { .. } => None,
        }
    }

    /// The number and the method of its `CSeq`.
    pub fn sequence(&self) -> Option<(u32, &str)> {
        let (n, method) = self.get("cseq")?.split_once(' ')?;
        Some((n.parse().ok()?, method.trim()))
    }

    /// Which asking this belongs to: the same again when it was sent twice.
    pub fn branch(&self) -> &str {
        self.get("via").and_then(|v| param(v, "branch")).unwrap_or("")
    }
}

/// A parameter after a header's value: `;tag=abc`.
pub fn param<'a>(value: &'a str, name: &str) -> Option<&'a str> {
    // What lies inside <...> has parameters of its own.
    let after = value.rsplit_once('>').map_or(value, |(_, rest)| rest);
    after.split(';').skip(1).find_map(|p| {
        let (n, v) = p.split_once('=').unwrap_or((p, ""));
        n.trim().eq_ignore_ascii_case(name).then(|| v.trim().trim_matches('"'))
    })
}

pub fn tag_of(value: &str) -> Option<&str> {
    param(value, "tag").filter(|t| !t.is_empty())
}

/// The address in a From, To or Contact: what is inside <...>, or all of it up to its parameters.
pub fn address(value: &str) -> &str {
    match value.split_once('<') {
        Some((_, rest)) => rest.split('>').next().unwrap_or(""),
        None => value.split(';').next().unwrap_or("").trim(),
    }
}

/// Who is calling, as the service says it: a number, and a name where there is one. Both can be made up by the caller,
/// so they are shown and never used to decide anything.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Caller {
    /// Digits, with a + where it came with one. Empty when it is hidden.
    pub number: String,
    pub name: String,
}

pub fn caller(invite: &Message) -> Caller {
    // What the service itself vouches for comes first; From is what the caller's phone said.
    let value = invite.all("p-asserted-identity").find(|v| address(v).starts_with("tel:")).or_else(|| invite.get("p-asserted-identity")).or_else(|| invite.get("from")).unwrap_or("");
    let hidden = invite.get("privacy").is_some_and(|p| p.contains("id") || p.contains("user")) || invite.get("from").is_some_and(|f| f.to_ascii_lowercase().contains("anonymous"));
    if hidden {
        return Caller::default();
    }
    let at = address(value);
    let who = at.split_once(':').map_or(at, |(_, rest)| rest);
    let who = who.split(['@', ';']).next().unwrap_or("");
    let plus = who.starts_with('+') || who.starts_with("%2B");
    let digits: String = who.trim_start_matches("%2B").chars().filter(char::is_ascii_digit).take(20).collect();
    let number = if digits.is_empty() || !who.trim_start_matches("%2B").chars().all(|c| c.is_ascii_digit() || "+-.() ".contains(c)) { String::new() } else { format!("{}{digits}", if plus { "+" } else { "" }) };
    let name = value.split_once('<').map_or("", |(name, _)| name).trim().trim_matches('"').trim();
    // Often only the number again.
    let name: String = if name.chars().any(char::is_alphabetic) { name.chars().filter(|c| !c.is_control()).take(60).collect() } else { String::new() };
    Caller { number, name }
}

/// What a service wants proved before it lets a line in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Challenge {
    realm: String,
    nonce: String,
    opaque: Option<String>,
    with_auth: bool,
    proxy: bool,
}

/// `Digest realm="a, b", nonce=...` as names and values: a comma inside quotes is part of its value.
fn pairs(value: &str) -> Vec<(String, String)> {
    let (mut out, mut part, mut quoted) = (Vec::new(), String::new(), false);
    for c in value.chars().chain([',']) {
        match c {
            '"' => quoted = !quoted,
            ',' if !quoted => {
                if let Some((n, v)) = part.split_once('=') {
                    out.push((n.trim().to_ascii_lowercase(), v.trim().to_owned()));
                }
                part.clear();
            }
            c => part.push(c),
        }
    }
    out
}

/// The challenge in a 401 or 407 we can answer.
pub fn challenge(m: &Message) -> Option<Challenge> {
    let proxy = m.code() == Some(407);
    m.all(if proxy { "proxy-authenticate" } else { "www-authenticate" }).find_map(|v| {
        let rest = v.get(..7).filter(|d| d.eq_ignore_ascii_case("digest ")).map(|_| &v[7..])?;
        let p = pairs(rest);
        let get = |n: &str| p.iter().find(|(k, _)| k == n).map(|(_, v)| v.clone());
        if get("algorithm").is_some_and(|a| !a.eq_ignore_ascii_case("md5")) {
            return None;
        }
        let qop = get("qop");
        let with_auth = qop.as_ref().is_some_and(|q| q.split(',').any(|q| q.trim().eq_ignore_ascii_case("auth")));
        (qop.is_none() || with_auth).then_some(())?;
        Some(Challenge { realm: get("realm").unwrap_or_default(), nonce: get("nonce")?, opaque: get("opaque"), with_auth, proxy })
    })
}

fn md5_of(text: &str) -> String {
    format!("{:x}", md5::compute(text.as_bytes()))
}

/// The header that proves the password without saying it.
pub fn proof(c: &Challenge, user: &str, password: &str, method: &str, to: &str, once: &str) -> (&'static str, String) {
    let (a, b) = (md5_of(&format!("{user}:{}:{password}", c.realm)), md5_of(&format!("{method}:{to}")));
    let mut value = format!("Digest username=\"{user}\", realm=\"{}\", nonce=\"{}\", uri=\"{to}\", algorithm=MD5", c.realm, c.nonce);
    let response = if c.with_auth {
        let _ = write!(value, ", qop=auth, nc=00000001, cnonce=\"{once}\"");
        md5_of(&format!("{a}:{}:00000001:{once}:auth:{b}", c.nonce))
    } else {
        md5_of(&format!("{a}:{}:{b}", c.nonce))
    };
    let _ = write!(value, ", response=\"{response}\"");
    if let Some(o) = &c.opaque {
        let _ = write!(value, ", opaque=\"{o}\"");
    }
    (if c.proxy { "proxy-authorization" } else { "authorization" }, value)
}

/// Whether a proof is right: the pretend service's side.
pub fn proved(header: &str, user: &str, password: &str, method: &str, nonce: &str) -> bool {
    let p = pairs(header.get(7..).unwrap_or(""));
    let get = |n: &str| p.iter().find(|(k, _)| k == n).map_or("", |(_, v)| v.as_str());
    let c = Challenge { realm: get("realm").to_owned(), nonce: nonce.to_owned(), opaque: None, with_auth: get("qop") == "auth", proxy: false };
    let (_, right) = proof(&c, user, password, method, get("uri"), get("cnonce"));
    let right = pairs(&right[7..]);
    get("username") == user && get("nonce") == nonce && right.iter().any(|(k, v)| k == "response" && v == get("response"))
}

/// Where a call's sound goes, and how it is packed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sound {
    pub to: SocketAddr,
    pub law: Law,
}

/// Reads a call's description: the first sound in it we can carry. None when there is none, as when it must be sealed.
pub fn read_sound(sdp: &str) -> Option<Sound> {
    let (mut ip, mut found): (Option<IpAddr>, Option<(u16, Law)>) = (None, None);
    let mut in_sound = false;
    for line in sdp.lines().map(str::trim) {
        if let Some(rest) = line.strip_prefix("c=IN ") {
            let at = rest.split(' ').nth(1).and_then(|a| a.split('/').next()).and_then(|a| a.parse().ok());
            // One for the sound itself wins over the one for the whole call.
            if (found.is_none() && !in_sound) || in_sound {
                ip = at.or(ip);
            }
        } else if let Some(rest) = line.strip_prefix("m=") {
            in_sound = false;
            let mut parts = rest.split(' ');
            if found.is_none() && parts.next() == Some("audio") {
                let port = parts.next().and_then(|p| p.split('/').next()).and_then(|p| p.parse::<u16>().ok()).unwrap_or(0);
                let plain = parts.next() == Some("RTP/AVP");
                // In the caller's order.
                let law = parts.find_map(|n| match n {
                    "0" => Some(Law::Mu),
                    "8" => Some(Law::A),
                    _ => None,
                });
                if let (true, true, Some(law)) = (port != 0, plain, law) {
                    found = Some((port, law));
                    in_sound = true;
                }
            }
        }
    }
    let (port, law) = found?;
    Some(Sound { to: SocketAddr::new(ip?, port), law })
}

/// Our side's description.
pub fn write_sound(at: SocketAddr, law: Law, number: u64) -> String {
    let kind = if at.is_ipv6() { "IP6" } else { "IP4" };
    let ip = at.ip();
    format!("v=0\r\no=- {number} 1 IN {kind} {ip}\r\ns=-\r\nc=IN {kind} {ip}\r\nt=0 0\r\nm=audio {} RTP/AVP {n}\r\na=rtpmap:{n} {}/8000\r\na=ptime:20\r\na=sendrecv\r\n", at.port(), law.name(), n = law.number())
}

/// A name nothing else has.
pub fn token() -> String {
    let mut bytes = [0u8; 12];
    // Without randomness a name is still needed: two lines never share the time to a nanosecond.
    if getrandom::fill(&mut bytes).is_err() {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
        bytes.copy_from_slice(&now.to_le_bytes()[..12]);
    }
    bytes.iter().fold(String::new(), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const INVITE: &str = "INVITE sip:100@10.0.0.5 SIP/2.0\r\nv: SIP/2.0/UDP 1.2.3.4:5060;branch=z9hG4bKabc\r\nRecord-Route: <sip:1.2.3.4;lr>\r\nf: \"Dr. Lee's Office\" <sip:+15035550110@1.2.3.4;user=phone>;tag=one\r\nTo: <sip:100@10.0.0.5>\r\nCall-ID: x@y\r\nCSeq: 7 INVITE\r\nSubject: a long\r\n one\r\n\r\nv=0\r\nc=IN IP4 1.2.3.4\r\nm=audio 4000 RTP/AVP 18 8 0 101\r\n";

    #[test]
    fn a_call_is_read_and_answered_with_what_it_must_repeat() {
        let m = Message::read(INVITE.as_bytes()).unwrap();
        assert_eq!(m.method(), Some("INVITE"));
        assert_eq!((m.branch(), m.sequence(), m.get("subject")), ("z9hG4bKabc", Some((7, "INVITE")), Some("a long one")));
        assert_eq!(caller(&m), Caller { number: "+15035550110".into(), name: "Dr. Lee's Office".into() });
        assert_eq!(read_sound(&m.body), Some(Sound { to: "1.2.3.4:4000".parse().unwrap(), law: Law::A }));
        let back = Message::read(&Message::answer(&m, 200, "OK", "ours").write()).unwrap();
        assert_eq!((back.code(), back.get("record-route"), tag_of(back.get("to").unwrap()), tag_of(back.get("from").unwrap())), (Some(200), Some("<sip:1.2.3.4;lr>"), Some("ours"), Some("one")));
    }

    #[test]
    fn a_hidden_number_stays_hidden_and_the_service_is_believed_over_the_phone() {
        let hidden = INVITE.replace("\"Dr. Lee's Office\" <sip:+15035550110@1.2.3.4;user=phone>", "\"Anonymous\" <sip:anonymous@anonymous.invalid>");
        assert_eq!(caller(&Message::read(hidden.as_bytes()).unwrap()), Caller::default());
        let vouched = INVITE.replace("Call-ID", "P-Asserted-Identity: <tel:+15035550199>\r\nCall-ID");
        assert_eq!(caller(&Message::read(vouched.as_bytes()).unwrap()).number, "+15035550199");
    }

    #[test]
    fn what_is_no_message_is_left_alone() {
        for junk in ["", "\r\n\r\n", "GET / HTTP/1.1\r\nHost: a\r\n\r\n", "SIP/2.0 9999 No\r\n\r\n", "INVITE sip:a SIP/2.0\r\nno colon\r\n\r\n", "INVITE sip:a SIP/2.0\r\n folded first\r\n\r\n"] {
            assert!(Message::read(junk.as_bytes()).is_none(), "{junk:?}");
        }
        assert_eq!(read_sound("c=IN IP4 1.2.3.4\r\nm=audio 4000 RTP/SAVP 0\r\n"), None, "sealed sound is not carried");
        assert_eq!(read_sound("c=IN IP4 1.2.3.4\r\nm=audio 0 RTP/AVP 0\r\n"), None);
    }

    #[test]
    fn a_line_cannot_be_broken_by_what_a_caller_sends() {
        let out = String::from_utf8(Message::request("BYE", "sip:a").with("X", "a\r\nEvil: 1").write()).unwrap();
        assert!(!out.contains("\r\nEvil"));
    }

    #[test]
    fn the_password_is_proved_as_the_standard_has_it() {
        // RFC 2617, 3.5.
        let c = Challenge { realm: "testrealm@host.com".into(), nonce: "dcd98b7102dd2f0e8b11d0f600bfb0c093".into(), opaque: None, with_auth: true, proxy: false };
        let (_, v) = proof(&c, "Mufasa", "Circle Of Life", "GET", "/dir/index.html", "0a4f113b");
        assert!(v.contains("response=\"6629fae49393a05397450978507c4ef1\""), "{v}");
        assert!(proved(&v, "Mufasa", "Circle Of Life", "GET", &c.nonce));
        assert!(!proved(&v, "Mufasa", "Circle of Life", "GET", &c.nonce));
        let asked = Message::read(b"SIP/2.0 401 No\r\nVia: a\r\nFrom: a\r\nTo: a\r\nCall-ID: a\r\nCSeq: 1 REGISTER\r\nWWW-Authenticate: Digest realm=\"a, b\", algorithm=SHA-256, nonce=\"n\"\r\nWWW-Authenticate: Digest realm=\"a, b\", nonce=\"n\", qop=\"auth,auth-int\"\r\n\r\n").unwrap();
        assert_eq!(challenge(&asked), Some(Challenge { realm: "a, b".into(), nonce: "n".into(), opaque: None, with_auth: true, proxy: false }));
    }
}
