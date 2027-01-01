//! Mail that is not kept on this computer. Mobius keeps the newest of each mailbox (`DAYS` and `MAX_PER_MAILBOX` in
//! store.rs); the rest stays on the account's server and is asked for when a search, or the end of a list, goes past what
//! is here. A page of it is headers and the start of the words; a whole message comes when it is opened. Nothing of it is
//! written to disk, and mailboxes are opened for reading only, so nothing on the server changes.
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Mutex;

use serde_json::{Value, json};

use super::imap::{Ask, Glance, Imap, Mailbox};
use super::search::Search;
use super::store::{Account, Mail, Message, bare_id, new_id, secret_name};

type Res<T> = Result<T, String>;

/// How many a page has, and how many are asked for at once from one mailbox.
const PAGE: usize = 50;
/// Looks begun and not finished that are remembered: the window has one, Mobius another.
const MOST_LOOKS: usize = 4;
/// Whole messages held for a while, so a file in one, or a reply to it, does not fetch it again.
const MOST_HELD: usize = 20;
const MOST_HELD_BYTES: usize = 40 * 1024 * 1024;

#[derive(Default)]
pub struct Older {
    looks: Mutex<Vec<Look>>,
    held: Mutex<VecDeque<(String, Vec<u8>)>>,
}

/// What is looked for: one of the lists (`inbox`, `sent`, `archive` for Done, `flagged`, `all`), the words, and one
/// account only. `from`: the look to go on with.
pub struct Asked<'a> {
    pub mailbox: &'a str,
    pub query: &'a str,
    pub account: Option<&'a str>,
    pub from: Option<&'a str>,
}

struct Look {
    id: String,
    mailbox: String,
    query: String,
    /// The accounts whose server has not answered yet.
    unasked: Vec<String>,
    places: Vec<Place>,
    /// What the list has already, and what was given before, by message id and by id here.
    had: HashSet<String>,
}

impl Look {
    fn searching(&self) -> bool {
        !self.query.trim().is_empty()
    }
}

/// One mailbox of one account: the messages still to look at (oldest first), and those read and not given yet.
struct Place {
    account: Account,
    which: &'static str,
    name: String,
    validity: u32,
    uids: Vec<u32>,
    ready: VecDeque<Message>,
}

pub fn is_older(id: &str) -> bool {
    id.split('/').nth(1).is_some_and(|b| b.starts_with("older."))
}

/// `<account>/older.<mailbox>.<validity>/<uid>`: the number means this message only while the mailbox's validity is the same.
fn older_id(account: &str, which: &str, validity: u32, uid: u32) -> String {
    format!("{account}/older.{which}.{validity}/{uid}")
}

fn parts_of(id: &str) -> Option<(&str, &str, u32, u32)> {
    let mut parts = id.split('/');
    let (account, place, uid) = (parts.next()?, parts.next()?, parts.next()?.parse().ok()?);
    let (which, validity) = place.strip_prefix("older.")?.split_once('.')?;
    Some((account, which, validity.parse().ok()?, uid))
}

/// An account's own mailbox for the Inbox, Sent, the archive, or all of its mail.
pub fn mailbox_of(boxes: &[Mailbox], which: &str) -> Option<Mailbox> {
    let special = |s: &str| boxes.iter().find(|b| b.special.as_deref().is_some_and(|x| x.eq_ignore_ascii_case(s)));
    match which {
        "inbox" => boxes.iter().find(|b| b.name.eq_ignore_ascii_case("INBOX")),
        "archive" => special("\\Archive").or_else(|| special("\\All")).or_else(|| boxes.iter().find(|b| b.name.eq_ignore_ascii_case("Archive"))),
        "all" => special("\\All"),
        _ => special("\\Sent").or_else(|| boxes.iter().find(|b| ["Sent", "Sent Messages", "Sent Items", "[Gmail]/Sent Mail"].contains(&b.name.as_str()))),
    }
    .cloned()
}

/// Which mailboxes a list's older mail is in. A search from the inbox looks in the archive too: what was done with long ago
/// is there.
fn places_for(boxes: &[Mailbox], mailbox: &str, searching: bool) -> Vec<(&'static str, Mailbox)> {
    let wanted: &[&'static str] = match mailbox {
        "sent" => &["sent"],
        "archive" => &["archive"],
        "inbox" if !searching => &["inbox"],
        // One mailbox with everything in it, where the server has that.
        "inbox" | "all" | "flagged" if mailbox_of(boxes, "all").is_some() => &["all"],
        "inbox" => &["inbox", "archive"],
        _ => &["inbox", "archive", "sent"],
    };
    wanted.iter().filter_map(|w| Some((*w, mailbox_of(boxes, w)?))).collect()
}

fn day(ms: i64) -> Option<String> {
    Some(chrono::DateTime::from_timestamp_millis(ms)?.format("%-d-%b-%Y").to_string())
}

/// The search as the server takes it. Words are looked for in the whole message, not only in its start.
fn asks_of(search: &Search, mailbox: &str, google: bool) -> Vec<Ask> {
    let ask = |key: &'static str, value: &str| Ask { key, value: Some(value.to_owned()), bare: false };
    let is = |key: &'static str| Ask { key, value: None, bare: false };
    let on = |key: &'static str, ms: i64| day(ms).map(|d| Ask { key, value: Some(d), bare: true });
    let mut out: Vec<Ask> = Vec::new();
    out.extend(search.words.iter().map(|w| ask("TEXT", w)));
    out.extend(search.from.iter().map(|w| ask("FROM", w)));
    out.extend(search.to.iter().flat_map(|w| [ask("OR TO", w), ask("CC", w)]));
    out.extend(search.subject.iter().map(|w| ask("SUBJECT", w)));
    out.extend(search.unread.map(|u| is(if u { "UNSEEN" } else { "SEEN" })));
    if search.flagged || mailbox == "flagged" {
        out.push(is("FLAGGED"));
    }
    out.extend(search.before_ms.and_then(|t| on("SENTBEFORE", t)));
    out.extend(search.after_ms.and_then(|t| on("SENTSINCE", t)));
    if search.attachment {
        // No server is asked this the same way: Google has a word for it, and elsewhere a message with files is a mixed one.
        out.push(if google { ask("X-GM-RAW", "has:attachment") } else { ask("HEADER Content-Type", "multipart/mixed") });
    }
    if google && mailbox == "archive" {
        out.push(ask("X-GM-RAW", "-in:inbox -in:sent -in:drafts"));
    }
    out.push(is("UNDELETED"));
    out
}

fn is_google(account: &Account) -> bool {
    ["imap.gmail.com", "imap.googlemail.com"].contains(&account.imap_host.as_str())
}

impl Mail {
    fn signed_in(&self, account: &Account) -> Res<Imap> {
        let password = self.secrets.get(&secret_name(&account.id)).ok_or("The password for this account is missing.")?;
        let mut client = (self.connector)(&account.imap_host, account.imap_port)?;
        client.login(&account.email, &password)?;
        Ok(client)
    }

    /// A page of mail that is not in the list already, newest first: `messages`, `more` (the look to go on with, or null
    /// when that was all), and the accounts whose server gave no answer.
    pub fn older(&self, asked: &Asked) -> Res<Value> {
        let mut problems: Vec<Value> = Vec::new();
        let mut lines: HashMap<String, Imap> = HashMap::new();
        let mut look = match asked.from {
            Some(id) => {
                let mut looks = self.older.looks.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                let at = looks.iter().position(|l| l.id == id).ok_or("That search is over. Search again.")?;
                looks.remove(at)
            }
            None => self.begin(asked),
        };
        self.ask_servers(&mut look, &mut lines, &mut problems);
        let mut page: Vec<Message> = Vec::new();
        'page: while page.len() < PAGE {
            // The newest of every mailbox stands ready before one is taken, so the pages follow on from each other.
            for i in 0..look.places.len() {
                while look.places[i].ready.is_empty() && !look.places[i].uids.is_empty() {
                    let account = look.places[i].account.clone();
                    if let Err(problem) = self.read_on(&mut look, i, &mut lines) {
                        problems.push(json!({ "account": account.email, "message": problem }));
                        break 'page;
                    }
                }
            }
            let Some(next) = look.places.iter_mut().filter(|p| !p.ready.is_empty()).max_by_key(|p| p.ready[0].date_ms) else { break };
            page.extend(next.ready.pop_front());
        }
        for (_, line) in lines {
            line.logout();
        }
        let more = (!look.unasked.is_empty() || look.places.iter().any(|p| !p.ready.is_empty() || !p.uids.is_empty())).then(|| look.id.clone());
        if more.is_some() {
            let mut looks = self.older.looks.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if looks.len() >= MOST_LOOKS {
                looks.remove(0);
            }
            looks.push(look);
        }
        Ok(json!({ "messages": page, "more": more, "problems": problems }))
    }

    /// A new look: every account is still to be asked, and what the list shows from here is not given twice.
    fn begin(&self, asked: &Asked) -> Look {
        let unasked: Vec<String> = self.lock().accounts.iter().filter(|a| !a.is_local() && asked.account.is_none_or(|id| a.id == id)).map(|a| a.id.clone()).collect();
        let from = match asked.mailbox { "archive" | "flagged" => "all", other => other };
        let shown = self.list(from, "all", asked.query, super::store::LIST_MOST);
        let here = |m: &&Value| match asked.mailbox {
            "archive" => m["archived"] == true,
            "flagged" => m["flagged"] == true,
            _ => true,
        };
        let mut had: HashSet<String> = HashSet::new();
        for m in shown.as_array().into_iter().flatten().filter(here) {
            had.extend(m["id"].as_str().map(str::to_owned));
            had.extend(m["messageId"].as_str().map(|id| bare_id(id).to_owned()).filter(|id| !id.is_empty()));
        }
        Look { id: new_id(), mailbox: asked.mailbox.to_owned(), query: asked.query.to_owned(), unasked, places: Vec::new(), had }
    }

    /// Asks the servers not asked yet what they have, all at once: the slowest is waited for, not their sum. One that
    /// gives no answer is asked again with the next page.
    fn ask_servers(&self, look: &mut Look, lines: &mut HashMap<String, Imap>, problems: &mut Vec<Value>) {
        let wanted = std::mem::take(&mut look.unasked);
        let accounts: Vec<Account> = self.lock().accounts.iter().filter(|a| wanted.contains(&a.id)).cloned().collect();
        let (mailbox, search, searching) = (look.mailbox.as_str(), Search::read(&look.query), look.searching());
        let answers: Vec<(Account, Res<(Imap, Vec<Place>)>)> = std::thread::scope(|s| {
            let asking: Vec<_> = accounts
                .into_iter()
                .map(|a| {
                    let (of, search) = (a.clone(), &search);
                    (a, s.spawn(move || self.find_in(&of, mailbox, search, searching)))
                })
                .collect();
            asking.into_iter().map(|(a, t)| (a, t.join().unwrap_or_else(|_| Err("The mail server could not be asked.".into())))).collect()
        });
        for (account, answer) in answers {
            match answer {
                Ok((line, mut found)) => {
                    for p in found.iter_mut().filter(|p| p.which == "inbox" || p.which == "sent") {
                        let start = format!("{}/{}/", p.account.id, p.which);
                        p.uids.retain(|uid| !look.had.contains(&format!("{start}{uid}")));
                    }
                    lines.insert(account.id.clone(), line);
                    look.places.extend(found);
                }
                Err(message) => {
                    problems.push(json!({ "account": account.email, "message": message }));
                    look.unasked.push(account.id);
                }
            }
        }
    }

    fn find_in(&self, account: &Account, mailbox: &str, search: &Search, searching: bool) -> Res<(Imap, Vec<Place>)> {
        let mut client = self.signed_in(account)?;
        let boxes = client.list()?;
        let asks = asks_of(search, mailbox, is_google(account));
        let mut places = Vec::new();
        for (which, mailbox) in places_for(&boxes, mailbox, searching) {
            let validity = client.examine(&mailbox.name)?;
            let uids = client.search(&asks)?;
            places.push(Place { account: account.clone(), which, name: mailbox.name, validity, uids, ready: VecDeque::new() });
        }
        Ok((client, places))
    }

    /// The next messages of a mailbox, newest first. They stay to be read when the server does not answer.
    fn read_on(&self, look: &mut Look, at: usize, lines: &mut HashMap<String, Imap>) -> Res<()> {
        // The inbox's own look leaves out what the person wrote.
        let (not_mine, attachment, searching) = (look.mailbox == "inbox", Search::read(&look.query).attachment, look.searching());
        let Look { places, had, .. } = look;
        let place = &mut places[at];
        let id = place.account.id.clone();
        let mut client = match lines.remove(&id) {
            Some(line) => line,
            None => self.signed_in(&place.account)?,
        };
        if client.examine(&place.name)? != place.validity {
            place.uids.clear();
            return Err("That mailbox changed on the server. Search again.".into());
        }
        let from = place.uids.len().saturating_sub(PAGE);
        let got = client.glance(&place.uids[from..])?;
        lines.insert(id, client);
        place.uids.truncate(from);
        let mut read: Vec<Message> = got.iter().map(|g| self.as_listed(place, g)).collect();
        read.sort_by_key(|m| std::cmp::Reverse(m.date_ms));
        let saved = self.lock();
        for m in read {
            let id = bare_id(&m.message_id).to_owned();
            if (!id.is_empty() && !had.insert(id.clone())) || (not_mine && m.mailbox == "sent") || (attachment && m.attachments.is_empty()) {
                continue;
            }
            // It is here after all, found by words further on in it, or done with: then it is that one, with all its ways.
            let here = saved.messages.iter().find(|x| x.account == m.account && if id.is_empty() { x.mailbox == place.which && x.uid == m.uid } else { bare_id(&x.message_id) == id });
            match here {
                // Deleted here; or put off or done with here, so not in the list on purpose.
                Some(x) if x.trashed || !searching => {}
                Some(x) => place.ready.push_back(x.clone()),
                None => place.ready.push_back(m),
            }
        }
        drop(saved);
        Ok(())
    }

    fn as_listed(&self, place: &Place, g: &Glance) -> Message {
        let account = &place.account;
        let mut m = Mail::index_entry(&account.id, if place.which == "sent" { "sent" } else { "inbox" }, g.message.uid, &g.message.flags, &g.message.raw);
        m.id = older_id(&account.id, place.which, place.validity, g.message.uid);
        if m.from.email.eq_ignore_ascii_case(&account.email) {
            "sent".clone_into(&mut m.mailbox);
        }
        if m.date_ms == 0 {
            m.date_ms = chrono::DateTime::parse_from_str(g.message.internal_date.trim(), "%d-%b-%Y %H:%M:%S %z").map_or(0, |d| d.timestamp_millis());
        }
        m.attachments.clone_from(&g.files);
        m.archived = place.which == "archive";
        m.older = true;
        if let Some(c) = self.lock().senders.get(&m.from.email.to_lowercase()) {
            m.category.clone_from(c);
        }
        m
    }

    /// A whole message from the server, or from those just read.
    pub(crate) fn older_raw(&self, id: &str) -> Res<Vec<u8>> {
        if let Some(raw) = self.held(id) {
            return Ok(raw);
        }
        let (account, which, validity, uid) = parts_of(id).ok_or("That message is not known.")?;
        let account = self.lock().accounts.iter().find(|a| a.id == account).cloned().ok_or("That account is gone.")?;
        let mut client = self.signed_in(&account)?;
        let boxes = client.list()?;
        let name = mailbox_of(&boxes, which).ok_or("That mailbox is no longer on the server.")?.name;
        let same = client.examine(&name)? == validity;
        let raw = if same { client.fetch(&[uid])?.into_iter().next().map(|f| f.raw) } else { None };
        client.logout();
        let raw = raw.ok_or("That message is no longer there on the mail server.")?;
        let mut held = self.older.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        held.push_back((id.to_owned(), raw.clone()));
        while held.len() > 1 && (held.len() > MOST_HELD || held.iter().map(|(_, r)| r.len()).sum::<usize>() > MOST_HELD_BYTES) {
            held.pop_front();
        }
        Ok(raw)
    }

    fn held(&self, id: &str) -> Option<Vec<u8>> {
        self.older.held.lock().unwrap_or_else(std::sync::PoisonError::into_inner).iter().find(|(x, _)| x == id).map(|(_, raw)| raw.clone())
    }

    /// What the list would say of an older message that was just open. The server is not asked.
    pub(crate) fn older_known(&self, id: &str) -> Option<Message> {
        let raw = self.held(id)?;
        let (account, which, _, uid) = parts_of(id)?;
        let mut m = Mail::index_entry(account, if which == "sent" { "sent" } else { "inbox" }, uid, &[], &raw);
        id.clone_into(&mut m.id);
        Some(m)
    }

    /// The same, asking the server when it was not.
    pub(crate) fn older_message(&self, id: &str) -> Option<Message> {
        self.older_raw(id).ok()?;
        self.older_known(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mobius_apps::secrets::MemorySecrets;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::Arc;

    type Kept = Vec<(&'static str, Vec<(u32, String)>)>;

    /// A mail server that looks words up, cuts what it gives to what was asked, and takes no command that changes mail.
    fn server(kept: Kept) -> (u16, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let log: Arc<Mutex<Vec<String>>> = Arc::default();
        let (kept, seen) = (Arc::new(kept), log.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (kept, log) = (kept.clone(), seen.clone());
                std::thread::spawn(move || {
                    let mut w = stream.try_clone().unwrap();
                    let mut r = BufReader::new(stream);
                    let _ = w.write_all(b"* OK ready\r\n");
                    let mut open = 0;
                    let mut line = String::new();
                    while { line.clear(); r.read_line(&mut line).unwrap_or(0) > 0 } {
                        while line.trim_end().ends_with('}') {
                            let n: usize = line.trim_end().rsplit('{').next().unwrap().trim_end_matches('}').parse().unwrap();
                            let _ = w.write_all(b"+ go on\r\n");
                            let mut literal = vec![0; n];
                            r.read_exact(&mut literal).unwrap();
                            line = format!("{}\"{}\"", &line[..line.rfind('{').unwrap()], String::from_utf8(literal).unwrap());
                            r.read_line(&mut line).unwrap();
                        }
                        let (tag, rest) = line.trim_end().split_once(' ').unwrap();
                        log.lock().unwrap().push(rest.to_owned());
                        let mut out = Vec::new();
                        let list = &kept[open].1;
                        if rest.starts_with("LIST") {
                            for (name, _) in kept.iter() {
                                let special = match *name { "Sent" => " \\Sent", "Archive" => " \\Archive", "All Mail" => " \\All", _ => "" };
                                out.extend(format!("* LIST (\\HasNoChildren{special}) \"/\" \"{name}\"\r\n").bytes());
                            }
                        } else if rest.starts_with("EXAMINE") {
                            open = kept.iter().position(|(n, _)| rest.contains(&format!("\"{n}\""))).unwrap();
                            out.extend(b"* OK [UIDVALIDITY 5] ok\r\n");
                        } else if rest.starts_with("UID SEARCH") {
                            let words: Vec<String> = rest.split("TEXT \"").skip(1).map(|w| w.split('"').next().unwrap().to_lowercase()).collect();
                            let recent = rest.contains(" SINCE ");
                            let uids: Vec<String> = list.iter().filter(|(uid, raw)| (!recent || *uid > 1000) && words.iter().all(|w| raw.to_lowercase().contains(w))).map(|(u, _)| u.to_string()).collect();
                            out.extend(format!("* SEARCH {}\r\n", uids.join(" ")).bytes());
                        } else if rest.starts_with("UID FETCH") {
                            let wanted: Vec<u32> = rest.split(' ').nth(2).unwrap().split(',').map(|n| n.parse().unwrap()).collect();
                            for (uid, raw) in list.iter().filter(|(u, _)| wanted.contains(u)) {
                                let about = format!("* 1 FETCH (UID {uid} FLAGS (\\Seen) INTERNALDATE \" 8-Nov-2020 09:02:00 +0000\" ");
                                if rest.contains("BODY.PEEK[]") {
                                    out.extend(format!("{about}BODY[] {{{}}}\r\n{raw})\r\n", raw.len()).bytes());
                                } else {
                                    let at = raw.find("\r\n\r\n").unwrap() + 4;
                                    let (head, text) = (&raw[..at], &raw[at..raw.len().min(at + 4096)]);
                                    let files = if raw.contains("filename=") { "((\"TEXT\" \"PLAIN\" NIL NIL NIL \"7BIT\" 5 1)(\"APPLICATION\" \"PDF\" NIL NIL NIL \"BASE64\" 9 NIL (\"ATTACHMENT\" (\"FILENAME\" \"plan.pdf\")) NIL) \"MIXED\")" } else { "(\"TEXT\" \"PLAIN\" NIL NIL NIL \"7BIT\" 5 1)" };
                                    out.extend(format!("{about}BODYSTRUCTURE {files} BODY[HEADER] {{{}}}\r\n{head} BODY[TEXT]<0> {{{}}}\r\n{text})\r\n", head.len(), text.len()).bytes());
                                }
                            }
                        } else if !rest.starts_with("LOGIN") && !rest.starts_with("LOGOUT") {
                            out.extend(format!("{tag} NO this server is for reading\r\n").bytes());
                            let _ = w.write_all(&out);
                            continue;
                        }
                        out.extend(format!("{tag} OK done\r\n").bytes());
                        let _ = w.write_all(&out);
                    }
                });
            }
        });
        (port, log)
    }

    fn email(n: u32, from: &str, subject: &str, text: &str) -> String {
        let at = chrono::DateTime::from_timestamp(1_500_000_000 + i64::from(n) * 3600, 0).unwrap().to_rfc2822();
        format!("From: {from}\r\nTo: ana@example.com\r\nSubject: {subject}\r\nDate: {at}\r\nMessage-ID: <{n}@example.com>\r\n\r\n{text}\r\n")
    }

    fn mail_on(kept: Kept) -> (Mail, tempfile::TempDir, Arc<Mutex<Vec<String>>>) {
        let (port, log) = server(kept);
        let dir = tempfile::tempdir().unwrap();
        let mail = Mail::with_connector(dir.path(), Arc::new(MemorySecrets::new(true)), Mail::plain_connector());
        mail.connect("other", "ana@example.com", "app-pass", Some(("127.0.0.1", port)), Some(("127.0.0.1", 1))).unwrap();
        log.lock().unwrap().clear();
        (mail, dir, log)
    }

    fn ask<'a>(mailbox: &'a str, query: &'a str, from: Option<&'a str>) -> Asked<'a> {
        Asked { mailbox, query, account: None, from }
    }
    fn subjects(page: &Value) -> Vec<String> {
        page["messages"].as_array().unwrap().iter().map(|m| m["subject"].as_str().unwrap().to_owned()).collect()
    }
    fn files_under(dir: &std::path::Path) -> usize {
        std::fs::read_dir(dir).unwrap().flatten().map(|e| if e.path().is_dir() { files_under(&e.path()) } else { 1 }).sum()
    }

    /// 1 to 120 are old; 1001 and 1002 are kept here.
    fn inbox() -> Vec<(u32, String)> {
        (1..=120).chain([1001, 1002]).map(|n| (n, email(n, "Rui <rui@example.com>", &format!("Note {n}"), "Hello."))).collect()
    }

    #[test]
    fn the_list_goes_on_past_what_is_kept_page_by_page_and_nothing_is_changed_or_written() {
        let (mail, dir, log) = mail_on(vec![("INBOX", inbox()), ("Sent", vec![])]);
        assert_eq!(mail.list("inbox", "all", "", 50).as_array().unwrap().len(), 2);
        let before = files_under(dir.path());
        let first = mail.older(&ask("inbox", "", None)).unwrap();
        assert_eq!(subjects(&first), (71..=120).rev().map(|n| format!("Note {n}")).collect::<Vec<_>>());
        assert!(first["messages"][0]["older"] == true && first["messages"][0]["seen"] == true && first["messages"][0]["preview"] == "Hello.");
        let second = mail.older(&ask("inbox", "", first["more"].as_str())).unwrap();
        let third = mail.older(&ask("inbox", "", second["more"].as_str())).unwrap();
        assert_eq!((subjects(&second).len(), subjects(&third).len(), &third["more"]), (50, 20, &Value::Null));
        assert_eq!(subjects(&third).last().unwrap(), "Note 1");
        let whole = mail.read(first["messages"][0]["id"].as_str().unwrap(), true).unwrap();
        assert!(whole["text"].as_str().unwrap().contains("Hello.") && whole["older"] == true);
        assert_eq!(files_under(dir.path()), before);
        let log = log.lock().unwrap();
        assert!(log.iter().all(|l| ["LOGIN", "LIST", "EXAMINE", "UID SEARCH", "UID FETCH", "LOGOUT"].iter().any(|k| l.starts_with(k))), "{log:?}");
        assert!(log.iter().filter(|l| l.contains("FETCH")).all(|l| !l.contains("BODY[")), "{log:?}");
    }

    #[test]
    fn a_search_looks_in_every_mailbox_newest_first_and_gives_each_message_once() {
        let mut inbox = inbox();
        inbox.push((1003, email(1003, "Tess <tess@example.com>", "Hours", &format!("{} the boiler is fixed", "x ".repeat(300)))));
        let archive = vec![(7, email(50, "Ola <ola@example.com>", "Boiler", "The boiler man comes.")), (9, email(200, "Ola <ola@example.com>", "Re: Boiler", "Again the BOILER.")), (10, email(50, "Ola <ola@example.com>", "Boiler", "The boiler man comes."))];
        let sent = vec![(3, email(100, "Ana <ana@example.com>", "To the boiler man", "Please come."))];
        let (mail, _dir, _) = mail_on(vec![("INBOX", inbox), ("Archive", archive), ("Sent", sent)]);
        // From the inbox: not what was sent. Words far into an email that is kept here find it too, as the one here.
        let found = mail.older(&ask("inbox", "boiler", None)).unwrap();
        assert_eq!(subjects(&found), ["Hours", "Re: Boiler", "Boiler"]);
        assert!(found["messages"][0].get("older").is_none() && found["messages"][1]["archived"] == true);
        assert_eq!(subjects(&mail.older(&ask("all", "boiler", None)).unwrap()), ["Hours", "Re: Boiler", "To the boiler man", "Boiler"]);
        assert_eq!(subjects(&mail.older(&ask("all", "zeppelin", None)).unwrap()), Vec::<String>::new());
        // Mobius finds it the same way.
        let told = mail.run("mail.search", &json!({ "query": "boiler", "older": true, "limit": 2 })).unwrap();
        assert!(told.contains("Re: Boiler") && !told.contains("To the boiler man"), "{told}");
    }

    #[test]
    fn where_one_mailbox_has_everything_it_alone_is_asked() {
        let all = vec![(1, email(5, "Ana <ana@example.com>", "Lamp plans", "lamp")), (2, email(6, "Rui <rui@example.com>", "Re: Lamp plans", "lamp"))];
        let (mail, _dir, log) = mail_on(vec![("INBOX", vec![]), ("All Mail", all), ("Sent", vec![])]);
        assert_eq!(subjects(&mail.older(&ask("inbox", "lamp", None)).unwrap()), ["Re: Lamp plans"]);
        let found = mail.older(&ask("all", "lamp", None)).unwrap();
        assert_eq!((subjects(&found), &found["messages"][1]["box"]), (vec!["Re: Lamp plans".to_owned(), "Lamp plans".to_owned()], &json!("sent")));
        assert_eq!(log.lock().unwrap().iter().filter(|l| l.starts_with("UID SEARCH")).count(), 2);
    }

    #[test]
    fn a_reply_to_an_older_message_goes_to_its_sender_and_a_file_in_it_opens() {
        let raw = "From: Rui <rui@example.com>\r\nSubject: Plans\r\nDate: Thu, 1 Oct 2020 09:00:00 +0000\r\nMessage-ID: <p@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nSee it.\r\n--b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"plan.pdf\"\r\n\r\nPDF\r\n--b--\r\n";
        let (mail, _dir, _) = mail_on(vec![("INBOX", vec![(1, raw.to_owned())]), ("Sent", vec![])]);
        let found = mail.older(&ask("inbox", "has:attachment", None)).unwrap();
        assert_eq!((&found["messages"][0]["attachments"], &found["messages"][0]["preview"]), (&json!(["plan.pdf"]), &json!("See it.")));
        let id = found["messages"][0]["id"].as_str().unwrap().to_owned();
        assert_eq!(mail.attachment(&id, 0).unwrap(), ("plan.pdf".to_owned(), b"PDF".to_vec()));
        let draft = mail.save_draft(&json!({ "replyTo": id, "body": "Thanks" }), "you").unwrap();
        assert_eq!((&draft["to"], &draft["subject"]), (&json!("rui@example.com"), &json!("Re: Plans")));
        assert_eq!(mail.older_message(&id).unwrap().message_id, "p@example.com");
        // What would change it on the server says no.
        assert!(mail.archive(&id, true).is_err() && mail.trash(&id, true).is_err() && mail.flag(&id, "flagged", true).is_err());
        assert!(mail.read(&id.replace(".5/", ".6/"), true).unwrap_err().contains("no longer there"));
    }

    #[test]
    fn a_server_that_cannot_be_reached_is_said_and_words_never_become_commands() {
        let (mail, _dir, log) = mail_on(vec![("INBOX", inbox()), ("Archive", vec![(1, email(9, "Zoë <zoe@example.com>", "Café", "Grüße"))])]);
        assert_eq!(subjects(&mail.older(&ask("inbox", "Grüße", None)).unwrap()), ["Café"]);
        let _ = mail.older(&ask("inbox", "\"a\r\nm9 DELETE INBOX\r\n\" \"ö\r\nm9 DELETE INBOX\r\n\"", None)).unwrap();
        assert!(log.lock().unwrap().iter().all(|l| !l.starts_with("DELETE")));
        let before = mail.older(&ask("inbox", "before:2017-08-01 to:ana", None)).unwrap();
        assert!(before["problems"].as_array().unwrap().is_empty());
        assert!(log.lock().unwrap().iter().any(|l| l == "UID SEARCH OR TO \"ana\" CC \"ana\" SENTBEFORE 1-Aug-2017 UNDELETED"));
        let port = mail.lock().accounts[0].imap_port;
        mail.lock().accounts[0].imap_port = 1;
        let none = mail.older(&ask("inbox", "example", None)).unwrap();
        assert_eq!((&none["problems"][0]["account"], none["messages"].as_array().unwrap().len()), (&json!("ana@example.com"), 0));
        assert!(mail.run("mail.search", &json!({ "query": "x", "older": true })).is_err());
        // Once it answers again, going on asks it again.
        mail.lock().accounts[0].imap_port = port;
        let again = mail.older(&ask("inbox", "", none["more"].as_str())).unwrap();
        assert_eq!(subjects(&again).len(), 50, "{again}");
    }
}
