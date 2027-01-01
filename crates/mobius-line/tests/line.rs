//! A line and a phone service made up for it, on this computer.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use mobius_line::fake::Fake;
use mobius_line::g711::Law;
use mobius_line::line::Owner;
use mobius_line::sip::Caller;
use mobius_line::{Answer, Call, FRAME, Heard, Line, Said, Service, State};
use std::sync::mpsc::{Receiver, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[allow(clippy::cast_possible_truncation)]
fn tone(ms: u32, hz: f64) -> Vec<i16> {
    (0..ms * 8).map(|i| ((f64::from(i) * hz * std::f64::consts::TAU / 8000.0).sin() * 6000.0) as i16).collect()
}

fn hz(sound: &[i16]) -> f64 {
    let loud: Vec<i16> = sound.iter().copied().skip_while(|s| s.abs() < 1000).collect();
    let loud = &loud[..loud.len().min(1600)];
    #[allow(clippy::cast_precision_loss)]
    let n = loud.windows(2).filter(|w| w[0] < 0 && w[1] >= 0).count() as f64;
    #[allow(clippy::cast_precision_loss)]
    let seconds = loud.len() as f64 / 8000.0;
    n / seconds
}

fn until(what: &str, f: impl Fn() -> bool) {
    let began = Instant::now();
    while !f() {
        assert!(began.elapsed() < Duration::from_secs(6), "{what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn line(fake: &Fake, password: &str, answer: Answer) -> (Line, Receiver<Call>) {
    let (tx, rx) = channel();
    let tx = Mutex::new(tx);
    let owner = Owner { may: Box::new(move || answer), call: Arc::new(move |c| tx.lock().unwrap().send(c).unwrap()), state: Box::new(|_| {}) };
    (Line::open(Service { server: fake.server(), user: "100".into(), password: password.into() }, owner), rx)
}

fn who() -> Caller {
    Caller { number: "+15035550110".into(), name: "Dr. Lee's Office".into() }
}

const LONG: Duration = Duration::from_secs(5);

#[test]
fn a_call_is_answered_and_both_hear_each_other() {
    for law in [Law::Mu, Law::A] {
        let fake = Fake::start("100", "secret").unwrap().with_law(law);
        let (line, calls) = line(&fake, "secret", Answer::Take);
        until("the line signs in", || line.state() == State::Ready);
        let mut caller = fake.call(&who()).ok().unwrap();
        let mut ours = calls.recv_timeout(LONG).unwrap();
        assert_eq!(ours.caller, who());
        let talk = std::thread::spawn(move || {
            assert_eq!(ours.say(&tone(600, 500.0), true), Said::All);
            let Heard::Words(w) = ours.hear(LONG, LONG) else { panic!("nothing heard") };
            assert!((hz(&w) - 800.0).abs() < 40.0, "{}", hz(&w));
            assert!((500..1300).contains(&(w.len() / 8)), "as long as it was said, {} ms", w.len() / 8);
            ours.hang_up();
        });
        let Heard::Words(w) = caller.hear(LONG, LONG) else { panic!("the greeting is heard") };
        assert!((hz(&w) - 500.0).abs() < 40.0, "{}", hz(&w));
        assert_eq!(caller.say(&tone(700, 800.0), false), Said::All);
        talk.join().unwrap();
        until("the caller is told it is over", || caller.over());
    }
}

#[test]
fn the_caller_can_talk_over_us_and_put_the_phone_down() {
    let fake = Fake::start("100", "secret").unwrap();
    let (line, calls) = line(&fake, "secret", Answer::Take);
    until("the line signs in", || line.state() == State::Ready);
    let mut caller = fake.call(&who()).ok().unwrap();
    let mut ours = calls.recv_timeout(LONG).unwrap();
    let cut = std::thread::spawn(move || {
        let began = Instant::now();
        assert_eq!(ours.say(&tone(5000, 500.0), true), Said::CutIn);
        assert!(began.elapsed() < Duration::from_secs(3));
        // What they said before they went is not lost.
        assert!(matches!(ours.hear(LONG, LONG), Heard::Words(w) if w.len() > 50 * FRAME));
        assert_eq!(ours.hear(LONG, LONG), Heard::Gone);
    });
    std::thread::sleep(Duration::from_millis(300));
    caller.say(&tone(1500, 800.0), false);
    caller.hang_up();
    cut.join().unwrap();
}

#[test]
fn nothing_said_is_noticed() {
    let fake = Fake::start("100", "secret").unwrap();
    let (line, calls) = line(&fake, "secret", Answer::Take);
    until("the line signs in", || line.state() == State::Ready);
    let _caller = fake.call(&who()).ok().unwrap();
    let mut ours = calls.recv_timeout(LONG).unwrap();
    assert_eq!(ours.hear(Duration::from_millis(400), LONG), Heard::Nothing);
}

#[test]
fn a_call_nobody_can_take_is_left_to_the_service() {
    let fake = Fake::start("100", "secret").unwrap();
    let (line, _calls) = line(&fake, "secret", Answer::Leave);
    until("the line signs in", || line.state() == State::Ready);
    assert_eq!(fake.call(&who()).err(), Some(480));
}

#[test]
fn words_lost_on_the_way_are_said_again() {
    let fake = Fake::start("100", "secret").unwrap();
    fake.lose(2);
    let (line, calls) = line(&fake, "secret", Answer::Take);
    until("the line signs in all the same", || line.state() == State::Ready);
    // Ringing and the answer both lost.
    fake.lose(2);
    assert!(fake.call(&who()).is_ok());
    calls.recv_timeout(LONG).unwrap();
}

#[test]
fn a_wrong_password_is_said_and_not_tried_over_and_over() {
    let fake = Fake::start("100", "secret").unwrap();
    let (line, _) = line(&fake, "guess", Answer::Take);
    until("it is said", || matches!(line.state(), State::Problem(p) if p.contains("user name or password")));
    std::thread::sleep(Duration::from_millis(400));
    assert_eq!(fake.refused(), 2, "asked for once, tried once");
}

#[test]
fn closing_the_line_signs_out() {
    let fake = Fake::start("100", "secret").unwrap();
    let (line, _calls) = line(&fake, "secret", Answer::Take);
    until("the line signs in", || fake.has_line() && line.state() == State::Ready);
    drop(line);
    until("no calls are sent here now", || !fake.has_line());
}
