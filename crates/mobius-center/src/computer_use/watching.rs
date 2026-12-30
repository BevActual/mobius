//! "Show it once" (docs/design/mobius-live.md): the person does a job while Mobius Live watches, and what they did
//! becomes steps for a skill. It watches only after they ask, says so on the Live bar the whole time, and stops when they
//! say so. What is kept are steps in words ("Clicked button "Export" in chrome"), never a picture, and never the keys
//! they press one by one: what was typed is read from the field afterwards, and a password field never is.
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;

use crate::computer_use::computer::{Computer, Control, Hand, NOT_TICKED, TICKED, Target, Window, secret};

/// The most steps kept: longer than this is more than one job.
const MOST: usize = 60;
/// The longest text kept of a field or a name.
const LONGEST: usize = 200;
/// Where something said is, as the window tells it.
const SAID: &str = "Said";
/// How long after a click the field it went to has the keyboard.
const SETTLED: Duration = Duration::from_millis(150);

/// Whether a click or a key counts as the person's own: while they show a job, and while Mobius acts. One made by a program (`injected`) never
/// does, except in a test that asks for it: nothing but a program can press keys there.
#[must_use]
pub fn by_hand(injected: bool) -> bool {
    static TESTED: std::sync::LazyLock<bool> = std::sync::LazyLock::new(|| hands_tested(|name| std::env::var(name).ok()));
    !injected || *TESTED
}

/// Both settings, and both exactly "1": a test copy alone is not enough.
fn hands_tested(setting: impl Fn(&str) -> Option<String>) -> bool {
    ["MOBIUS_TEST", "MOBIUS_TEST_HANDS"].iter().all(|name| setting(name).as_deref() == Some("1"))
}

/// One thing the person did, or said while doing it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Did {
    /// The program, or the Mobius app, and the window's title.
    pub place: String,
    pub what: String,
}

enum News {
    Hand(Hand),
    /// Something done in Mobius's own window, or said: already in words.
    Told(Did),
    Stop(Sender<Vec<Did>>),
}

#[derive(Default)]
pub struct Watching(Mutex<Option<Sender<News>>>);

impl Watching {
    fn now(&self) -> std::sync::MutexGuard<'_, Option<Sender<News>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Start watching afresh. Without a computer (using other programs is off) only what Mobius's window tells is kept.
    /// `count` hears how many steps there are after each.
    pub fn start(&self, computer: Option<Arc<dyn Computer>>, count: impl Fn(usize) + Send + 'static) {
        let (tell, news) = channel();
        if let Some(computer) = &computer {
            let tell = tell.clone();
            computer.record(Some(Arc::new(move |hand| {
                let _ = tell.send(News::Hand(hand));
            })));
        }
        *self.now() = Some(tell);
        let _ = std::thread::Builder::new().name("mobius-watching".into()).spawn(move || watch(computer.as_deref(), &news, &count));
    }

    /// Something done in Mobius itself, or said. Nothing when not watching.
    pub fn told(&self, place: &str, what: &str) {
        if let Some(tell) = self.now().as_ref() {
            let _ = tell.send(News::Told(Did { place: short(place), what: short(what) }));
        }
    }

    /// Stop, and give what was done, in order.
    pub fn stop(&self) -> Vec<Did> {
        let Some(tell) = self.now().take() else { return Vec::new() };
        let (give, got) = channel();
        if tell.send(News::Stop(give)).is_err() {
            return Vec::new();
        }
        got.recv_timeout(Duration::from_secs(3)).unwrap_or_default()
    }
}

fn watch(computer: Option<&dyn Computer>, news: &Receiver<News>, count: &impl Fn(usize)) {
    let mut kept = Steps::default();
    // Set after a click: the field that has the keyboard is looked at once the click has settled, or before the next
    // thing done, whichever is first.
    let mut look = None;
    loop {
        let next = match look {
            Some(_) => news.recv_timeout(SETTLED),
            None => news.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        let before = kept.done();
        match next {
            Err(RecvTimeoutError::Timeout) => {
                if let (Some(window), Some(computer)) = (look.take(), computer) {
                    kept.field_now(computer, window);
                }
            }
            Err(RecvTimeoutError::Disconnected) => break,
            Ok(News::Hand(hand)) => {
                if let Some(computer) = computer {
                    look = kept.hand(computer, &hand);
                }
            }
            Ok(News::Told(did)) => {
                if let Some(computer) = computer {
                    kept.typed(computer);
                }
                kept.add(did);
            }
            Ok(News::Stop(give)) => {
                if let Some(computer) = computer {
                    kept.typed(computer);
                    computer.record(None);
                }
                let _ = give.send(std::mem::take(&mut kept.did));
                return;
            }
        }
        if kept.done() != before {
            count(kept.done());
        }
    }
    if let Some(computer) = computer {
        computer.record(None);
    }
}

/// The field the keyboard is in, as it was when it got there.
struct Field {
    window: Window,
    control: Control,
}

#[derive(Default)]
struct Steps {
    did: Vec<Did>,
    field: Option<Field>,
    /// The check box just clicked: which step that was, and where. What the click did to it shows once it has settled.
    ticking: Option<(usize, (i32, i32))>,
}

impl Steps {
    /// How many things were done, what was said beside them left out.
    fn done(&self) -> usize {
        self.did.iter().filter(|d| d.place != SAID).count()
    }

    fn add(&mut self, did: Did) {
        if self.did.len() < MOST {
            self.did.push(did);
        }
    }

    /// A click or a key. Gives the window whose field to look at once a click has settled.
    fn hand(&mut self, computer: &dyn Computer, hand: &Hand) -> Option<Window> {
        match hand {
            Hand::Click { at, window, right, double } => {
                // Read first: a menu closes as soon as its item is pressed.
                let on = computer.find(*window, &Target::Point { x: at.0, y: at.1 }).ok();
                self.typed(computer);
                let windows = computer.windows().ok()?;
                // A menu is no window of its own: it belongs to the window in front, where the point is then found.
                // Mobius's own windows are not in the list: what is done there is told by the window itself.
                let window = match windows.iter().find(|w| w.id == *window) {
                    Some(window) => window.clone(),
                    None => windows.into_iter().find(|w| w.focused).filter(|w| on.is_some() && computer.find(w.id, &Target::Point { x: at.0, y: at.1 }).is_ok())?,
                };
                let place = place_of(&window);
                self.ticking = None;
                if *double {
                    // The first click of two was kept as one: it becomes the double click.
                    if let Some(last) = self.did.last_mut().filter(|d| d.place == place && d.what.starts_with("Clicked")) {
                        last.what = last.what.replacen("Clicked", "Double-clicked", 1);
                        return Some(window);
                    }
                }
                let is_box = on.as_ref().is_some_and(|c| c.role == "check box");
                let how = if *right { "Right-clicked" } else { "Clicked" };
                let what = match on {
                    Some(c) if secret(&c) => format!("{how} the password field (the person types passwords themselves)"),
                    Some(c) if !c.name.trim().is_empty() => format!("{how} {} \"{}\"", c.role, short(&c.name)),
                    Some(c) => format!("{how} {} with no name, at {},{} on the screen", c.role, at.0, at.1),
                    None => format!("{how} at {},{} on the screen", at.0, at.1),
                };
                if !*right && is_box {
                    self.ticking = Some((self.did.len(), *at));
                }
                self.add(Did { place, what });
                Some(window)
            }
            Hand::Keys(keys) => {
                self.typed(computer);
                let window = computer.windows().ok()?.into_iter().find(|w| w.focused)?;
                self.add(Did { place: place_of(&window), what: format!("Pressed {}", keys.join("+")) });
                // Enter and Tab often go to another field.
                Some(window)
            }
        }
    }

    /// Remember the field the keyboard went to, to see later what was typed there.
    fn field_now(&mut self, computer: &dyn Computer, window: Window) {
        if let Some((step, (x, y))) = self.ticking.take()
            && let Some(did) = self.did.get_mut(step)
            && let Ok(now) = computer.find(window.id, &Target::Point { x, y })
            && now.role == "check box"
        {
            let done = match now.value.as_deref() {
                Some(TICKED) => "Ticked",
                Some(NOT_TICKED) => "Unticked",
                _ => "Clicked",
            };
            did.what = did.what.replacen("Clicked", done, 1);
        }
        self.field = computer.focused(window.id).filter(|c| !secret(c) && matches!(c.role.as_str(), "edit" | "document" | "combo box")).map(|control| Field { window, control });
    }

    /// What was typed in the field since it got the keyboard, as one step.
    fn typed(&mut self, computer: &dyn Computer) {
        let Some(field) = self.field.take() else { return };
        let was = &field.control;
        // The field itself, found again where it was: the keyboard may have gone elsewhere already.
        let (x, y, w, h) = was.bounds;
        let now = computer.focused(field.window.id).filter(|c| c.bounds == was.bounds && c.name == was.name).or_else(|| computer.find(field.window.id, &Target::Point { x: x + w / 2, y: y + h / 2 }).ok());
        let Some(now) = now.filter(|c| !secret(c) && c.role == was.role && c.name == was.name) else { return };
        let (before, after) = (was.value.as_deref().unwrap_or_default().trim(), now.value.as_deref().unwrap_or_default().trim());
        if before == after {
            return;
        }
        let name = if was.name.trim().is_empty() { was.role.clone() } else { format!("{} \"{}\"", was.role, short(&was.name)) };
        // A long document: only what is new in it.
        let what = match added(before, after) {
            "" => format!("Cleared {name}"),
            // Picked from its list or typed, it comes to the same.
            new if was.role == "combo box" => format!("Chose \"{}\" in {name}", short(new)),
            new => format!("Typed \"{}\" in {name}", short(new)),
        };
        self.add(Did { place: place_of(&field.window), what });
        self.field = Some(Field { window: field.window, control: now });
    }
}

/// What `after` has that `before` did not, between the start and the end they share. A short field is given whole, as a
/// person would say it ("Typed 42.50 in Amount", not "2.50").
fn added<'a>(before: &str, after: &'a str) -> &'a str {
    if after.chars().count() <= 60 {
        return after;
    }
    let start: usize = before.chars().zip(after.chars()).take_while(|(a, b)| a == b).map(|(a, _)| a.len_utf8()).sum();
    let (rest_before, rest) = (&before[start..], &after[start..]);
    let end: usize = rest_before.chars().rev().zip(rest.chars().rev()).take_while(|(a, b)| a == b).map(|(a, _)| a.len_utf8()).sum();
    rest[..rest.len() - end].trim()
}

fn place_of(window: &Window) -> String {
    format!("{}, \"{}\"", window.app, short(&window.title))
}

fn short(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= LONGEST { flat } else { format!("{}…", flat.chars().take(LONGEST - 1).collect::<String>()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A program with an amount, a password and a Save button. `value` is what the amount holds.
    struct Shop {
        value: Mutex<String>,
        ticked: Mutex<bool>,
        plant: Mutex<String>,
        keyboard: Mutex<&'static str>,
        hand: Mutex<Option<Arc<dyn Fn(Hand) + Send + Sync>>>,
    }

    impl Shop {
        fn new() -> Arc<Shop> {
            Arc::new(Shop { value: Mutex::new("10".into()), ticked: Mutex::new(false), plant: Mutex::new("Fern".into()), keyboard: Mutex::new(""), hand: Mutex::new(None) })
        }
        fn controls(&self) -> Vec<Control> {
            let c = |role: &str, name: &str, x, value: Option<String>, password| Control { depth: 1, role: role.into(), name: name.into(), value, bounds: (x, 0, 90, 20), enabled: true, focused: false, password };
            let on = if *self.ticked.lock().unwrap() { TICKED } else { NOT_TICKED };
            vec![c("check box", "Gift", 300, Some(on.into()), false), c("combo box", "Plant", 400, Some(self.plant.lock().unwrap().clone()), false), c("edit", "Amount", 0, Some(self.value.lock().unwrap().clone()), false), c("edit", "PIN", 100, Some("1234".into()), true), c("button", "Save", 200, None, false)]
        }
        fn click(&self, x: i32, keyboard: &'static str) {
            self.does(Hand::Click { at: (x, 10), window: 7, right: false, double: false });
            *self.keyboard.lock().unwrap() = keyboard;
            std::thread::sleep(SETTLED * 2);
        }
        fn does(&self, hand: Hand) {
            if let Some(tell) = self.hand.lock().unwrap().as_ref() {
                tell(hand);
            }
        }
    }

    impl Computer for Shop {
        fn windows(&self) -> Result<Vec<Window>, String> {
            Ok(vec![Window { id: 7, app: "till".into(), title: "Shop register".into(), focused: true, minimized: false }])
        }
        fn read(&self, _: u64, _: usize) -> Result<Vec<Control>, String> {
            Ok(self.controls())
        }
        fn open(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn focus(&self, _: u64) -> Result<(), String> {
            Ok(())
        }
        fn find(&self, _: u64, target: &Target) -> Result<Control, String> {
            let Target::Point { x, .. } = target else { return Err("no".into()) };
            self.controls().into_iter().find(|c| (c.bounds.0..c.bounds.0 + c.bounds.2).contains(x)).ok_or_else(|| "nothing".into())
        }
        fn focused(&self, _: u64) -> Option<Control> {
            let on = *self.keyboard.lock().unwrap();
            self.controls().into_iter().find(|c| c.name == on)
        }
        fn record(&self, on_hand: Option<Arc<dyn Fn(Hand) + Send + Sync>>) {
            *self.hand.lock().unwrap() = on_hand;
        }
    }

    fn told(did: &[Did]) -> Vec<&str> {
        did.iter().map(|d| d.what.as_str()).collect()
    }

    #[test]
    fn what_a_program_presses_counts_only_in_a_test_that_asks_for_it() {
        let set = |on: &'static [(&str, &str)]| hands_tested(|name| on.iter().find(|(n, _)| *n == name).map(|(_, v)| (*v).to_owned()));
        assert!(set(&[("MOBIUS_TEST", "1"), ("MOBIUS_TEST_HANDS", "1")]));
        for on in [&[] as &[_], &[("MOBIUS_TEST", "1")], &[("MOBIUS_TEST_HANDS", "1")], &[("MOBIUS_TEST", "1"), ("MOBIUS_TEST_HANDS", "0")], &[("MOBIUS_TEST", ""), ("MOBIUS_TEST_HANDS", "1")]] {
            assert!(!set(on), "{on:?}");
        }
        // As it is for everyone: the person's own counts, a program's does not.
        assert!(by_hand(false) && !by_hand(true));
    }

    #[test]
    fn what_the_person_does_becomes_steps_in_words() {
        let shop = Shop::new();
        let watching = Watching::default();
        let counted = Arc::new(Mutex::new(0));
        let seen = counted.clone();
        watching.start(Some(shop.clone()), move |n| *seen.lock().unwrap() = n);
        shop.click(10, "Amount");
        *shop.value.lock().unwrap() = "42.50".into();
        watching.told("Said", "This changes every week");
        shop.click(210, "");
        shop.does(Hand::Keys(vec!["ctrl".into(), "s".into()]));
        let did = watching.stop();
        assert_eq!(told(&did), ["Clicked edit \"Amount\"", "Typed \"42.50\" in edit \"Amount\"", "This changes every week", "Clicked button \"Save\"", "Pressed ctrl+s"]);
        assert_eq!(did[0].place, "till, \"Shop register\"");
        // What was said is no step.
        assert_eq!(*counted.lock().unwrap(), 4);
        // Stopped: the hands are no longer followed, and there is nothing to give twice.
        assert!(shop.hand.lock().unwrap().is_none());
        assert!(watching.stop().is_empty());
        watching.told("Said", "nothing hears this");
        assert!(watching.stop().is_empty());
    }

    #[test]
    fn a_ticked_box_and_a_choice_from_a_list_are_told_as_what_they_became() {
        let shop = Shop::new();
        let watching = Watching::default();
        watching.start(Some(shop.clone()), |_| ());
        // The box changes as the button is let go, after the click was heard.
        for now in [true, false] {
            shop.does(Hand::Click { at: (310, 10), window: 7, right: false, double: false });
            std::thread::sleep(SETTLED / 5);
            *shop.ticked.lock().unwrap() = now;
            std::thread::sleep(SETTLED * 2);
        }
        shop.click(410, "Plant");
        *shop.plant.lock().unwrap() = "Hedge".into();
        assert_eq!(told(&watching.stop()), ["Ticked check box \"Gift\"", "Unticked check box \"Gift\"", "Clicked combo box \"Plant\"", "Chose \"Hedge\" in combo box \"Plant\""]);
    }

    #[test]
    fn a_password_is_never_read_and_what_is_still_being_typed_at_the_end_is() {
        let shop = Shop::new();
        let watching = Watching::default();
        watching.start(Some(shop.clone()), |_| ());
        shop.click(110, "PIN");
        shop.click(10, "Amount");
        *shop.value.lock().unwrap() = "7".into();
        let did = watching.stop();
        assert_eq!(told(&did), ["Clicked the password field (the person types passwords themselves)", "Clicked edit \"Amount\"", "Typed \"7\" in edit \"Amount\""]);
        assert!(!format!("{did:?}").contains("1234"));
    }

    #[test]
    fn without_the_computer_only_what_mobius_tells_is_kept_and_two_clicks_are_one_double_click() {
        let watching = Watching::default();
        watching.start(None, |_| ());
        watching.told("Mobius, Sheets", "Clicked \"Export\"");
        assert_eq!(watching.stop().len(), 1);

        let shop = Shop::new();
        watching.start(Some(shop.clone()), |_| ());
        shop.click(210, "");
        shop.does(Hand::Click { at: (210, 10), window: 7, right: false, double: true });
        assert_eq!(told(&watching.stop()), ["Double-clicked button \"Save\""]);
    }

    #[test]
    fn a_password_field_its_program_does_not_mark_is_still_not_read() {
        let field = |name: &str, value: &str| Control { depth: 0, role: "edit".into(), name: name.into(), value: Some(value.into()), bounds: (0, 0, 1, 1), enabled: true, focused: true, password: false };
        for (name, value) in [("Password:", "hunter2"), ("Enter your PIN", "1234"), ("", "••••••"), ("Code", "****")] {
            assert!(secret(&field(name, value)), "{name} {value}");
        }
        for (name, value) in [("Shipping", "Pinewood"), ("Amount", "42.50"), ("Rating", ""), ("Notes", "* one")] {
            assert!(!secret(&field(name, value)), "{name} {value}");
        }
    }

    #[test]
    fn only_what_is_new_in_a_long_document_is_told() {
        let page = "word ".repeat(40);
        assert_eq!(added(&page, &format!("{page}and a new line")), "and a new line");
        assert_eq!(added("10", "42.50"), "42.50");
        assert_eq!(added("é", ""), "");
    }
}
