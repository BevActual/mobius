//! When someone on the line is talking, and when they have finished: by how loud it is against how quiet the line gets.

use crate::FRAME;
use std::collections::VecDeque;

/// Kept from before someone is heard, so a soft first sound isn't lost.
const BEFORE: usize = 12;
/// Loud for this many packets in a row (60 ms) is a voice, not a click.
const STARTS: u32 = 3;
/// Quiet for this long and they have finished: a breath between words is shorter.
pub const ENDS: u32 = 45;
/// No voice is softer than this, however quiet the line.
const SOFTEST: f32 = 180.0;

/// What was said in one go.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Turn {
    pub sound: Vec<i16>,
}

#[derive(Debug)]
pub struct Ears {
    /// How loud the line is when nobody talks.
    quiet: f32,
    loud_for: u32,
    quiet_for: u32,
    /// Packets with a voice in them, in this turn.
    voiced: u32,
    before: VecDeque<Vec<i16>>,
    turn: Option<Vec<i16>>,
}

impl Default for Ears {
    fn default() -> Ears {
        Ears { quiet: 60.0, loud_for: 0, quiet_for: 0, voiced: 0, before: VecDeque::new(), turn: None }
    }
}

fn loudness(frame: &[i16]) -> f32 {
    if frame.is_empty() {
        return 0.0;
    }
    #[allow(clippy::cast_precision_loss)]
    (frame.iter().map(|s| f32::from(*s).powi(2)).sum::<f32>() / frame.len() as f32).sqrt()
}

impl Ears {
    /// Takes the next packet. Gives the turn back once whoever spoke has finished.
    pub fn hear(&mut self, frame: &[i16]) -> Option<Turn> {
        let level = loudness(frame);
        // Hysteresis: a voice once heard goes on through its softer parts.
        let over = (self.quiet * if self.turn.is_some() { 2.0 } else { 3.0 }).max(SOFTEST);
        let voice = level > over;
        // The line's own noise is followed: quickly when it gets quieter, slowly when it rises.
        self.quiet += (level - self.quiet) * if level < self.quiet { 0.2 } else if voice { 0.002 } else { 0.02 };
        self.loud_for = if voice { self.loud_for + 1 } else { 0 };
        if let Some(turn) = &mut self.turn {
            turn.extend_from_slice(frame);
            self.quiet_for = if voice { 0 } else { self.quiet_for + 1 };
            self.voiced += u32::from(voice);
            return (self.quiet_for >= ENDS).then(|| self.finish()).flatten();
        }
        self.before.push_back(frame.to_vec());
        if self.before.len() > BEFORE {
            self.before.pop_front();
        }
        if self.loud_for >= STARTS {
            self.turn = Some(self.before.drain(..).flatten().collect());
            (self.quiet_for, self.voiced) = (0, self.loud_for);
        }
        None
    }

    /// What was said so far, when the line went or there is no more time. None when it was only a noise.
    pub fn finish(&mut self) -> Option<Turn> {
        let mut sound = self.turn.take()?;
        // Most of the silence that ended it says nothing.
        let spare = (self.quiet_for.saturating_sub(10)) as usize * FRAME;
        sound.truncate(sound.len().saturating_sub(spare));
        let voiced = std::mem::take(&mut self.voiced);
        self.quiet_for = 0;
        // A cough or a knock: under a fifth of a second of voice in all.
        (voiced >= 9).then_some(Turn { sound })
    }

    pub fn speaking(&self) -> bool {
        self.turn.is_some()
    }

    /// How long someone has been talking, in packets with a voice in them.
    pub fn spoken_for(&self) -> u32 {
        if self.turn.is_some() { self.voiced } else { 0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[allow(clippy::cast_possible_truncation)]
    fn tone(packets: usize, loud: f64) -> Vec<Vec<i16>> {
        (0..packets).map(|p| (0..FRAME).map(|i| ((f64::from((p * FRAME + i) as u32) * 0.3).sin() * loud) as i16).collect()).collect()
    }

    fn hear_all(ears: &mut Ears, frames: &[Vec<i16>]) -> Vec<Turn> {
        frames.iter().filter_map(|f| ears.hear(f)).collect()
    }

    #[test]
    fn a_turn_ends_after_a_pause_and_a_breath_does_not_end_it() {
        let mut ears = Ears::default();
        let (quiet, voice) = (tone(50, 30.0), tone(50, 4000.0));
        assert!(hear_all(&mut ears, &quiet).is_empty());
        assert!(hear_all(&mut ears, &voice).is_empty());
        assert!(hear_all(&mut ears, &tone(20, 30.0)).is_empty(), "a breath");
        assert!(hear_all(&mut ears, &voice).is_empty());
        let turns = hear_all(&mut ears, &tone(60, 30.0));
        assert_eq!(turns.len(), 1);
        let packets = turns[0].sound.len() / FRAME;
        assert!((125..=145).contains(&packets), "both parts and a little round them, {packets}");
        assert!(!ears.speaking());
    }

    #[test]
    fn a_knock_and_a_noisy_line_are_no_voice() {
        let mut ears = Ears::default();
        hear_all(&mut ears, &tone(30, 30.0));
        assert!(hear_all(&mut ears, &[tone(5, 8000.0), tone(60, 30.0)].concat()).is_empty());
        // A line that hums all the time: taken for a voice at first at most, and then known.
        let mut ears = Ears::default();
        hear_all(&mut ears, &tone(500, 220.0));
        assert!(!ears.speaking() || ears.quiet > 60.0);
        assert!(hear_all(&mut ears, &tone(200, 2500.0)).is_empty() && ears.speaking(), "a voice is heard over it");
    }
}
