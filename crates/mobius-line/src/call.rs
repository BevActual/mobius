//! One call: saying something, and hearing what is said back, a turn at a time.

use crate::ears::{Ears, Turn};
use crate::media::Media;
use crate::sip::Caller;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Spoken over for this many packets (half a second), we stop and listen. Less is a "mm-hm".
const CUTS_IN: u32 = 25;
/// How long a packet may be late before the call is looked at again.
const TICK: Duration = Duration::from_millis(120);

#[derive(Debug, PartialEq, Eq)]
pub enum Said {
    All,
    /// They began to talk, so we stopped.
    CutIn,
    /// The call is over.
    Gone,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Heard {
    /// What they said, at the line's rate.
    Words(Vec<i16>),
    Nothing,
    Gone,
}

pub struct Call {
    pub caller: Caller,
    media: Media,
    ears: Ears,
    over: Arc<AtomicBool>,
    began: Instant,
    /// How long they were quiet before the last thing heard.
    pub paused: Duration,
}

impl Call {
    pub(crate) fn new(caller: Caller, media: Media, over: Arc<AtomicBool>) -> Call {
        Call { caller, media, ears: Ears::default(), over, began: Instant::now(), paused: Duration::ZERO }
    }

    pub fn lasted(&self) -> Duration {
        self.began.elapsed()
    }

    pub fn over(&self) -> bool {
        self.over.load(Ordering::Relaxed)
    }

    /// Says it and comes back when it is said. With `may_cut_in` it stops as soon as they talk over it.
    pub fn say(&mut self, sound: &[i16], may_cut_in: bool) -> Said {
        // What came while nobody was listening: they may have gone on talking.
        while let Some(frame) = self.media.next(Duration::ZERO) {
            self.ears.hear(&frame);
        }
        if may_cut_in && self.ears.spoken_for() >= CUTS_IN {
            return Said::CutIn;
        }
        self.media.say(sound);
        while self.media.saying() {
            if self.over() {
                self.media.hush();
                return Said::Gone;
            }
            if let Some(frame) = self.media.next(TICK) {
                // Something short said over us is no answer, and goes.
                self.ears.hear(&frame);
            }
            if may_cut_in && self.ears.spoken_for() >= CUTS_IN {
                self.media.hush();
                return Said::CutIn;
            }
        }
        Said::All
    }

    /// Waits up to `wait` for them to begin, and up to `most` for them to finish.
    pub fn hear(&mut self, wait: Duration, most: Duration) -> Heard {
        let began = Instant::now();
        let words = |t: Turn| Heard::Words(t.sound);
        loop {
            match self.media.next(TICK) {
                Some(frame) => {
                    let was = self.ears.speaking();
                    let turn = self.ears.hear(&frame);
                    if !was && self.ears.speaking() {
                        self.paused = began.elapsed();
                    }
                    if let Some(turn) = turn {
                        return words(turn);
                    }
                }
                // What they said before they put the phone down still counts.
                None if self.over() => return self.ears.finish().map_or(Heard::Gone, words),
                None => {}
            }
            let limit = if self.ears.speaking() { most } else { wait };
            if began.elapsed() > limit {
                return self.ears.finish().map_or(Heard::Nothing, words);
            }
        }
    }

    /// Ends the call, once what is being said has gone out.
    pub fn hang_up(self) {
        drop(self);
    }
}

impl Drop for Call {
    fn drop(&mut self) {
        // The line sees this and tells the service.
        self.over.store(true, Ordering::Relaxed);
    }
}
