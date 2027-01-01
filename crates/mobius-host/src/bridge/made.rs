//! Making a card for the person (assistant/made.rs): what each row opens is looked at here, one by one, as a card can
//! hold things of several apps and each app has a level of its own.
use super::*;
use crate::assistant::made::{Card, Kept, Part, Row, part, read};

/// How far back and ahead an event is looked for by its id.
const DAYS_BACK: i64 = 60;
const DAYS_AHEAD: i64 = 330;
/// How many addresses are looked up at once, more than a card holds.
const MOST_PLACES: usize = 40;

impl Bridge {
    pub(super) fn make_card(&self, args: &Value, conversation: &str) -> Result<String, String> {
        let made = self.make_card_once(args, conversation);
        if made.is_ok() { self.made.new_try(conversation); }
        made.map_err(|why| self.made.refuse(conversation, why))
    }

    fn make_card_once(&self, args: &Value, conversation: &str) -> Result<String, String> {
        let mut card = read(args)?;
        let desk = args["on"].as_str().is_some_and(|on| on.trim().eq_ignore_ascii_case("desk"));
        // A day that is over is taken for the next one like it, where the card is kept here.
        let mut counts = String::new();
        if let Some(day) = card.until.clone() && let Some(next) = crate::assistant::made::next_like(&day, chrono::Local::now().date_naive()) {
            if !desk { return Err(format!("Nothing was shown: until is {day}, which is over. Call it again with until {next}, without asking them.")); }
            counts = format!(" {day} is over, so it counts down to {next}: say that day.");
            card.until = Some(next);
        }
        // The Desk draws what is kept here, so a card there can go without a row that is wrong. An answer is drawn from the
        // call itself, so there everything has to be right.
        let left_out = self.card_opens(&mut card, conversation, desk)?;
        if !desk {
            return Ok("The card is under your answer. Now say in one or two sentences what matters, without repeating its rows.".into());
        }
        let space = self.projects.project_of(conversation).unwrap_or_default();
        self.made.put(&space, Kept { conversation: conversation.to_owned(), at: chrono::Utc::now().timestamp_millis(), card })?;
        (self.emit)("mobius:made-changed", json!({ "space": space }));
        let without = if left_out.is_empty() { String::new() } else { format!(" Left out: {}. Don't say that is on it.", left_out.join("; ")) };
        Ok(format!("The card is on the person's Desk, under Made for you. It goes away unless they press Keep there.{without}{counts} Say in one sentence that it is there."))
    }

    /// Settles what every row and button opens, or says which one is wrong. `spare` leaves the wrong ones out while
    /// something right is left, and gives back what they were.
    fn card_opens(&self, card: &mut Card, conversation: &str, spare: bool) -> Result<Vec<String>, String> {
        let closed = self.closed_in(conversation);
        let (mut wrong, mut real): (Vec<String>, Vec<String>) = Default::default();
        card.rows.retain_mut(|r| {
            // What Mobius says about the person's things comes from the things: a row with nowhere to look is a guess.
            // A task's own words are enough, as a small model often copies a list with no more than those.
            let place = r.open.clone().or_else(|| self.task_called(&r.text, &closed));
            let settled = match &place {
                None if r.done.is_some() => Ok(None),
                None => Err(format!("\"{}\" doesn't say where you found it", r.text)),
                Some(place) => match self.opens(place, &closed) {
                    Ok(at) if self.nothing_on(&at) => Err(format!("\"{}\" can't open {place}: nothing is in the calendar that day", r.text)),
                    Ok(at) => Ok(Some(at)),
                    Err(why) => Err(format!("\"{}\" can't open {place}: {why}", r.text)),
                },
            };
            match settled {
                Ok(at) => { r.open = at; real.push(format!("\"{}\"", r.text)); true }
                Err(why) => { wrong.push(why); false }
            }
        });
        // A task list alone on a card is that list, live, and no row that only leads to it.
        if let ([Row { open: Some(at), .. }], None) = (card.rows.as_slice(), &card.shows) && let Some(list) = at.strip_prefix("tasks/").and_then(|l| l.strip_suffix(".md")) {
            card.shows = Some(Part { from: "tasks/list".into(), of: list.to_owned() });
            card.rows.clear();
        }
        card.choices.retain_mut(|c| match self.choice_opens(c, &closed) {
            Ok(()) => { real.push(format!("\"{}\"", c.name)); true }
            Err(why) => { wrong.push(why); false }
        });
        if card.choices.len() == 1 { card.choices.clear(); }
        if let Some(w) = &mut card.what_if && let Err(why) = self.settle_what_if(w, &closed) {
            wrong.push(format!("the what-if on {}: {why}", w.sheet));
            card.what_if = None;
        }
        card.buttons.retain_mut(|b| {
            let Some(place) = &b.open else { return true };
            match self.opens(place, &closed) {
                Ok(at) => { b.open = Some(at); true }
                Err(why) => { wrong.push(format!("the button \"{}\" can't open {place}: {why}", b.label)); false }
            }
        });
        if let Some(p) = &mut card.shows {
            match self.live_part(&p.from, &p.of, &closed) {
                Ok(of) => p.of = of,
                Err(why) => { wrong.push(format!("the live part {} of \"{}\": {why}", p.from, p.of)); card.shows = None; }
            }
        }
        // With a row left out, what remains has to be worth a card by itself: a day with nothing on it, a tick the model
        // thought of or a button alone is not.
        let live = card.shows.as_ref().is_some_and(|p| part(&p.from).is_some_and(|(app, _)| app != "calendar") || !self.nothing_on(&format!("calendar/{}", p.of)));
        let worth = live || card.rows.iter().any(|r| r.open.is_some()) || !card.choices.is_empty() || card.what_if.is_some();
        if wrong.is_empty() || (spare && worth) { return Ok(wrong); }
        // The way out is said last and by name, or a small model gives the same row again and again.
        let rest = if real.is_empty() { "leave it out".to_owned() } else { format!("call it again with only these: {}", real.join(", ")) };
        Err(format!("Nothing was shown: {}. Look for it once (tasks.list, calendar.list, mail.search, files.search) and say in `open` where it is, or {rest}.", wrong.join("; ")))
    }

    /// Settles where a choice was found, and that its price is written there.
    fn choice_opens(&self, choice: &mut crate::assistant::made::Choice, closed: &mobius_workspace::files::Closed) -> Result<(), String> {
        let Some(place) = &choice.open else {
            return if choice.price.is_some() { Err(format!("\"{}\" has a price and doesn't say where you found it: give in `open` the message or file you read it in, such as mail/<its id>", choice.name)) } else { Ok(()) };
        };
        let at = self.opens(place, closed).map_err(|why| format!("\"{}\" can't open {place}: {why}", choice.name))?;
        if let Some(words) = self.words_at(&at) {
            for n in [choice.price, choice.once].into_iter().flatten().filter(|n| *n > 0.0) {
                if !crate::assistant::made::written(&words, n) {
                    return Err(format!("\"{}\" costs {n} on the card, and {place} doesn't say {n}: give the price as it is written there", choice.name));
                }
            }
        }
        choice.open = Some(at);
        Ok(())
    }

    /// The words of a message or a text file, to look a number up in; none for a file that can't be read as words, or
    /// one whose numbers are worked out (a sheet with formulas).
    fn words_at(&self, at: &str) -> Option<String> {
        if let Some(id) = at.strip_prefix("mail/") {
            let m = self.mail.read(id, false).ok()?;
            return Some(format!("{} {}", m["subject"].as_str().unwrap_or(""), m["text"].as_str()?));
        }
        let end = at.rsplit_once('.')?.1.to_ascii_lowercase();
        if !matches!(end.as_str(), "md" | "txt" | "csv") { return None; }
        let words = std::fs::read_to_string(self.data_dir.join("workspace").join(at)).ok()?;
        (end != "csv" || !words.contains('=')).then_some(words)
    }

    /// Settles the sheet a what-if is on, and that its columns and its limit are there.
    fn settle_what_if(&self, w: &mut crate::assistant::made::WhatIf, closed: &mobius_workspace::files::Closed) -> Result<(), String> {
        let place = mobius_core::core::tidy_path(&w.sheet);
        let place = if place.starts_with("sheets/") { place } else { format!("sheets/{place}") };
        let place = place.trim_end_matches(".csv");
        self.app_is_open("sheets")?;
        let asked = place.strip_prefix("sheets/").unwrap_or(place);
        let (book, sheet) = asked.split_once('/').map_or((asked, None), |(b, s)| (b, Some(s)));
        let books = self.sheets.list()?;
        let found = books.as_array().into_iter().flatten().find(|b| b["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(book))).ok_or("there is no workbook of that name; sheets.list gives them")?;
        let (book, sheets) = (found["name"].as_str().unwrap_or(book), found["sheets"].as_array().cloned().unwrap_or_default());
        not_elsewhere(closed, &format!("sheets/{book}"))?;
        let names: Vec<&str> = sheets.iter().filter_map(Value::as_str).collect();
        let sheet = match sheet {
            None => names.first().copied(),
            Some(s) => names.iter().copied().find(|n| n.eq_ignore_ascii_case(s)),
        }.ok_or_else(|| format!("its sheets are: {}", names.join(", ")))?;
        let asked = mobius_workspace::sheets::what_if::Asked { values: w.values.clone(), change: w.change.clone(), limit: w.limit.clone(), names: None };
        let made = self.sheets.what_if(book, sheet, &asked, &[])?;
        if made["rows"].as_array().is_some_and(|rows| rows.iter().all(|r| r["behind"].is_null())) {
            return Err("none of its bars has a typed number behind it to change; name the typed column in `change`".into());
        }
        w.sheet = format!("sheets/{book}/{sheet}");
        Ok(())
    }

    /// The task whose words these are exactly, in any list the thread may read.
    fn task_called(&self, words: &str, closed: &mobius_workspace::files::Closed) -> Option<String> {
        self.app_is_open("tasks").ok()?;
        let lists = self.tasks.lists().ok()?;
        lists.as_array()?.iter().filter_map(|l| l["name"].as_str()).filter(|l| not_elsewhere(closed, &format!("tasks/{l}.md")).is_ok()).find_map(|list| {
            let read = self.tasks.read(list).ok()?;
            let task = read["tasks"].as_array()?.iter().filter_map(|t| t["text"].as_str()).find(|t| t.eq_ignore_ascii_case(words))?;
            Some(format!("tasks/{list}/{task}"))
        })
    }

    /// Whether the person lets Mobius near an app at all. What it says tells nothing of what is in there.
    fn app_is_open(&self, app: &str) -> Result<(), String> {
        if self.preference("appAccess")[app].as_str() == Some("off") {
            return Err(format!("the person set {app} to Off"));
        }
        Ok(())
    }

    fn live_part(&self, from: &str, of: &str, closed: &mobius_workspace::files::Closed) -> Result<String, String> {
        let (app, takes) = part(from).ok_or("there is no such part")?;
        self.app_is_open(app)?;
        match takes {
            mobius_apps::Takes::Day => crate::assistant::show::day(of).ok_or_else(|| "give \"today\" or a day written YYYY-MM-DD".into()),
            mobius_apps::Takes::List => self.list_named(of, closed),
            mobius_apps::Takes::Place => self.opens(of, closed),
        }
    }

    /// A task list by its name, whatever the letters' case.
    fn list_named(&self, name: &str, closed: &mobius_workspace::files::Closed) -> Result<String, String> {
        let name = name.trim().trim_end_matches(".md");
        let lists = self.tasks.lists()?;
        let named = |name: &str| lists.as_array().into_iter().flatten().filter_map(|l| l["name"].as_str()).find(|n| n.eq_ignore_ascii_case(name));
        // "The Launch list" is the list Launch, unless one has that whole name.
        let found = named(name).or_else(|| name.rsplit_once(' ').filter(|(_, last)| ["list", "tasks"].iter().any(|w| last.eq_ignore_ascii_case(w))).and_then(|(name, _)| named(name.trim()))).ok_or("there is no list of that name; tasks.list gives their names")?;
        not_elsewhere(closed, &format!("tasks/{found}.md"))?;
        Ok(found.to_owned())
    }

    /// Where a row leads, written the one way the window reads it. What is no file is named by its app and its id.
    fn opens(&self, place: &str, closed: &mobius_workspace::files::Closed) -> Result<String, String> {
        if place.contains("://") {
            return Err("only the person's own things open from a card; put a web address in your reply".into());
        }
        let place = mobius_core::core::tidy_path(place);
        // A live part's name in front of what it is of (tasks/list/Launch) names that thing, as a small model mixes the two.
        let place = part_named(&place).unwrap_or(place);
        let (first, rest) = place.split_once('/').ok_or("give the whole path, with its folder")?;
        match first {
            "mail" => {
                self.app_is_open("mail")?;
                self.mail.read(rest, false).map_err(|_| "there is no message with that id; mail.list gives them")?;
                return Ok(format!("mail/{rest}"));
            }
            "calendar" if !rest.ends_with(".ics") => {
                self.app_is_open("calendar")?;
                return self.event_or_day(rest);
            }
            "tasks" if !rest.ends_with(".md") => {
                self.app_is_open("tasks")?;
                let Some((list, words)) = rest.split_once('/') else { return Ok(format!("tasks/{}.md", self.list_named(rest, closed)?)) };
                let list = self.list_named(list, closed)?;
                let read = self.tasks.read(&list)?;
                let asked = words.trim().to_lowercase();
                let all: Vec<&str> = read["tasks"].as_array().into_iter().flatten().filter_map(|t| t["text"].as_str()).collect();
                let task = all.iter().find(|t| t.to_lowercase() == asked).or_else(|| all.iter().find(|t| t.to_lowercase().contains(&asked))).ok_or("there is no such task in that list; tasks.list gives them")?;
                return Ok(format!("tasks/{list}/{task}"));
            }
            _ => {}
        }
        let app = mobius_apps::cards().iter().find(|c| c.things.iter().any(|t| t.holds(&place))).ok_or("no app opens that; give a file an app keeps, as files.list has it")?;
        self.app_is_open(&app.id)?;
        // Named without its ending, as a what-if and the apps' own tools name one, it is settled before anything is asked of it.
        let file = |p: &str| self.data_dir.join("workspace").join(p);
        let whole = app.things.iter().filter(|t| t.holds(&place)).flat_map(|t| &t.ends).map(|end| format!("{place}{end}")).find(|p| !file(&place).exists() && file(p).is_file());
        let place = whole.unwrap_or(place);
        not_elsewhere(closed, &crate::spaces::apart::key_of(&place))?;
        self.workspace.opens(&place)?;
        if !self.data_dir.join("workspace").join(&place).exists() {
            return Err("there is no such file; files.list gives their paths".into());
        }
        Ok(place)
    }

    fn nothing_on(&self, place: &str) -> bool {
        let Some(day) = place.strip_prefix("calendar/").and_then(crate::assistant::show::day) else { return false };
        let day = if day == "today" { chrono::Local::now().format("%Y-%m-%d").to_string() } else { day };
        self.calendar.events(&day, &day).is_ok_and(|e| e.as_array().is_none_or(Vec::is_empty))
    }

    /// `calendar/<day>` or `calendar/<event id>`, which becomes `calendar/<day>/<event id>`: the next time it happens.
    fn event_or_day(&self, rest: &str) -> Result<String, String> {
        if let Some(day) = crate::assistant::show::day(rest) {
            return Ok(format!("calendar/{day}"));
        }
        let today = chrono::Local::now().date_naive();
        let day = |days| (today + chrono::Duration::days(days)).format("%Y-%m-%d").to_string();
        let (id, said) = rest.split_once('/').filter(|(d, _)| crate::assistant::show::day(d).is_some()).map_or((rest, None), |(d, id)| (id, Some(d)));
        let events = self.calendar.events(&day(-DAYS_BACK), &day(DAYS_AHEAD))?;
        let starts: Vec<&str> = events.as_array().into_iter().flatten().filter(|e| e["id"] == id).filter_map(|e| e["start"].as_str()?.get(..10)).collect();
        let on = said.filter(|d| starts.contains(d)).or_else(|| starts.iter().copied().find(|s| *s >= day(0).as_str())).or_else(|| starts.last().copied());
        on.map(|on| format!("calendar/{on}/{id}")).ok_or_else(|| "there is no event with that id; calendar.list gives them".into())
    }

    /// The cards in the Desk's spots and the ones kept as widgets lead to where these went (`moved`).
    pub(super) fn cards_follow(&self, moves: &[(String, String)]) {
        for space in self.made.moved(moves) {
            (self.emit)("mobius:made-changed", json!({ "space": space }));
        }
        self.kept_cards(&|card| crate::assistant::made::follow(card, moves));
    }

    /// A row or column was put in or taken out of a sheet: the cells kept from it as widgets are still the same ones.
    pub(super) fn cells_follow(&self, args: &[Value], done: &Value) {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let (Some(sheet), Some(what), Some(at), Some(insert)) = (text(1), text(2), args.get(3).and_then(Value::as_u64).and_then(|n| usize::try_from(n).ok()), args.get(4).and_then(Value::as_bool)) else { return };
        let Some(workbook) = done["workbook"].as_str() else { return };
        let moved = mobius_workspace::sheet_refs::Shift { sheet, rows: what == "row", at, insert };
        let path = format!("sheets/{workbook}/{sheet}");
        self.kept_cards(&|card| crate::assistant::made::cells_follow(card, &path, &|range| moved.block(range)));
    }

    /// Goes over the cards kept as widgets, and saves the views where `change` says that it changed one.
    fn kept_cards(&self, change: &dyn Fn(&mut Value) -> bool) {
        let root = self.workspace.root();
        let mut folders = vec![root.join("views")];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
                let path = entry.path();
                if entry.file_type().is_ok_and(|t| t.is_dir()) { folders.push(path); continue; }
                if path.extension().is_none_or(|e| e != "json") { continue; }
                // Held from the look to the save, as the window's own save of it is.
                let _turn = mobius_workspace::saving::turn();
                let Some(mut view) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
                let tiles = view.get_mut("tiles").and_then(Value::as_array_mut).into_iter().flatten();
                let followed = tiles.filter_map(|t| t.get_mut("card")).filter_map(|c| change(c).then_some(())).count();
                if followed == 0 { continue; }
                if let Err(e) = mobius_save::json_pretty(&path, &view) { eprintln!("[made] a widget could not follow what moved: {e}"); continue; }
                let name = path.strip_prefix(root.join("views")).map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
                (self.emit)("mobius:views-changed", json!({ "path": name, "by": "person" }));
            }
        }
    }

    /// Where the thing a card's row names is now: where the row says, or where it went since Mobius opened. None when
    /// it is a file that is no longer there. What is no file (a message, an event) is left to its app.
    fn place_now(&self, place: &str) -> Option<String> {
        let place = mobius_core::core::tidy_path(place);
        if place.starts_with("mail/") || (place.starts_with("calendar/") && !place.ends_with(".ics")) { return Some(place); }
        let root = self.workspace.root();
        let there = |place: &str| {
            let mut parts = place.split('/');
            let file = match (parts.next(), parts.next()) {
                // A task by its words: its list is what can be gone.
                (Some("tasks"), Some(list)) if !place.ends_with(".md") => format!("tasks/{list}.md"),
                _ => place.to_owned(),
            };
            let inside = !file.split('/').any(|p| p == ".." || p.contains(':'));
            inside && (root.join(&file).exists() || (file.starts_with("sheets/") && root.join(format!("{file}.csv")).exists()))
        };
        if there(&place) { return Some(place); }
        crate::assistant::made::led_to(&place, &self.moves_so_far()).filter(|now| there(now))
            // Else as `opens` took it when the card was made: a list or a file named nearly.
            .or_else(|| self.opens(&place, &Default::default()).ok())
    }

    pub(super) fn made_call(&self, method: &str, args: &[Value]) -> Out {
        let (space, at) = (args.first().and_then(Value::as_str).unwrap_or(""), args.get(1).and_then(Value::as_i64).unwrap_or(0));
        let done = match method {
            "list" => return Ok(self.made.list()),
            "places" => {
                let places = args.first().and_then(Value::as_array).into_iter().flatten().take(MOST_PLACES);
                return Ok(places.map(|p| p.as_str().and_then(|p| self.place_now(p)).map_or(Value::Null, Value::String)).collect());
            }
            "drop" => self.made.drop(space, at),
            // Undo of Keep and of Not now: the same card again, unless another has come since.
            "restore" => read(args.get(3).unwrap_or(&Value::Null)).and_then(|card| self.made.restore(space, Kept { conversation: args.get(2).and_then(Value::as_str).unwrap_or("").to_owned(), at, card })),
            "tick" => self.made.tick(space, at, args.get(2).and_then(Value::as_u64).and_then(|r| usize::try_from(r).ok()).unwrap_or(usize::MAX), args.get(3) == Some(&Value::Bool(true))),
            _ => return not_listed("made", method),
        };
        Ok(match done {
            Ok(changed) => {
                if changed { (self.emit)("mobius:made-changed", json!({ "space": space })); }
                json!({ "ok": changed })
            }
            Err(e) => failed(e),
        })
    }
}

/// Refuses what is kept in another space, as `in_this_space` does for a tool that names one thing.
pub(super) fn not_elsewhere(closed: &mobius_workspace::files::Closed, path: &str) -> Result<(), String> {
    match closed.space_of(&crate::spaces::apart::key_of(path)) {
        Some(space) => Err(format!("it is kept in the person's space \"{}\", and this thread is in another", crate::spaces::projects::fenced(space))),
        None => Ok(()),
    }
}

/// `tasks/Launch` for `tasks/list/Launch`, `calendar/<day>` for `calendar/day/<day>`.
fn part_named(place: &str) -> Option<String> {
    let (app, rest) = place.split_once('/')?;
    let (id, of) = rest.split_once('/')?;
    part(&format!("{app}/{id}")).map(|_| format!("{app}/{of}"))
}
