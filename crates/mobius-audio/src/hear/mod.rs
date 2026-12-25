//! Mobius hearing a recording (docs/design/audio-understanding.md): not only its words, but how it sounds. Everything
//! here runs on this computer and gives facts with times, for the agent to reason about and to quote:
//!
//! - [`loudness`]: LUFS, loudness range, peaks, clipping, stereo picture, spectral balance;
//! - [`rhythm`]: tempo, beats, bar, downbeat, drift;
//! - [`harmony`]: key, chords, the loop that repeats;
//! - [`sections`]: where it changes and which parts return;
//! - [`voice`]: speaking time, pauses, pace, pitch and its range, rising or falling phrases, noise; held notes' tuning;
//! - [`picture`]: spectrogram, waveform and spectrum pictures with marked times, for models that read pictures.
//!
//! [`decode`] reads the file, whatever it is.

pub mod decode;
pub mod frames;
pub mod harmony;
pub mod loudness;
pub mod picture;
pub mod rhythm;
pub mod sections;
pub mod speakers;
pub mod voice;

use serde::Serialize;

use crate::wav::Sound;

/// What to listen for: `music`, `voice`, or `auto` (guessed from the sound).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Focus {
    Auto,
    Music,
    Voice,
}

impl Focus {
    #[must_use]
    pub fn of(word: &str) -> Focus {
        match word {
            "music" => Focus::Music,
            "voice" | "speech" => Focus::Voice,
            _ => Focus::Auto,
        }
    }
}

/// Everything heard.
#[derive(Debug, Clone, Serialize)]
pub struct Report {
    /// Where the part heard starts and ends in the file, in seconds, and the whole file's length.
    pub from: f64,
    pub to: f64,
    pub file_seconds: f64,
    pub rate: f64,
    pub channels: usize,
    /// "speech", "music" or "unsure", as heard.
    pub kind: String,
    pub loudness: loudness::Loudness,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stereo: Option<loudness::Stereo>,
    pub balance: loudness::Balance,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rhythm: Option<rhythm::Rhythm>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<harmony::Key>,
    /// The music's tuning against A = 440 Hz, in cents.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tuning_cents: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub chords: Vec<harmony::Chord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chord_loop: Option<(Vec<String>, usize)>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sections: Vec<sections::Section>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub likely_chorus: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub voice: Option<voice::Voice>,
    /// Who spoke when, when the voice print model is set up ([`add_speakers`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speakers: Option<speakers::Speakers>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub melody_tuning: Option<voice::Tuning>,
    /// The notes Basic Pitch hears (start, end, note, loudness), when asked for.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<Vec<(f64, f64, String, f64)>>,
    /// Plain observations a person would notice, each with its time where it has one.
    pub notices: Vec<String>,
}

/// The part of `sound` from `from` to `to` seconds.
#[must_use]
pub fn slice(sound: &Sound, from: f64, to: f64) -> Sound {
    let a = ((from.max(0.0) * sound.rate) as usize).min(sound.left.len());
    let z = ((to * sound.rate) as usize).clamp(a, sound.left.len());
    Sound { rate: sound.rate, left: sound.left[a..z].to_vec(), right: sound.right[a..z].to_vec() }
}

fn shift(v: f64, by: f64) -> f64 {
    ((v + by) * 100.0).round() / 100.0
}

/// Hears `recording` from `from` to `to` seconds (the whole of it when `to` is None).
///
/// # Errors
/// When the part asked for is too short to hear anything in.
pub fn analyze(recording: &decode::Recording, from: f64, to: Option<f64>, focus: Focus, with_notes: bool) -> Result<Report, String> {
    let whole = recording.sound.left.len() as f64 / recording.sound.rate;
    let from = from.clamp(0.0, whole);
    let to = to.unwrap_or(whole).clamp(from, whole);
    if to - from < 0.5 {
        return Err("That part is too short to hear: give at least half a second.".into());
    }
    let sound = slice(&recording.sound, from, to);
    let mono_file = recording.channels == 1;
    let loud = loudness::measure(&sound, mono_file);
    let stereo = (!mono_file).then(|| loudness::stereo(&sound));
    let balance = loudness::balance(&sound);
    let x = frames::mono(&sound);
    let fr = frames::read(&x);
    let rhythm = rhythm::find(&fr);
    let guessed = voice::kind(&fr, rhythm.confidence);
    let music = match focus {
        Focus::Music => true,
        Focus::Voice => false,
        Focus::Auto => guessed != "speech",
    };
    let speech = match focus {
        Focus::Voice => true,
        Focus::Music => false,
        Focus::Auto => guessed != "music",
    };
    let beats: Vec<f64> = if rhythm.bpm.is_some() { rhythm.beats.clone() } else { Vec::new() };
    let key = music.then(|| harmony::key(&fr)).flatten();
    let chords = if music { harmony::chords(&fr, &beats) } else { Vec::new() };
    let chord_loop = harmony::progression(&chords);
    let sections = if music { sections::find(&fr, &beats) } else { Vec::new() };
    let likely_chorus = sections::likely_chorus(&sections);
    let voice = speech.then(|| voice::measure(&fr, &sound));
    let melody_tuning = music.then(|| voice::tuning(&sound, f64::from(fr.tuning_cents))).flatten();
    let notes = if with_notes {
        let heard = crate::transcribe::transcribe(&sound.left, &sound.right, sound.rate)?;
        Some(heard.iter().take(400).map(|h| (shift(h.start, from), shift(h.end, from), voice::note_name(f64::from(h.pitch)), (h.velocity * 100.0).round() / 100.0)).collect())
    } else {
        None
    };
    // Times in the report are the file's, not the part's.
    let mut loud = loud;
    for s in loud.clipped.iter_mut().chain(&mut loud.gaps) {
        s.from = shift(s.from, from);
        s.to = shift(s.to, from);
    }
    loud.loudest_at = loud.loudest_at.map(|t| shift(t, from));
    let rhythm = (music || (rhythm.bpm.is_some() && rhythm.confidence >= 0.35)).then(|| {
        let mut r = rhythm;
        // Beats are many; the agent gets the first 64 and can ask for a part to see more.
        r.beats = r.beats.iter().take(64).map(|&b| shift(b, from)).collect();
        r.first_downbeat = r.first_downbeat.map(|t| shift(t, from));
        r
    });
    let chords: Vec<harmony::Chord> = chords.into_iter().take(160).map(|c| harmony::Chord { from: shift(c.from, from), to: shift(c.to, from), chord: c.chord }).collect();
    let sections: Vec<sections::Section> = sections.into_iter().map(|s| sections::Section { from: shift(s.from, from), to: shift(s.to, from), ..s }).collect();
    let voice = voice.map(|mut v| {
        for p in &mut v.pauses {
            p.from = shift(p.from, from);
            p.to = shift(p.to, from);
        }
        v
    });
    let melody_tuning = melody_tuning.map(|mut t| {
        for o in &mut t.off {
            o.at = shift(o.at, from);
        }
        t
    });
    let mut report = Report {
        from,
        to,
        file_seconds: (whole * 100.0).round() / 100.0,
        rate: recording.sound.rate,
        channels: recording.channels,
        kind: guessed.to_owned(),
        loudness: loud,
        stereo,
        balance,
        rhythm,
        key,
        tuning_cents: music.then_some(f64::from(fr.tuning_cents.round())),
        chords,
        chord_loop,
        sections,
        likely_chorus,
        voice,
        speakers: None,
        melody_tuning,
        notes,
        notices: Vec::new(),
    };
    report.notices = notices(&report, recording.cut);
    Ok(report)
}

/// One part of a piece as measured, to set beside what someone heard in it.
#[derive(Debug, Clone, Serialize)]
pub struct Moment {
    pub from: f64,
    pub to: f64,
    /// Its section's letter (the same letter sounds alike).
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lufs: Option<f64>,
    /// Sides against middle in dB: under about -40 is mono, around -10 is wide.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width_db: Option<f64>,
    /// How the spectrum falls, dB per octave: lower is darker.
    pub tilt_db_per_octave: f64,
}

/// The most moments given.
const MAX_MOMENTS: usize = 12;

/// The parts of the piece `report` found, each measured by itself.
#[must_use]
pub fn moments(report: &Report, recording: &decode::Recording) -> Vec<Moment> {
    let mono = recording.channels == 1;
    // A last part under a second is a tail, not a moment.
    let parts = report.sections.iter().filter(|s| s.to - s.from >= 1.0).take(MAX_MOMENTS);
    parts
        .map(|s| {
            let part = slice(&recording.sound, s.from, s.to);
            Moment {
                from: s.from,
                to: s.to,
                label: s.label.clone(),
                lufs: loudness::measure(&part, mono).integrated_lufs,
                width_db: (!mono).then(|| loudness::stereo(&part).width_db),
                tilt_db_per_octave: loudness::balance(&part).tilt_db_per_octave,
            }
        })
        .collect()
}

/// Adds who spoke when to `report` (the same part of `recording` it heard), with a notice that says how many people
/// talked and for how long each. Music is left alone: singers are not speakers.
pub fn add_speakers(report: &mut Report, recording: &decode::Recording, prints: &speakers::Prints) -> Result<(), String> {
    if report.kind == "music" {
        return Ok(());
    }
    let sound = slice(&recording.sound, report.from, report.to);
    let x = frames::resample(&frames::mono(&sound), frames::RATE, speakers::RATE);
    let heard = speakers::speakers(prints, &x, report.from)?;
    if heard.count > 0 && report.kind == "unsure" {
        // Voices told apart: it is people talking, and its notices are said again as for speech.
        report.kind = "speech".into();
        report.notices = notices(report, recording.cut);
    }
    report.notices.push(speakers_notice(&heard, report.to - report.from > speakers::MAX_SECONDS));
    report.speakers = Some(heard);
    Ok(())
}

fn speakers_notice(s: &speakers::Speakers, cut: bool) -> String {
    let mut line = match s.count {
        0 => "Nobody is heard speaking.".to_owned(),
        1 => format!("One person speaks ({}).", minutes(s.talk_seconds[0])),
        n => {
            let each: Vec<String> = s.talk_seconds.iter().enumerate().map(|(i, t)| format!("speaker {} {}", i + 1, minutes(*t))).collect();
            format!("{n} people speak, in {} turns: {}.", s.turns.len(), each.join(", "))
        }
    };
    if s.overlap_seconds >= 1.0 {
        line.push_str(&format!(" They talk over each other for {}.", minutes(s.overlap_seconds)));
    }
    if cut {
        line.push_str(&format!(" Speakers were told apart in the first {} minutes only.", (speakers::MAX_SECONDS / 60.0) as u32));
    }
    line
}

fn minutes(t: f64) -> String {
    if t < 60.0 { format!("{} s", t.round()) } else { picture::clock(t, false) }
}

/// What a careful listener would point out, in plain words with times.
fn notices(r: &Report, cut: bool) -> Vec<String> {
    let mut out = Vec::new();
    let at = |t: f64| picture::clock(t, false);
    if cut {
        out.push(format!("Only the first {} minutes were heard.", (decode::MAX_SECONDS / 60.0) as u32));
    }
    let l = &r.loudness;
    if let Some(i) = l.integrated_lufs {
        let target = if r.kind == "speech" { "podcasts aim near -16 LUFS (-19 for mono)" } else { "streaming services play songs at about -14 LUFS" };
        out.push(format!("Integrated loudness {i:.1} LUFS ({target}); true peak {:.1} dBTP.", l.true_peak_dbtp));
    } else {
        out.push("It is silent, or nearly.".into());
    }
    if !l.clipped.is_empty() {
        let first: Vec<String> = l.clipped.iter().take(5).map(|s| at(s.from)).collect();
        out.push(format!("Clipping in {} place{} ({} samples), first at {}.", l.clipped.len(), if l.clipped.len() == 1 { "" } else { "s" }, l.clipped_samples, first.join(", ")));
    } else if l.true_peak_dbtp > -1.0 && l.true_peak_dbtp <= 0.5 {
        out.push(format!("True peak {:.1} dBTP: above -1, so it may clip once made into MP3 or AAC.", l.true_peak_dbtp));
    }
    // A voice pauses all the time; its pauses are counted with the voice.
    if !l.gaps.is_empty() && r.kind != "speech" {
        let first: Vec<String> = l.gaps.iter().take(5).map(|s| format!("{} for {:.1} s", at(s.from), s.to - s.from)).collect();
        out.push(format!("Completely silent in the middle, at {}: a stop on purpose, or a dropout.", first.join(", ")));
    }
    if l.crest_db < 8.0 && r.kind != "speech" && l.integrated_lufs.is_some() {
        out.push(format!("Very little dynamics (crest {:.1} dB): it sounds heavily limited or squashed.", l.crest_db));
    }
    if l.dc_offset_percent.abs() >= 0.5 {
        out.push(format!("DC offset of {:.1}% of full scale.", l.dc_offset_percent));
    }
    if let Some(s) = &r.stereo {
        if s.correlation < 0.0 {
            out.push(format!("Channels are out of phase (correlation {:.2}): it loses {:.1} dB in mono.", s.correlation, s.mono_loss_db));
        } else if s.width_db < -40.0 {
            out.push("Both channels are the same: it is mono.".into());
        }
        if s.balance_db.abs() >= 1.5 {
            out.push(format!("{} side louder by {:.1} dB.", if s.balance_db > 0.0 { "Left" } else { "Right" }, s.balance_db.abs()));
        }
    }
    let b = &r.balance;
    if b.tilt_db_per_octave < -8.0 {
        out.push(format!("The tone is dark or dull (spectrum falls {:.1} dB per octave; -4 to -7 is usual).", b.tilt_db_per_octave));
    } else if b.tilt_db_per_octave > -2.5 && r.kind != "speech" {
        out.push(format!("The tone is bright, maybe harsh (spectrum falls only {:.1} dB per octave; -4 to -7 is usual).", b.tilt_db_per_octave));
    }
    // Held notes also stand out of the average spectrum, so only a peak well above its neighbours is called out.
    for (hz, db) in b.peaks.iter().filter(|(_, db)| *db >= 10.0).take(3) {
        let word = match *hz {
            h if h < 250.0 => "boom",
            h if h < 600.0 => "mud or boxiness",
            h if h < 2_000.0 => "honk",
            h if h < 7_000.0 => "harshness",
            _ => "sizzle",
        };
        out.push(format!("A narrow peak near {} Hz stands {db:.0} dB above its neighbours (often heard as {word}, unless it is a held note).", hz.round()));
    }
    if let Some(hz) = b.hum_hz {
        out.push(format!("Mains hum at {hz:.0} Hz and its harmonics (a notch or hum remover takes it out)."));
    }
    if b.top_hz > 0.0 && b.top_hz < 15_000.0 && r.rate >= 32_000.0 && r.kind != "speech" {
        out.push(format!("Little above {:.1} kHz: a low-quality source or a strong low-pass.", b.top_hz / 1000.0));
    }
    if let Some(rh) = &r.rhythm
        && let Some(bpm) = rh.bpm
    {
        let steady = match rh.drift_percent {
            Some(d) if d < 1.0 => ", machine steady",
            Some(d) if d > 4.0 => ", played freely (the tempo moves)",
            _ => "",
        };
        out.push(format!("About {bpm:.0} BPM in {}/4{steady}.", rh.beats_per_bar));
    }
    if let Some(k) = &r.key {
        out.push(if k.confidence < 0.1 { format!("Key {} (or {}; hard to tell).", k.key, k.runner_up) } else { format!("Key {}.", k.key) });
    }
    if let Some((chords, times)) = &r.chord_loop {
        out.push(format!("The chords seem to loop {} ({} times); read from the whole mix, so a best guess.", chords.join(" "), times));
    }
    if !r.sections.is_empty() {
        let shape: Vec<String> = r.sections.iter().map(|s| format!("{} {}", s.label, at(s.from))).collect();
        let chorus = r.likely_chorus.as_ref().map_or(String::new(), |c| format!("; {c} returns most, likely the chorus or hook"));
        out.push(format!("Shape: {}{chorus}.", shape.join(", ")));
    }
    if let Some(t) = &r.melody_tuning
        && !t.off.is_empty()
    {
        let list: Vec<String> = t.off.iter().take(4).map(|o| format!("{} {} by {} cents at {}", o.note, if o.cents < 0.0 { "flat" } else { "sharp" }, o.cents.abs(), at(o.at))).collect();
        out.push(format!("Main voice off pitch: {} (single-voice tracker: clearest on a vocal stem).", list.join("; ")));
    }
    if let Some(v) = &r.voice {
        if let Some(sps) = v.syllables_per_second {
            let pace = if sps < 3.5 { "slow" } else if sps > 6.0 { "fast" } else { "a usual pace" };
            out.push(format!("Speaks {:.0}% of the time at about {sps:.1} syllables a second ({pace}).", v.active_percent));
        }
        if let (Some(range), Some(hz)) = (v.pitch_range_semitones, v.pitch_hz) {
            let word = if range < 4.0 { "flat, close to monotone" } else if range > 10.0 { "very animated" } else { "engaged" };
            out.push(format!("Voice around {hz:.0} Hz, moving {range:.1} semitones ({word})."));
        }
        if v.phrases_rising + v.phrases_falling >= 3 && v.phrases_rising > v.phrases_falling {
            out.push(format!("Most phrases end rising ({} of {}): it can sound questioning or unsure.", v.phrases_rising, v.phrases_rising + v.phrases_falling));
        }
        if let Some(p) = v.longest_pause
            && p >= 3.0
        {
            out.push(format!("Longest pause {p:.1} s."));
        }
        if let Some(snr) = v.signal_to_noise_db
            && snr < 15.0
        {
            out.push(format!("Noisy recording: the voice is only {snr:.0} dB above the background."));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_whole_report_for_a_song_like_sound() {
        // Clicks at 120 BPM over a C G Am F loop.
        let rate = frames::RATE;
        let clicks = rhythm::tests::clicks(120.0, 16.0, 4);
        let hz = |m: f64| 440.0 * 2f64.powf((m - 69.0) / 12.0);
        let mut pad = Vec::new();
        for _ in 0..2 {
            for &(r, minor) in &[(60.0, false), (67.0, false), (69.0, true), (65.0, false)] {
                let third: f64 = if minor { 3.0 } else { 4.0 };
                pad.extend(frames::tests::tone(&[hz(r - 12.0), hz(r), hz(r + third), hz(r + 7.0)], 2.0, rate, 0.3));
            }
        }
        let x: Vec<f32> = clicks.iter().zip(&pad).map(|(a, b)| a + b).collect();
        let rec = decode::Recording { sound: Sound { rate, left: x.clone(), right: x }, channels: 2, cut: false };
        let r = analyze(&rec, 0.0, None, Focus::Music, false).unwrap();
        assert!((r.rhythm.as_ref().unwrap().bpm.unwrap() - 120.0).abs() < 2.0, "{:?}", r.rhythm);
        assert!(r.chords.iter().any(|c| c.chord == "Am"));
        assert!(r.notices.iter().any(|n| n.contains("BPM")), "{:?}", r.notices);
        assert!(r.loudness.gaps.is_empty());
        // The sound drops out from 6 s to 7.5 s: said, with the file's times also when only a part is heard.
        let mut holed = rec.clone();
        for side in [&mut holed.sound.left, &mut holed.sound.right] {
            side[(6.0 * rate) as usize..(7.5 * rate) as usize].fill(0.0);
        }
        let h = analyze(&holed, 4.0, None, Focus::Music, false).unwrap();
        assert_eq!(h.loudness.gaps.len(), 1);
        assert!((h.loudness.gaps[0].from - 6.0).abs() < 0.05 && (h.loudness.gaps[0].to - 7.5).abs() < 0.05, "{:?}", h.loudness.gaps);
        assert!(h.notices.iter().any(|n| n.contains("silent in the middle, at 0:06 for 1.5 s")), "{:?}", h.notices);
        // A part: its times are the file's.
        let part = analyze(&rec, 4.0, Some(12.0), Focus::Music, false).unwrap();
        assert!(part.chords.first().unwrap().from >= 4.0);
        assert!(analyze(&rec, 3.0, Some(3.2), Focus::Auto, false).is_err());
        let json = serde_json::to_value(&r).unwrap();
        assert!(json["loudness"]["integrated_lufs"].is_number());
    }
}
