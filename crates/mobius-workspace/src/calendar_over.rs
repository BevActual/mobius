//! Events tried another way (docs/design/both-ways.md): laid over the real calendars, which stay as they are. A way
//! keeps only the events it changed, each with everything under its id (a series, and changed copies of its times): as
//! they are this way under `now`, and as they were under `base`. What comes into the real calendars meanwhile, from a
//! sync too, still shows.
use std::collections::BTreeSet;

use super::*;

pub(super) struct Over {
    now: PathBuf,
    base: PathBuf,
}

/// An event a way changed: everything under its id as it was, and as it is this way. Empty where it is not there.
#[derive(Debug, Clone)]
pub struct Change {
    pub uid: String,
    pub base: Vec<Event>,
    pub now: Vec<Event>,
}

fn of(events: &[Event], uid: &str) -> Vec<Event> {
    events.iter().filter(|e| e.uid == uid).cloned().collect()
}

/// An event without the lines that say when it was last written, which differ each time it is.
fn unstamped(mut e: Event) -> Event {
    e.extra.retain(|l| !matches!(split_line(l), Some((n, ..)) if matches!(n.as_str(), "DTSTAMP" | "LAST-MODIFIED" | "SEQUENCE")));
    e
}

pub fn same(one: &[Event], other: &[Event]) -> bool {
    one.len() == other.len() && one.iter().zip(other).all(|(a, b)| unstamped(a.clone()) == unstamped(b.clone()))
}

fn file(root: &Path, calendar: &str) -> PathBuf {
    root.join(FOLDER).join(format!("{}.ics", file_name_for(calendar)))
}

fn read(root: &Path, calendar: &str) -> Vec<Event> {
    fs::read_to_string(file(root, calendar)).map(|t| parse(&t).0).unwrap_or_default()
}

/// The calendars a way changed something in, by the names of their files.
pub fn calendars(now: &Path, base: &Path) -> BTreeSet<String> {
    [now, base].iter().filter_map(|r| fs::read_dir(r.join(FOLDER)).ok()).flatten().flatten()
        .filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".ics").map(str::to_owned)).collect()
}

pub fn changes(now: &Path, base: &Path, calendar: &str) -> Vec<Change> {
    let (now, base) = (read(now, calendar), read(base, calendar));
    let uids: BTreeSet<&str> = now.iter().chain(&base).map(|e| e.uid.as_str()).collect();
    let mut all: Vec<Change> = uids.into_iter().map(|uid| Change { uid: uid.to_owned(), base: of(&base, uid), now: of(&now, uid) }).collect();
    all.sort_by_key(|c| c.base.first().or(c.now.first()).map(|e| e.start.moment()));
    all
}

/// Writes what a way holds of a calendar. One with nothing left has no file.
pub fn keep_changes(now: &Path, base: &Path, calendar: &str, all: &[Change]) -> Res<()> {
    let held: Vec<&Change> = all.iter().filter(|c| !same(&c.base, &c.now)).collect();
    for (root, side) in [(base, 0), (now, 1)] {
        let events: Vec<Event> = held.iter().flat_map(|c| if side == 0 { &c.base } else { &c.now }).cloned().collect();
        let to = file(root, calendar);
        if events.is_empty() {
            let _ = fs::remove_file(&to);
            continue;
        }
        fs::create_dir_all(root.join(FOLDER)).map_err(|e| e.to_string())?;
        let temp = to.with_extension("ics.mobius-tmp");
        fs::write(&temp, write(calendar, &events, &[])).and_then(|()| fs::rename(&temp, &to)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// An event's other lines, with each block (an alarm) as one.
fn units(lines: &[String]) -> Vec<&[String]> {
    let (mut out, mut from, mut depth) = (Vec::new(), 0, 0);
    for (i, l) in lines.iter().enumerate() {
        let l = l.to_ascii_uppercase();
        if l.starts_with("BEGIN:") {
            depth += 1;
        } else if l.starts_with("END:") {
            depth -= 1;
        }
        if depth == 0 {
            out.push(&lines[from..=i]);
            from = i + 1;
        }
    }
    if from < lines.len() {
        out.push(&lines[from..]);
    }
    out
}

/// What an event becomes when a way is kept.
pub struct Joined {
    pub parts: Vec<Event>,
    /// Changed in the real calendar too, somewhere else in it: both stay.
    pub also: bool,
    /// The same thing about it changed both ways: one has to be chosen.
    pub clash: bool,
}

impl Change {
    /// The event with this way kept, field by field. `mine` takes the real one where both changed the same.
    pub fn joined(&self, real: &[Event], mine: bool) -> Joined {
        let whole = |parts: &[Event], clash| Joined { parts: parts.to_vec(), also: false, clash };
        if same(real, &self.base) {
            return whole(&self.now, false);
        }
        if same(real, &self.now) {
            return whole(real, false);
        }
        let ([b], [n], [r]) = (&self.base[..], &self.now[..], real) else { return whole(if mine { real } else { &self.now }, true) };
        let (mut out, mut clash) = (r.clone(), false);
        // The time and its zone are one thing: a start of one way with the end of the other is neither's.
        macro_rules! field {
            ($($f:ident),+) => {
                let differs = |x: &Event, y: &Event| $(x.$f != y.$f)||+;
                if differs(n, b) {
                    let both = differs(r, b) && differs(r, n);
                    clash |= both;
                    if !(both && mine) { $(out.$f = n.$f.clone();)+ }
                }
            };
        }
        field!(title);
        field!(start, end, zone);
        field!(location);
        field!(notes);
        field!(repeat);
        field!(attendees, organizer);
        // Alerts and lines Mobius does not use: what this way took out goes, what it put in comes.
        let (was, this) = (units(&b.extra), units(&n.extra));
        let mut lines: Vec<&[String]> = units(&r.extra).into_iter().filter(|u| this.contains(u) || !was.contains(u)).collect();
        for u in this {
            if !was.contains(&u) && !lines.contains(&u) {
                lines.push(u);
            }
        }
        out.extra = lines.concat();
        Joined { parts: vec![out], also: true, clash }
    }

    fn first(&self) -> Option<&Event> {
        self.now.first().or(self.base.first())
    }

    pub fn title(&self) -> &str {
        self.first().map_or("", |e| &e.title)
    }

    /// Everyone else on the event, either way: they would have to hear of the change. `me` are the person's own addresses.
    pub fn guests(&self, me: &[String]) -> Vec<Person> {
        let mut out: Vec<Person> = Vec::new();
        for p in self.base.iter().chain(&self.now).flat_map(|e| e.organizer.iter().chain(&e.attendees)) {
            if !me.iter().any(|m| m.eq_ignore_ascii_case(&p.email)) && !out.iter().any(|o| o.email.eq_ignore_ascii_case(&p.email)) {
                out.push(p.clone());
            }
        }
        out
    }

    fn moved(&self) -> Option<(When, When)> {
        let (b, n) = (self.base.first()?, self.now.first()?);
        (b.start != n.start).then_some((b.start, n.start))
    }

    /// Its day (and its time, where only that differs) each way, for a sentence.
    pub fn days(&self) -> Option<(String, String)> {
        let (from, to) = self.moved()?;
        let year = from.date().year() != to.date().year();
        let day = |w: When| w.date().format(if year { "%B %-d, %Y" } else { "%B %-d" }).to_string();
        Some(match (from, to) {
            (When::At(a), When::At(b)) if a.date() == b.date() => (a.format("%B %-d, %H:%M").to_string(), b.format("%B %-d, %H:%M").to_string()),
            _ => (day(from), day(to)),
        })
    }
}

/// The month all of the events are moved to, or were in.
fn month(all: &[Change], to: bool) -> Option<String> {
    let mut found = all.iter().map(|c| c.moved().map(|(a, b)| if to { b } else { a }.date().format("%B").to_string()));
    let first = found.next()??;
    found.all(|m| m.as_deref() == Some(&first)).then_some(first)
}

/// How the events of a calendar differ, for a row: how it is planned, how it is this way, and how many differ.
pub fn difference(all: &[Change]) -> Option<(String, String, usize)> {
    if all.len() > 1
        && let (Some(from), Some(to)) = (month(all, false), month(all, true))
        && from != to
    {
        return Some((format!("{} events in {from}", all.len()), format!("{} events in {to}", all.len()), 1));
    }
    let c = all.first()?;
    let on = |e: &Event| format!("{}, {}", e.title, e.start.date().format("%B %-d"));
    let (planned, this) = match (c.base.first(), c.now.first()) {
        (Some(b), None) => (on(b), String::new()),
        (None, Some(n)) => (String::new(), on(n)),
        (Some(b), Some(n)) => match c.days() {
            Some((from, to)) => (format!("{}, {from}", b.title), if n.title == b.title { to } else { format!("{}, {to}", n.title) }),
            None if b.title != n.title => (b.title.clone(), n.title.clone()),
            None if b.location != n.location => (format!("{}, {}", b.title, if b.location.is_empty() { "no place" } else { &b.location }), if n.location.is_empty() { "No place".into() } else { n.location.clone() }),
            None => (on(b), "Changed".into()),
        },
        (None, None) => return None,
    };
    Some((planned, this, all.len()))
}

/// The day to look at to see what differs: the first event's this way, or where it was.
pub fn first_day(all: &[Change]) -> Option<String> {
    let days = |side: fn(&Change) -> &Vec<Event>| all.iter().flat_map(side).map(|e| e.start.date()).min();
    days(|c| &c.now).or_else(|| days(|c| &c.base)).map(|d| d.format("%Y-%m-%d").to_string())
}

/// What keeping does to a calendar, as a heading: "3 events move to March".
pub fn heading(all: &[Change]) -> String {
    let events = |n: usize| if n == 1 { "1 event".to_owned() } else { format!("{n} events") };
    let moved = all.iter().filter(|c| c.moved().is_some()).count();
    if moved == all.len() {
        if let [one] = all {
            return format!("{} moves to {}", one.title(), one.days().map_or_else(String::new, |d| d.1));
        }
        return match month(all, true) {
            Some(to) if month(all, false).as_ref() != Some(&to) => format!("{} move to {to}", events(moved)),
            _ => format!("{} move", events(moved)),
        };
    }
    let new = all.iter().filter(|c| c.base.is_empty()).count();
    let gone = all.iter().filter(|c| c.now.is_empty()).count();
    let counts = [(moved, "moves", "move"), (all.len() - moved - new - gone, "changes", "change"), (new, "is new", "are new"), (gone, "goes", "go")];
    let mut said: Vec<String> = Vec::new();
    for (n, one, more) in counts.into_iter().filter(|c| c.0 > 0) {
        let verb = if n == 1 { one } else { more };
        said.push(if said.is_empty() { format!("{} {verb}", events(n)) } else { format!("{n} {verb}") });
    }
    said.join(", ")
}

impl Calendar {
    /// The calendars as a way has them: changes go to its own files, never to the real ones or to a server.
    pub fn over(&self, now: &Path, base: &Path) -> Calendar {
        Calendar {
            root: self.root.clone(),
            checkpoints: Checkpoints::new(now.with_file_name("checkpoints")),
            workspace: self.workspace.clone(),
            mirrors: RwLock::new(self.mirrors.read().unwrap_or_else(std::sync::PoisonError::into_inner).clone()),
            remote: RwLock::new(None),
            over: Some(Over { now: now.to_owned(), base: base.to_owned() }),
        }
    }

    /// The real events with this way's in place of theirs.
    pub(super) fn laid_over(&self, over: &Over, calendar: &str, mut events: Vec<Event>) -> Vec<Event> {
        for c in changes(&over.now, &over.base, calendar) {
            events.retain(|e| e.uid != c.uid);
            events.extend(c.now);
        }
        events
    }

    pub(super) fn store_over(&self, over: &Over, calendar: &str, events: &[Event]) -> Res<()> {
        let real = self.load_real(calendar)?.0;
        let mut held = changes(&over.now, &over.base, calendar);
        let shown = self.laid_over(over, calendar, real.clone());
        let uids: BTreeSet<&str> = shown.iter().chain(events).map(|e| e.uid.as_str()).collect();
        for uid in uids {
            let after = of(events, uid);
            if same(&of(&shown, uid), &after) {
                continue;
            }
            match held.iter_mut().find(|c| c.uid == uid) {
                Some(c) => c.now = after,
                None => held.push(Change { uid: uid.to_owned(), base: of(&real, uid), now: after }),
            }
        }
        keep_changes(&over.now, &over.base, calendar, &held)
    }

    /// Marks the events a way changed, among those listed.
    pub(super) fn mark_over(&self, found: &mut [(NaiveDateTime, Value)]) {
        let Some(over) = &self.over else { return };
        for calendar in self.calendars() {
            let mine: BTreeSet<String> = changes(&over.now, &over.base, &calendar).into_iter().map(|c| c.uid).collect();
            for (_, v) in found.iter_mut().filter(|(_, v)| v["calendar"] == calendar && v["id"].as_str().is_some_and(|id| mine.contains(id))) {
                v["way"] = json!(true);
            }
        }
    }

    /// The calendar whose changes a way keeps under this name, if it is still there.
    pub fn named_as(&self, file: &str) -> Option<String> {
        self.calendars().into_iter().find(|c| file_name_for(c) == file)
    }

    /// Everything under an event's id, as the real calendar has it.
    pub fn parts(&self, calendar: &str, uid: &str) -> Res<Vec<Event>> {
        Ok(of(&self.load(calendar)?.0, uid))
    }

    /// Whether a change here goes to a server, which may write to an event's guests by itself.
    pub fn is_online(&self, calendar: &str) -> bool {
        self.mirror(calendar).is_some()
    }

    /// Puts `parts` in place of everything under an event's id; none takes the event out.
    pub fn put_parts(&self, calendar: &str, uid: &str, parts: &[Event]) -> Res<()> {
        let (mut events, other) = self.load(calendar)?;
        let had = events.iter().any(|e| e.uid == uid);
        if parts.is_empty() {
            if !had {
                return Ok(());
            }
            self.send(calendar, None, Some(uid))?;
        } else {
            self.send(calendar, Some((parts, !had)), None)?;
        }
        events.retain(|e| e.uid != uid);
        events.extend(parts.iter().cloned());
        self.store(calendar, &events, &other)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Here {
        dir: tempfile::TempDir,
        real: Calendar,
        this: Calendar,
    }

    impl Here {
        fn roots(&self) -> (PathBuf, PathBuf) {
            (self.dir.path().join("now"), self.dir.path().join("base"))
        }
        fn changes(&self) -> Vec<Change> {
            let (now, base) = self.roots();
            changes(&now, &base, "Calendar")
        }
    }

    fn here() -> Here {
        let dir = tempfile::tempdir().unwrap();
        let real = Calendar::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
        let this = real.over(&dir.path().join("now"), &dir.path().join("base"));
        Here { dir, real, this }
    }

    fn draft(v: Value) -> Draft {
        Draft::from_json(&v)
    }

    fn add(c: &Calendar, title: &str, start: &str) -> String {
        c.add("Calendar", &draft(json!({ "title": title, "start": start }))).unwrap()["id"].as_str().unwrap().to_owned()
    }

    fn titles(c: &Calendar, from: &str, to: &str) -> Vec<String> {
        c.events(from, to).unwrap().as_array().unwrap().iter().map(|e| format!("{} {}{}", e["title"].as_str().unwrap(), e["start"].as_str().unwrap(), if e["way"] == true { " *" } else { "" })).collect()
    }

    #[test]
    fn events_moved_added_and_taken_out_this_way_show_over_the_real_ones_which_stay() {
        let h = here();
        let test = add(&h.real, "Crash test", "2027-01-14T09:00");
        let tea = add(&h.real, "Tea", "2027-01-15T15:00");
        let file = h.dir.path().join("workspace/calendar/Calendar.ics");
        let before = fs::read_to_string(&file).unwrap();
        h.this.update("Calendar", &test, &draft(json!({ "start": "2027-03-11T09:00" }))).unwrap();
        h.this.remove("Calendar", &tea).unwrap();
        let new = add(&h.this, "Collect the sled", "2027-03-10");
        assert_eq!(fs::read_to_string(&file).unwrap(), before);
        assert!(titles(&h.this, "2027-01-01", "2027-01-31").is_empty());
        assert_eq!(titles(&h.this, "2027-03-01", "2027-03-31"), ["Collect the sled 2027-03-10 *", "Crash test 2027-03-11T09:00 *"]);
        // What comes into the real calendar meanwhile shows this way too.
        add(&h.real, "Dentist", "2027-03-12T10:00");
        assert_eq!(titles(&h.this, "2027-03-12", "2027-03-12"), ["Dentist 2027-03-12T10:00"]);
        assert_eq!(heading(&h.changes()), "1 event moves, 1 is new, 1 goes");
        // Put back by hand, an event is not a change any more.
        h.this.remove("Calendar", &new).unwrap();
        h.this.update("Calendar", &test, &draft(json!({ "start": "2027-01-14T09:00" }))).unwrap();
        assert_eq!(h.changes().len(), 1);
        assert_eq!(difference(&h.changes()).unwrap(), ("Tea, January 15".into(), String::new(), 1));
    }

    #[test]
    fn what_differs_is_said_by_the_month_or_by_the_event() {
        let h = here();
        let ids: Vec<String> = ["Unload", "Crash test"].iter().enumerate().map(|(i, t)| add(&h.real, t, &format!("2027-01-1{i}T09:00"))).collect();
        for id in &ids[..1] {
            h.this.update("Calendar", id, &draft(json!({ "start": "2027-03-08T09:00" }))).unwrap();
        }
        assert_eq!(heading(&h.changes()), "Unload moves to March 8");
        assert_eq!(difference(&h.changes()).unwrap(), ("Unload, January 10".into(), "March 8".into(), 1));
        h.this.update("Calendar", &ids[1], &draft(json!({ "start": "2027-03-11T09:00" }))).unwrap();
        assert_eq!(heading(&h.changes()), "2 events move to March");
        assert_eq!(difference(&h.changes()).unwrap(), ("2 events in January".into(), "2 events in March".into(), 1));
        h.this.update("Calendar", &ids[0], &draft(json!({ "start": "2027-01-10T11:00" }))).unwrap();
        assert_eq!(h.changes()[0].days().unwrap(), ("January 10, 09:00".into(), "January 10, 11:00".into()));
    }

    #[test]
    fn an_event_changed_both_ways_is_joined_field_by_field() {
        let h = here();
        let id = add(&h.real, "Crash test", "2027-01-14T09:00");
        h.real.update("Calendar", &id, &draft(json!({ "alert": 10 }))).unwrap();
        h.this.update("Calendar", &id, &draft(json!({ "start": "2027-03-11T09:00", "alert": 30 }))).unwrap();
        h.real.update("Calendar", &id, &draft(json!({ "location": "Northfield" }))).unwrap();
        let joined = h.changes()[0].joined(&h.real.parts("Calendar", &id).unwrap(), false);
        assert!(joined.also && !joined.clash);
        let [e] = &joined.parts[..] else { panic!() };
        assert_eq!((e.start.show().as_str(), e.location.as_str(), alert_of(e)), ("2027-03-11T09:00", "Northfield", Some(30)));
        // The time changed both ways is a choice.
        h.real.update("Calendar", &id, &draft(json!({ "start": "2027-01-21T09:00" }))).unwrap();
        let real = h.real.parts("Calendar", &id).unwrap();
        for (mine, start) in [(false, "2027-03-11T09:00"), (true, "2027-01-21T09:00")] {
            let joined = h.changes()[0].joined(&real, mine);
            assert!(joined.clash);
            assert_eq!((joined.parts[0].start.show().as_str(), joined.parts[0].location.as_str()), (start, "Northfield"));
        }
        // Deleted for real, and moved this way.
        assert!(h.changes()[0].joined(&[], true).parts.is_empty());
        assert_eq!(h.changes()[0].joined(&[], false).parts.len(), 1);
    }

    #[test]
    fn one_time_of_a_repeating_event_is_moved_this_way_only() {
        let h = here();
        let id = h.real.add("Calendar", &draft(json!({ "title": "Standup", "start": "2027-01-04T09:00", "repeat": "weekly" }))).unwrap()["id"].as_str().unwrap().to_owned();
        h.this.update("Calendar", &id, &draft(json!({ "start": "2027-01-12T09:00", "occurrence": "2027-01-11T09:00", "scope": "one" }))).unwrap();
        assert_eq!(titles(&h.this, "2027-01-10", "2027-01-19"), ["Standup 2027-01-12T09:00 *", "Standup 2027-01-18T09:00 *"]);
        assert_eq!(titles(&h.real, "2027-01-10", "2027-01-19"), ["Standup 2027-01-11T09:00", "Standup 2027-01-18T09:00"]);
        let c = &h.changes()[0];
        h.real.put_parts("Calendar", &id, &c.now).unwrap();
        assert_eq!(titles(&h.real, "2027-01-10", "2027-01-19"), ["Standup 2027-01-12T09:00", "Standup 2027-01-18T09:00"]);
        assert_eq!(heading(&h.changes()), "1 event changes");
    }
}
