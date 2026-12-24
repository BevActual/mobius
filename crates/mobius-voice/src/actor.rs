//! ZONOS3-Mini (Zyphra; code MIT, weights Apache-2.0), which performs a line: it shouts, whispers, laughs through its
//! words and sounds sad because the model does, with no effect put on the sound afterwards. The model runs in
//! `mobius-actor` (`actor/main.cpp`), started here and kept running; this turns a line with tags into what to perform.
//!
//! A delivery tag (`[happy]`, `[whispering]`, `[shouting]`, …; `delivery` has them all) holds until the next one,
//! `[normal]` or the end of the line. Each stretch is performed on its own, as a voice can't start whispering halfway
//! through a take. The model has no cough, sigh, gasp or groan of its own, so those tags are left out, never read out.
//!
//! A voice is a `.zonosvoice` file: 192 numbers that describe it (32-bit floats, little-endian), then, when there are
//! 384, the same voice whispering. Whispering from a description of the voice talking keeps too much of its buzz.

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::tags;
use crate::voicebox::Tune;

pub const SAMPLE_RATE: i32 = 44_100;
/// How many numbers describe a voice.
const VOICE: usize = 192;

/// The program and the model's files.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct ActorFiles {
    pub program: String,
    pub backbone: String,
    pub decoder: String,
    pub steer: String,
}

/// A line this short, in words, makes the model run on into words of its own: it learned from sentences. It is given a
/// sentence after it instead, and the sound is cut at the pause between the two.
const SHORT: usize = 2;
const AFTER: &str = "\n\nSeven birds flew over the quiet river.";
/// Frames (15 a second, and nine to finish the last) that hold a short line and the pause: the rest isn't performed.
const SHORT_FRAMES: usize = 45;

/// What the model is asked for: its own controls, and how strongly.
type Controls = &'static [(&'static str, f32)];

/// A stretch of a line.
#[derive(Debug, Clone, PartialEq)]
pub enum Part {
    Say { words: String, controls: Controls, whisper: bool, gain: f32 },
    /// Silence, in seconds.
    Rest(f32),
}

/// How each delivery tag is performed. The strengths are the gentle ones Andrew's samples were made with
/// (docs/design/voice-models.md): twice as strong is an octave higher and less like the voice.
fn delivery(tag: &str) -> Option<Controls> {
    Some(match tag {
        "whispering" | "whisper" | "whispers" | "softly" => WHISPER,
        "happy" | "cheerful" | "joyful" | "warm" | "laughing" => LAUGHING,
        "excited" => &[("mood.arousal", 2.0), ("mood.valence", 2.0), ("expressive.expressive", 3.0)],
        "shouting" | "shout" | "shouts" | "yelling" | "loud" | "loudly" => &[("delivery.loud", 2.0), ("mood.arousal", 2.0)],
        "angry" | "mad" | "annoyed" | "frustrated" => &[("emotions.angry", 2.0)],
        "sad" | "crying" | "sobbing" | "tearful" => &[("emotions.sad", 3.0)],
        "fear" | "scared" | "afraid" | "nervous" | "worried" => &[("emotions.scared", 2.0)],
        "surprised" | "shocked" | "amazed" => &[("mood.arousal", 2.0), ("expressive.expressive", 3.0)],
        "calm" | "calmly" => &[("emotions.serene", 2.0)],
        "dramatic" | "dramatically" | "narration" | "advertisement" => &[("expressive.expressive", 4.0)],
        "sarcastic" | "sarcastically" => &[("delivery.conversational", 2.0), ("expressive.expressive", 2.0)],
        "slow" | "slowly" => &[("delivery.tempo", -1.0)],
        "fast" | "quickly" => &[("delivery.tempo", 1.0)],
        "normal" => &[],
        _ => return None,
    })
}

const WHISPER: Controls = &[("delivery.whisper", 2.5)];
const LAUGHING: Controls = &[("emotions.happy", 2.0), ("delivery.conversational", 2.0), ("expressive.expressive", 3.0)];

/// The sounds it can make, spelled as words it reads.
fn sound(tag: &str) -> Option<&'static str> {
    Some(match tag {
        "laugh" | "laughs" => "Haha,",
        "chuckle" | "chuckles" | "giggle" | "giggles" => "Ha,",
        "shush" | "hush" | "shh" => "Shh,",
        _ => return None,
    })
}

/// The line as stretches to perform and silences.
#[must_use]
pub fn plan(text: &str) -> Vec<Part> {
    let mut out = Vec::new();
    let mut words = String::new();
    let (mut controls, mut gain): (Controls, f32) = (&[], 1.0);
    let flush = |words: &mut String, controls: Controls, gain: f32, out: &mut Vec<Part>| {
        let said = words.split_whitespace().collect::<Vec<_>>().join(" ");
        if said.chars().any(char::is_alphanumeric) {
            out.push(Part::Say { words: said, controls, whisper: controls == WHISPER, gain });
        }
        words.clear();
    };
    let mut rest = text;
    while let Some(open) = rest.find('[') {
        let Some(close) = rest[open..].find(']').map(|c| open + c) else { break };
        words.push_str(&rest[..open]);
        let tag = rest[open + 1..close].trim().to_lowercase();
        let tag = tag.split_whitespace().collect::<Vec<_>>().join(" ");
        rest = &rest[close + 1..];
        let quiet = matches!(tag.as_str(), "quiet" | "quietly");
        if let Some(seconds) = tags::pause(&tag) {
            flush(&mut words, controls, gain, &mut out);
            out.push(Part::Rest(seconds));
        } else if quiet || delivery(&tag).is_some() {
            let next = if quiet { (controls, 0.5) } else { (delivery(&tag).unwrap_or_default(), 1.0) };
            if next != (controls, gain) {
                flush(&mut words, controls, gain, &mut out);
                (controls, gain) = next;
            }
        } else {
            words.push(' ');
            words.push_str(sound(&tag).unwrap_or_default());
            words.push(' ');
        }
    }
    words.push_str(rest);
    flush(&mut words, controls, gain, &mut out);
    out
}

/// A voice, and the same voice whispering when it has one.
#[derive(Debug, Clone, PartialEq)]
struct Described {
    talking: Vec<f32>,
    whispering: Option<Vec<f32>>,
}

fn described(path: &str) -> Result<Described, String> {
    let bytes = std::fs::read(path).map_err(|_| "The voice's file could not be read.".to_owned())?;
    let numbers: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    if bytes.len() % 4 != 0 || !(numbers.len() == VOICE || numbers.len() == 2 * VOICE) || numbers.iter().any(|n| !n.is_finite()) {
        return Err("That file is not a voice Mobius can perform with.".to_owned());
    }
    let (talking, whispering) = numbers.split_at(VOICE);
    Ok(Described { talking: talking.to_vec(), whispering: (!whispering.is_empty()).then(|| whispering.to_vec()) })
}

/// Where the first pause after some speech is well under way: a quarter of a second at under a thirtieth of the
/// loudest moment. 0.12 s of it is kept.
fn first_pause(sound: &[f32]) -> Option<usize> {
    let step = usize::try_from(SAMPLE_RATE).ok()? / 100;
    #[allow(clippy::cast_precision_loss)]
    let loud: Vec<f32> = sound.chunks_exact(step).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / step as f32).sqrt()).collect();
    let quiet = loud.iter().copied().fold(0.0, f32::max) / 30.0;
    let from = loud.iter().position(|l| *l > quiet)?;
    let pause = loud[from..].windows(25).position(|w| w.iter().all(|l| *l <= quiet))?;
    Some((from + pause + 12) * step)
}

/// The program, running with the model loaded. It stops when this is dropped.
pub struct Actor {
    files: ActorFiles,
    child: Child,
    ask: ChildStdin,
    answers: BufReader<ChildStdout>,
    /// Where the program puts each stretch's sound.
    sound: PathBuf,
}

impl Drop for Actor {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.sound);
    }
}

impl Actor {
    /// Starts the program and waits until the model is loaded.
    pub fn load(files: &ActorFiles, threads: usize) -> Result<Self, String> {
        let mut command = Command::new(&files.program);
        command.args([&files.backbone, &files.decoder, &files.steer, &threads.to_string()]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let failed = |_| "The voice's program could not be started.".to_owned();
        let mut child = command.spawn().map_err(failed)?;
        let (Some(ask), Some(answers)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            return Err("The voice's program could not be started.".to_owned());
        };
        let sound = std::env::temp_dir().join(format!("mobius-actor-{}-{}.f32", std::process::id(), child.id()));
        let mut actor = Actor { files: files.clone(), child, ask, answers: BufReader::new(answers), sound };
        actor.answer()?;
        Ok(actor)
    }

    #[must_use]
    pub fn files(&self) -> &ActorFiles {
        &self.files
    }

    fn answer(&mut self) -> Result<Value, String> {
        let mut line = String::new();
        let read = self.answers.read_line(&mut line).unwrap_or(0);
        let answer: Value = serde_json::from_str(&line).unwrap_or_default();
        if read == 0 || answer["ok"] != json!(true) {
            return Err(format!("The voice could not perform that ({}).", answer["error"].as_str().unwrap_or("its program stopped")));
        }
        Ok(answer)
    }

    /// Performs a line with its tags in `voice` (a `.zonosvoice`), at `rate` (Mobius's speed, 0.5-2): the samples.
    pub fn read(&mut self, text: &str, voice: &str, seed: u64, rate: f32, tune: &Tune) -> Result<Vec<f32>, String> {
        let who = described(voice)?;
        let mut out = Vec::new();
        for (n, part) in plan(text).into_iter().enumerate() {
            match part {
                Part::Rest(seconds) => {
                    #[allow(clippy::cast_sign_loss, clippy::cast_possible_truncation, clippy::cast_precision_loss)]
                    out.extend(std::iter::repeat_n(0.0, (seconds / rate.max(0.5) * SAMPLE_RATE as f32) as usize));
                }
                Part::Say { words, controls, whisper, gain } => {
                    let speaker = who.whispering.as_ref().filter(|_| whisper).unwrap_or(&who.talking);
                    let said = self.perform(&words, speaker, controls, seed.wrapping_add(n as u64))?;
                    out.extend(tags::loudness(&tags::stretch(&said, rate, SAMPLE_RATE), gain));
                }
            }
        }
        if !out.iter().any(|s| *s != 0.0) {
            return Err("There is nothing to read.".to_owned());
        }
        Ok(tune.shape(&out, SAMPLE_RATE))
    }

    fn perform(&mut self, words: &str, speaker: &[f32], controls: Controls, seed: u64) -> Result<Vec<f32>, String> {
        if words.split_whitespace().count() <= SHORT {
            let more = format!("{words}{AFTER}");
            // Slow or strong deliveries can take longer than usual to reach the pause.
            for frames in [Some(SHORT_FRAMES), None] {
                let sound = self.take(&more, speaker, controls, seed, frames)?;
                if let Some(end) = first_pause(&sound) {
                    return Ok(sound[..end].to_vec());
                }
            }
        }
        self.take(words, speaker, controls, seed, None)
    }

    fn take(&mut self, words: &str, speaker: &[f32], controls: Controls, seed: u64, frames: Option<usize>) -> Result<Vec<f32>, String> {
        let controls: serde_json::Map<String, Value> = controls.iter().map(|(id, dose)| ((*id).to_owned(), json!(dose))).collect();
        let out = self.sound.to_str().ok_or("The voice could not write the sound.")?;
        // The model's seeds are 32 bits.
        let mut ask = json!({ "text": words, "speaker": speaker, "controls": controls, "seed": seed & 0xffff_ffff, "out": out });
        if let Some(frames) = frames {
            ask["most"] = json!(frames);
        }
        writeln!(self.ask, "{ask}").and_then(|()| self.ask.flush()).map_err(|_| "The voice's program stopped.".to_owned())?;
        self.answer()?;
        let bytes = std::fs::read(&self.sound).map_err(|_| "The voice could not write the sound.".to_owned())?;
        Ok(bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn say(words: &str, tag: &str) -> Part {
        let controls = delivery(tag).unwrap_or_default();
        Part::Say { words: words.into(), controls, whisper: controls == WHISPER, gain: 1.0 }
    }

    #[test]
    fn a_delivery_holds_until_the_next_one() {
        assert_eq!(
            plan("It's late. [whispering] Don't wake them. [normal] Anyway, [excited] we won!"),
            [say("It's late.", "normal"), say("Don't wake them.", "whispering"), say("Anyway,", "normal"), say("we won!", "excited")]
        );
        assert_eq!(plan("[sad] [crying] It's empty now."), [say("It's empty now.", "sad")], "two words for one delivery are one stretch");
    }

    #[test]
    fn a_laugh_is_said_and_a_sound_it_cannot_make_is_left_out() {
        assert_eq!(plan("[laugh] You wore slippers? [cough] Well. [pause]"), [say("Haha, You wore slippers? Well.", "normal"), Part::Rest(0.5)]);
        assert_eq!(plan("[sigh]"), []);
        assert_eq!(plan("Hi [ unfinished"), [say("Hi [ unfinished", "normal")]);
    }

    #[test]
    fn every_tag_nano_knows_is_performed_or_left_out_on_purpose() {
        let left_out = ["clear throat", "sigh", "cough", "groan", "sniff", "gasp"];
        for tag in tags::NANO {
            assert_eq!(delivery(tag).is_none() && sound(tag).is_none(), left_out.contains(&tag), "{tag}");
        }
    }

    #[test]
    fn a_short_line_ends_at_its_pause() {
        let rate = 44_100;
        let part = |seconds: f32, level: f32| (0..(seconds * rate as f32) as usize).map(move |i| if i % 2 == 0 { level } else { -level });
        let line: Vec<f32> = part(0.2, 0.0).chain(part(0.3, 0.5)).chain(part(0.1, 0.0)).chain(part(0.3, 0.5)).chain(part(0.4, 0.001)).chain(part(1.0, 0.5)).collect();
        let end = first_pause(&line).map_or(0.0, |end| end as f32 / rate as f32);
        assert!((end - 1.02).abs() < 0.03, "{end}: past the short gap between two words, and 0.12 s into the pause");
        assert_eq!(first_pause(&line[..rate / 2]), None);
    }

    #[test]
    fn a_voice_file_is_one_or_two_descriptions() {
        let path = std::env::temp_dir().join(format!("mobius-zonosvoice-{}", std::process::id()));
        let read = |count: usize| {
            let bytes: Vec<u8> = (0..count).flat_map(|n| if n < VOICE { 1f32 } else { 2f32 }.to_le_bytes()).collect();
            std::fs::write(&path, bytes).ok();
            described(&path.to_string_lossy())
        };
        assert_eq!(read(VOICE), Ok(Described { talking: vec![1.0; VOICE], whispering: None }));
        assert_eq!(read(2 * VOICE), Ok(Described { talking: vec![1.0; VOICE], whispering: Some(vec![2.0; VOICE]) }));
        assert!(read(100).is_err());
        std::fs::remove_file(&path).ok();
    }
}
