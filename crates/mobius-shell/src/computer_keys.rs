//! Which of the keys Mobius sends may go on to a program, and how many did: plain logic, kept apart so it can be tested
//! anywhere (the keyboard hook that asks is Windows' own, in computer_act.rs).
//!
//! Windows only queues the keys Mobius sends, and gives each to whatever is in front when its turn comes. So every one
//! carries a mark, the hook sees it just before it is given out, and one that would land in another window is dropped.

/// The upper half of the mark ("MO"); the lower half is the burst a key belongs to, 0 for the mouse.
const OURS: usize = 0x4D4F;

/// The mark on what Mobius sends in burst `number`.
pub fn mark(number: u16) -> usize {
    OURS << 16 | usize::from(number)
}

/// Whether input carries Mobius's mark, whichever burst it is from.
pub fn ours(mark: usize) -> bool {
    mark >> 16 == OURS
}

/// The keys sent for one step, as the hook sees them pass.
#[derive(Debug, Default)]
pub struct Burst {
    number: u16,
    /// How many of its keys have come by, down and up, passed on or not.
    pub seen: usize,
    /// How many of its presses were passed on.
    pub passed: usize,
    /// One was dropped, so all after it are: half a sentence, never one with a hole in it.
    pub stopped: bool,
    /// Presses dropped whose release is still to come.
    dropped: Vec<(u32, u32)>,
}

impl Burst {
    pub const fn new() -> Self {
        Self { number: 0, seen: 0, passed: 0, stopped: false, dropped: Vec::new() }
    }

    /// Starts counting afresh, and gives the new burst's number.
    pub fn begin(&mut self) -> u16 {
        self.number = self.number.checked_add(1).unwrap_or(1);
        (self.seen, self.passed, self.stopped) = (0, 0, false);
        self.number
    }

    /// Whether a marked key may go on. `may_go`: the window it is for has the keyboard now. The release of a press that
    /// went on always does, wherever it lands, so Ctrl, Shift and Alt are never left held down.
    pub fn key(&mut self, marked: usize, key: (u32, u32), down: bool, may_go: bool) -> bool {
        let current = marked == mark(self.number);
        self.seen += usize::from(current);
        if !down {
            let was = self.dropped.iter().position(|k| *k == key);
            if let Some(i) = was {
                self.dropped.swap_remove(i);
            }
            return was.is_none();
        }
        self.stopped |= current && !may_go;
        if !may_go || (current && self.stopped) {
            self.dropped.push(key);
            return false;
        }
        self.passed += usize::from(current);
        true
    }
}

/// How many characters of `text` are whole after `presses` key presses: one for each 16-bit unit, none for the `\r` of a
/// line break.
pub fn typed(text: &str, presses: usize) -> usize {
    let mut left = presses;
    text.chars()
        .take_while(|c| {
            let needs = if *c == '\r' { 0 } else { c.len_utf16() };
            let whole = needs <= left;
            left = left.saturating_sub(needs);
            whole
        })
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    const CTRL: (u32, u32) = (0x11, 0);
    const S: (u32, u32) = (0x53, 0);
    fn letter(c: char) -> (u32, u32) {
        (0xE7, c as u32)
    }

    #[test]
    fn letters_stop_for_good_once_another_window_is_in_front() {
        let mut burst = Burst::new();
        let m = mark(burst.begin());
        let mut landed = String::new();
        // The other window comes forward for the third letter only.
        for (i, c) in "Moss Grower".chars().enumerate() {
            if burst.key(m, letter(c), true, i != 2) {
                landed.push(c);
            }
            assert_eq!(burst.key(m, letter(c), false, true), i < 2, "a release goes with its press");
        }
        assert_eq!(landed, "Mo");
        assert_eq!((burst.seen, burst.passed, burst.stopped), (22, 2, true));
        assert!(burst.dropped.is_empty());
        // The next step starts afresh.
        let m = mark(burst.begin());
        assert!(burst.key(m, letter('M'), true, true));
        assert_eq!((burst.seen, burst.passed, burst.stopped), (1, 1, false));
    }

    #[test]
    fn a_line_break_is_dropped_like_a_letter() {
        let mut burst = Burst::new();
        let m = mark(burst.begin());
        assert!(!burst.key(m, (0x0D, 0), true, false));
        assert!(!burst.key(m, (0x0D, 0), false, false));
    }

    #[test]
    fn ctrl_is_let_go_of_even_when_the_front_changes_in_between() {
        let mut burst = Burst::new();
        let m = mark(burst.begin());
        assert!(burst.key(m, CTRL, true, true));
        assert!(!burst.key(m, S, true, false));
        assert!(!burst.key(m, S, false, false));
        assert!(burst.key(m, CTRL, false, false));
        assert_eq!((burst.seen, burst.passed), (4, 1));
    }

    #[test]
    fn a_key_of_an_earlier_step_is_not_counted_and_still_kept_out() {
        let mut burst = Burst::new();
        let old = mark(burst.begin());
        let m = mark(burst.begin());
        assert!(!burst.key(old, letter('x'), true, false));
        assert!(!burst.key(old, letter('x'), false, false));
        assert!(burst.key(m, letter('y'), true, true));
        assert_eq!((burst.seen, burst.passed, burst.stopped), (1, 1, false));
    }

    #[test]
    fn only_what_mobius_sends_is_its_own() {
        assert!(ours(mark(0)) && ours(mark(u16::MAX)));
        assert!(!ours(0) && !ours(0xFF51_5700), "a made key without the mark, and a pen");
        let mut burst = Burst { number: u16::MAX, ..Burst::new() };
        assert_eq!(burst.begin(), 1, "0 is the mouse's");
    }

    #[test]
    fn characters_are_counted_whole() {
        assert_eq!(typed("Moss", 2), 2);
        assert_eq!(typed("a👋b", 2), 1, "half an emoji is none");
        assert_eq!(typed("a👋b", 3), 2);
        assert_eq!(typed("a\r\nb", 2), 3);
        assert_eq!(typed("Moss", 9), 4);
    }
}
