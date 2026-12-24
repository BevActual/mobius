//! MP4 films through Windows' own encoders (Media Foundation's H.264 and AAC), so Mobius ships no codec of its own and
//! owes no licence fee: Windows is licensed for them (docs/design/mp4-export.md). The window draws each frame and mixes
//! the sound; it hands them over in order, and a writer on a thread of its own encodes them into the file.
//!
//! A frame is the picture as a JPEG of the film's size: whole pixels are 8 MB at 1080p, and took a third of a second each
//! to come over from the window. Sound is
//! interleaved 16-bit PCM at the film's rate and channel count. Times are in microseconds from the film's start.
//!
//! Or the window encodes the picture itself (WebCodecs' H.264, on the GPU) and hands over each frame already
//! compressed, as Annex B (`Shape::coded`). The writer then only puts
//! those frames in the file, taking the H.264 settings (SPS and PPS) from the first key frame, and still encodes the
//! sound.
#![cfg_attr(not(windows), allow(dead_code))]
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, SyncSender, channel, sync_channel};
use std::sync::{Mutex, OnceLock};
use std::thread::JoinHandle;

/// What a film is made with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Shape {
    pub width: u32,
    pub height: u32,
    /// Frames per second.
    pub fps: u32,
    /// Sound: samples per second (44100 or 48000), and channels (1 or 2). No sound when `channels` is 0.
    pub sample_rate: u32,
    pub channels: u32,
    /// The picture comes already encoded as H.264 (Annex B), not as JPEGs.
    pub coded: bool,
}

impl Shape {
    /// Checks what the window asked for: the sizes encoders take (even, up to 4K), a frame rate films use, and the
    /// rates and channel counts Windows' AAC encoder takes.
    pub fn checked(self) -> Result<Self, String> {
        let even = |v: u32| v >= 16 && v <= 4096 && v % 2 == 0;
        if !even(self.width) || !even(self.height) {
            return Err("A film's size must be even numbers from 16 to 4096.".into());
        }
        if !(1..=120).contains(&self.fps) {
            return Err("A film's frame rate must be 1 to 120 frames a second.".into());
        }
        if self.channels > 2 || (self.channels > 0 && !matches!(self.sample_rate, 44100 | 48000)) {
            return Err("A film's sound must be mono or stereo, at 44100 or 48000 samples a second.".into());
        }
        Ok(self)
    }

    fn frame_bytes(&self) -> usize {
        self.width as usize * self.height as usize * 4
    }
}

enum Part {
    Video { at_us: i64, jpeg: Vec<u8> },
    Coded { at_us: i64, key: bool, h264: Vec<u8> },
    Audio { at_us: i64, pcm: Vec<u8> },
    Finish(Sender<Result<(), String>>),
}

struct Job {
    parts: SyncSender<Part>,
    thread: Option<JoinHandle<()>>,
    path: PathBuf,
    shape: Shape,
    /// Whatever went wrong on the writer's thread, kept for the next call.
    failed: std::sync::Arc<Mutex<Option<String>>>,
}

/// The films being made now, by id.
fn jobs() -> &'static Mutex<HashMap<u64, Job>> {
    static JOBS: OnceLock<Mutex<HashMap<u64, Job>>> = OnceLock::new();
    JOBS.get_or_init(Mutex::default)
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// At most this many films at once: each holds an encoder.
const MOST_JOBS: usize = 4;
/// Parts waiting for the encoder: the window waits when it is this far ahead, so memory stays bounded.
const QUEUE: usize = 8;

/// Starts a film at `path` (written there as it is made; removed if it is cancelled or fails). Returns its id.
pub fn open(path: &Path, shape: Shape) -> Result<u64, String> {
    let shape = shape.checked()?;
    let mut all = lock(jobs());
    if all.len() >= MOST_JOBS {
        return Err("Too many films are being made at once.".into());
    }
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let id = NEXT.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let (parts, rx) = sync_channel::<Part>(QUEUE);
    let (ready_tx, ready_rx) = channel::<Result<(), String>>();
    let failed = std::sync::Arc::new(Mutex::new(None));
    let (file, fail) = (path.to_path_buf(), failed.clone());
    let thread = std::thread::Builder::new()
        .name("mobius-mp4".into())
        .spawn(move || encode(&file, shape, rx, ready_tx, fail))
        .map_err(|e| e.to_string())?;
    ready_rx.recv().map_err(|_| "Windows' encoder did not start.".to_owned())??;
    all.insert(id, Job { parts, thread: Some(thread), path: path.to_path_buf(), shape, failed });
    Ok(id)
}

/// Starts a film in a file of the shell's own, in the system's temporary folder: the window never names a path.
pub fn open_in_temp(shape: Shape) -> Result<u64, String> {
    static MADE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = MADE.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let path = std::env::temp_dir().join(format!("mobius-film-{}-{n}.mp4", std::process::id()));
    open(&path, shape)
}

fn send(id: u64, part: Part) -> Result<(), String> {
    let (parts, failed) = {
        let all = lock(jobs());
        let job = all.get(&id).ok_or("That film is not being made.")?;
        (job.parts.clone(), job.failed.clone())
    };
    if let Some(why) = lock(&failed).clone() {
        return Err(why);
    }
    // Blocks while the encoder is QUEUE parts behind: the window's next part waits.
    parts.send(part).map_err(|_| lock(&failed).clone().unwrap_or_else(|| "The encoder stopped.".into()))
}

/// The next frame, a JPEG of the film's size, at `at_us` microseconds into the film.
pub fn video(id: u64, at_us: i64, jpeg: Vec<u8>) -> Result<(), String> {
    let want = lock(jobs()).get(&id).map(|j| j.shape.frame_bytes()).ok_or("That film is not being made.")?;
    if jpeg.is_empty() || jpeg.len() > want || at_us < 0 {
        return Err("A frame for this film is a JPEG of its size.".into());
    }
    send(id, Part::Video { at_us, jpeg })
}

/// The next frame, already encoded as H.264 (Annex B), at `at_us` microseconds into the film. The first must be a
/// key frame carrying the SPS and PPS, as WebCodecs' first chunk does.
pub fn coded(id: u64, at_us: i64, key: bool, h264: Vec<u8>) -> Result<(), String> {
    let coded = lock(jobs()).get(&id).map(|j| j.shape.coded).ok_or("That film is not being made.")?;
    if !coded {
        return Err("This film takes its frames as pictures, not encoded.".into());
    }
    if h264.is_empty() || h264.len() > MOST_CODED || at_us < 0 {
        return Err("An encoded frame is 1 byte to 16 MB.".into());
    }
    send(id, Part::Coded { at_us, key, h264 })
}

/// The largest encoded frame taken (a 4K key frame at a high rate is a few MB).
const MOST_CODED: usize = 16 * 1024 * 1024;

/// The SPS and PPS of an H.264 key frame (Annex B), each with a 4-byte start code, as Media Foundation's
/// `MF_MT_MPEG_SEQUENCE_HEADER` takes them. `None` when the frame has neither.
pub(crate) fn sequence_header(annex_b: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let (mut sps, mut pps) = (false, false);
    for nal in nal_units(annex_b) {
        match nal.first().map(|b| b & 0x1f) {
            Some(7) => sps = true,
            Some(8) => pps = true,
            _ => continue,
        }
        out.extend_from_slice(&[0, 0, 0, 1]);
        out.extend_from_slice(nal);
    }
    (sps && pps).then_some(out)
}

/// The NAL units of an Annex B stream, without their start codes (`00 00 01` or `00 00 00 01`).
fn nal_units(data: &[u8]) -> Vec<&[u8]> {
    let mut starts = Vec::new();
    let mut i = 0;
    while i + 3 <= data.len() {
        if data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 {
            starts.push(i + 3);
            i += 3;
        } else {
            i += 1;
        }
    }
    starts
        .iter()
        .enumerate()
        .map(|(n, &from)| {
            let mut to = starts.get(n + 1).map_or(data.len(), |&next| next - 3);
            // A 4-byte start code's extra zero belongs to it, not to the unit before.
            while to > from && data[to - 1] == 0 && starts.get(n + 1).is_some() {
                to -= 1;
            }
            &data[from..to]
        })
        .filter(|nal| !nal.is_empty())
        .collect()
}

/// More sound, starting `at_us` microseconds into the film.
pub fn audio(id: u64, at_us: i64, pcm: Vec<u8>) -> Result<(), String> {
    let channels = lock(jobs()).get(&id).map(|j| j.shape.channels).ok_or("That film is not being made.")?;
    if channels == 0 || pcm.is_empty() || pcm.len() % (2 * channels as usize) != 0 || at_us < 0 {
        return Err("Sound for this film is whole 16-bit samples for each channel.".into());
    }
    send(id, Part::Audio { at_us, pcm })
}

/// Finishes the film and closes its file. Returns where it is.
pub fn finish(id: u64) -> Result<PathBuf, String> {
    let (done_tx, done_rx) = channel();
    if let Err(why) = send(id, Part::Finish(done_tx)) {
        cancel(id);
        return Err(why);
    }
    let result = done_rx.recv().unwrap_or_else(|_| Err("The encoder stopped.".into()));
    let job = lock(jobs()).remove(&id);
    let path = job.as_ref().map(|j| j.path.clone()).unwrap_or_default();
    if let Some(mut job) = job {
        drop(job.parts);
        if let Some(t) = job.thread.take() {
            let _ = t.join();
        }
    }
    match result {
        Ok(()) => Ok(path),
        Err(why) => {
            let _ = std::fs::remove_file(&path);
            Err(why)
        }
    }
}

/// Stops making the film and removes what was written.
pub fn cancel(id: u64) {
    let job = lock(jobs()).remove(&id);
    if let Some(mut job) = job {
        drop(job.parts);
        if let Some(t) = job.thread.take() {
            let _ = t.join();
        }
        let _ = std::fs::remove_file(&job.path);
    }
}

/// A frame's picture as Windows' RGB32 (BGRA, top row first).
fn picture(jpeg: &[u8], shape: Shape) -> Result<Vec<u8>, String> {
    use zune_jpeg::zune_core::{colorspace::ColorSpace, options::DecoderOptions};
    let options = DecoderOptions::default().set_max_width(shape.width as usize).set_max_height(shape.height as usize).jpeg_set_out_colorspace(ColorSpace::BGRA);
    let pixels = zune_jpeg::JpegDecoder::new_with_options(jpeg, options).decode().map_err(|e| format!("A frame's picture could not be read ({e})."))?;
    if pixels.len() != shape.frame_bytes() {
        return Err("A frame must be a color picture of the film's size.".into());
    }
    Ok(pixels)
}

#[cfg(windows)]
fn encode(path: &Path, shape: Shape, parts: Receiver<Part>, ready: Sender<Result<(), String>>, failed: std::sync::Arc<Mutex<Option<String>>>) {
    // A film of encoded frames is opened at its first key frame, which carries the H.264 settings the file needs;
    // sound that comes before it waits.
    let mut writer = if shape.coded {
        let _ = ready.send(Ok(()));
        None
    } else {
        match win::Writer::open(path, shape, None) {
            Ok(w) => {
                let _ = ready.send(Ok(()));
                Some(w)
            }
            Err(why) => {
                let _ = ready.send(Err(why));
                return;
            }
        }
    };
    let mut early_sound: Vec<(i64, i64, Vec<u8>)> = Vec::new();
    let mut last_frame: Option<i64> = None;
    let mut sound_until: i64 = 0;
    for part in parts {
        if writer.is_none() {
            match part {
                Part::Coded { key: true, ref h264, .. } => {
                    let opened = sequence_header(h264)
                        .ok_or_else(|| "The first encoded frame has no H.264 settings (SPS and PPS); encode as Annex B.".to_owned())
                        .and_then(|header| win::Writer::open(path, shape, Some(&header)));
                    match opened {
                        Ok(w) => writer = Some(w),
                        Err(why) => {
                            *lock(&failed) = Some(why);
                            return;
                        }
                    }
                }
                Part::Coded { .. } => {
                    *lock(&failed) = Some("A film's first encoded frame must be a key frame.".into());
                    return;
                }
                Part::Audio { at_us, pcm } => {
                    let samples = (pcm.len() / (2 * shape.channels as usize)) as i64;
                    let at = at_us.max(sound_until);
                    sound_until = at + samples * 1_000_000 / i64::from(shape.sample_rate);
                    early_sound.push((at, samples, pcm));
                    continue;
                }
                Part::Finish(done) => {
                    let _ = done.send(Err("The film has no frames.".into()));
                    return;
                }
                Part::Video { .. } => {
                    *lock(&failed) = Some("This film takes encoded frames.".into());
                    return;
                }
            }
        }
        let Some(writer) = writer.as_ref() else { return };
        for (at, samples, pcm) in early_sound.drain(..) {
            if let Err(why) = writer.audio(at, samples, &pcm) {
                *lock(&failed) = Some(why);
                return;
            }
        }
        let step = match part {
            Part::Coded { at_us, key, h264 } => {
                if last_frame.is_some_and(|t| at_us <= t) {
                    Err("Frames must come in order.".to_owned())
                } else {
                    last_frame = Some(at_us);
                    writer.coded(at_us, key, &h264)
                }
            }
            Part::Video { at_us, jpeg } => {
                // Frames go in order; one that would go back in time is a mistake in the window, not a film.
                if last_frame.is_some_and(|t| at_us <= t) {
                    Err("Frames must come in order.".to_owned())
                } else {
                    last_frame = Some(at_us);
                    picture(&jpeg, shape).and_then(|bgra| writer.video(at_us, &bgra))
                }
            }
            Part::Audio { at_us, pcm } => {
                let samples = (pcm.len() / (2 * shape.channels as usize)) as i64;
                let at = at_us.max(sound_until);
                sound_until = at + samples * 1_000_000 / i64::from(shape.sample_rate);
                writer.audio(at, samples, &pcm)
            }
            Part::Finish(done) => {
                let _ = done.send(writer.finish());
                return;
            }
        };
        if let Err(why) = step {
            *lock(&failed) = Some(why);
            return;
        }
    }
    // The window went away without finishing: the half-made file is removed by `cancel`.
}

#[cfg(not(windows))]
fn encode(_path: &Path, _shape: Shape, _parts: Receiver<Part>, ready: Sender<Result<(), String>>, _failed: std::sync::Arc<Mutex<Option<String>>>) {
    let _ = ready.send(Err("MP4 through the system's encoders is on Windows for now.".into()));
}

#[cfg(windows)]
mod win {
    use super::Shape;
    use std::path::Path;
    use windows::Win32::Media::MediaFoundation::*;
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize};
    use windows::core::HSTRING;

    fn say(what: &str) -> impl Fn(windows::core::Error) -> String + '_ {
        move |e| format!("{what} ({e})")
    }

    pub struct Writer {
        sink: IMFSinkWriter,
        video: u32,
        audio: Option<u32>,
        frame_us: i64,
        width: u32,
        height: u32,
        sample_rate: u32,
        /// Last, so it is dropped after the writer: Media Foundation and COM stop once the writer is released.
        _started: Started,
    }

    /// This thread's COM and Media Foundation, stopped when dropped.
    struct Started;

    impl Drop for Started {
        fn drop(&mut self) {
            // SAFETY: undoes the MFStartup and CoInitializeEx that made this value, on the same thread.
            unsafe {
                let _ = MFShutdown();
                CoUninitialize();
            }
        }
    }

    impl Writer {
        /// With `coded`, the frames come already encoded and `coded` is their SPS and PPS: the picture is only put
        /// in the file, not encoded again.
        pub fn open(path: &Path, shape: Shape, coded: Option<&[u8]>) -> Result<Self, String> {
            // SAFETY: Media Foundation's calls, on this thread only (COM is started for it here and stopped in Drop);
            // every pointer passed is to a live local or a buffer Media Foundation gave us.
            unsafe {
                CoInitializeEx(None, COINIT_MULTITHREADED).ok().map_err(say("Windows' media system did not start"))?;
                if let Err(e) = MFStartup(MF_VERSION, MFSTARTUP_FULL) {
                    CoUninitialize();
                    return Err(say("Windows' media system did not start")(e));
                }
                let started = Started;
                let mut attributes: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut attributes, 3).map_err(say("Windows' encoder did not start"))?;
                let attributes = attributes.ok_or("Windows' encoder did not start")?;
                // The graphics card's encoder when there is one: much faster, and the same H.264.
                attributes.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1).map_err(say("Windows' encoder did not start"))?;
                // Without this the sink writer holds back a stream that gets ahead of the other until the other
                // catches up: a film's frames come before its sound, so WriteSample for a frame waited for sound that
                // only comes after the last frame, and the film never finished. The window's queue (QUEUE) already
                // bounds what waits here; encoded frames are small.
                attributes.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1).map_err(say("Windows' encoder did not start"))?;
                attributes.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4).map_err(say("Windows' encoder did not start"))?;
                let sink = MFCreateSinkWriterFromURL(&HSTRING::from(path.as_os_str()), None::<&IMFByteStream>, &attributes).map_err(say("The film's file could not be made"))?;

                let size = (u64::from(shape.width) << 32) | u64::from(shape.height);
                let rate = (u64::from(shape.fps) << 32) | 1;
                let out = MFCreateMediaType().map_err(say("Windows' encoder did not start"))?;
                out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(say("H.264"))?;
                out.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264).map_err(say("H.264"))?;
                // About 0.15 bits a pixel each frame: 1080p at 30 frames is about 9 Mbit/s, as phones record.
                let bitrate = (u64::from(shape.width) * u64::from(shape.height) * u64::from(shape.fps) * 3 / 20).clamp(1_000_000, 60_000_000);
                out.SetUINT32(&MF_MT_AVG_BITRATE, u32::try_from(bitrate).unwrap_or(60_000_000)).map_err(say("H.264"))?;
                out.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(say("H.264"))?;
                out.SetUINT64(&MF_MT_FRAME_SIZE, size).map_err(say("H.264"))?;
                out.SetUINT64(&MF_MT_FRAME_RATE, rate).map_err(say("H.264"))?;
                out.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1 << 32) | 1).map_err(say("H.264"))?;
                if let Some(header) = coded {
                    out.SetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, header).map_err(say("H.264"))?;
                }
                let video = sink.AddStream(&out).map_err(say("Windows has no H.264 encoder here (a Windows N edition needs the Media Feature Pack)"))?;
                if coded.is_some() {
                    // The same type in as out: the sink writer puts the frames in the file as they are.
                    sink.SetInputMediaType(video, &out, None::<&IMFAttributes>).map_err(say("Windows does not take these H.264 frames"))?;
                } else {
                    let input = MFCreateMediaType().map_err(say("H.264"))?;
                    input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(say("H.264"))?;
                    input.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(say("H.264"))?;
                    input.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(say("H.264"))?;
                    input.SetUINT64(&MF_MT_FRAME_SIZE, size).map_err(say("H.264"))?;
                    input.SetUINT64(&MF_MT_FRAME_RATE, rate).map_err(say("H.264"))?;
                    input.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1 << 32) | 1).map_err(say("H.264"))?;
                    // A positive stride: the top row first, as the window gives it.
                    input.SetUINT32(&MF_MT_DEFAULT_STRIDE, shape.width * 4).map_err(say("H.264"))?;
                    sink.SetInputMediaType(video, &input, None::<&IMFAttributes>).map_err(say("Windows' H.264 encoder does not take this picture"))?;
                }

                let audio = if shape.channels > 0 {
                    let out = MFCreateMediaType().map_err(say("AAC"))?;
                    out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).map_err(say("AAC"))?;
                    out.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC).map_err(say("AAC"))?;
                    out.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).map_err(say("AAC"))?;
                    out.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, shape.sample_rate).map_err(say("AAC"))?;
                    out.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, shape.channels).map_err(say("AAC"))?;
                    // 192 kbit/s stereo (96 mono), among the rates Windows' AAC encoder takes.
                    out.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, if shape.channels == 2 { 24000 } else { 12000 }).map_err(say("AAC"))?;
                    let stream = sink.AddStream(&out).map_err(say("Windows has no AAC encoder here"))?;
                    let input = MFCreateMediaType().map_err(say("AAC"))?;
                    input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).map_err(say("AAC"))?;
                    input.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM).map_err(say("AAC"))?;
                    input.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).map_err(say("AAC"))?;
                    input.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, shape.sample_rate).map_err(say("AAC"))?;
                    input.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, shape.channels).map_err(say("AAC"))?;
                    input.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, shape.channels * 2).map_err(say("AAC"))?;
                    input.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, shape.sample_rate * shape.channels * 2).map_err(say("AAC"))?;
                    sink.SetInputMediaType(stream, &input, None::<&IMFAttributes>).map_err(say("Windows' AAC encoder does not take this sound"))?;
                    Some(stream)
                } else {
                    None
                };
                sink.BeginWriting().map_err(say("Windows' encoder did not start"))?;
                Ok(Self { sink, video, audio, frame_us: 1_000_000 / i64::from(shape.fps), width: shape.width, height: shape.height, sample_rate: shape.sample_rate, _started: started })
            }
        }

        fn sample(bytes: &[u8], at_us: i64, length_us: i64) -> Result<IMFSample, String> {
            let len = u32::try_from(bytes.len()).map_err(|_| "That part of the film is too big.".to_owned())?;
            // SAFETY: the buffer is `len` bytes long while locked, and `bytes` is `len` bytes; it is unlocked after.
            unsafe {
                let buffer = MFCreateMemoryBuffer(len).map_err(say("Out of memory for the film"))?;
                let mut data: *mut u8 = std::ptr::null_mut();
                buffer.Lock(&mut data, None, None).map_err(say("Out of memory for the film"))?;
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), data, bytes.len());
                buffer.Unlock().map_err(say("Out of memory for the film"))?;
                buffer.SetCurrentLength(len).map_err(say("Out of memory for the film"))?;
                let sample = MFCreateSample().map_err(say("Out of memory for the film"))?;
                sample.AddBuffer(&buffer).map_err(say("Out of memory for the film"))?;
                // Media Foundation counts in 100 ns.
                sample.SetSampleTime(at_us * 10).map_err(say("The film's timing"))?;
                sample.SetSampleDuration(length_us * 10).map_err(say("The film's timing"))?;
                Ok(sample)
            }
        }

        pub fn video(&self, at_us: i64, bgra: &[u8]) -> Result<(), String> {
            debug_assert_eq!(bgra.len(), self.width as usize * self.height as usize * 4);
            let sample = Self::sample(bgra, at_us, self.frame_us)?;
            // SAFETY: a sample we made, to the stream we added.
            unsafe { self.sink.WriteSample(self.video, &sample) }.map_err(say("Windows' H.264 encoder stopped"))
        }

        pub fn coded(&self, at_us: i64, key: bool, h264: &[u8]) -> Result<(), String> {
            let sample = Self::sample(h264, at_us, self.frame_us)?;
            // SAFETY: a sample we made, to the stream we added.
            unsafe {
                if key {
                    sample.SetUINT32(&MFSampleExtension_CleanPoint, 1).map_err(say("H.264"))?;
                }
                self.sink.WriteSample(self.video, &sample)
            }
            .map_err(say("The film's H.264 frames could not be written"))
        }

        pub fn audio(&self, at_us: i64, samples: i64, pcm: &[u8]) -> Result<(), String> {
            let Some(stream) = self.audio else { return Ok(()) };
            let sample = Self::sample(pcm, at_us, samples * 1_000_000 / i64::from(self.sample_rate))?;
            // SAFETY: as for video.
            unsafe { self.sink.WriteSample(stream, &sample) }.map_err(say("Windows' AAC encoder stopped"))
        }

        pub fn finish(&self) -> Result<(), String> {
            // SAFETY: the writer we began; finalizing writes the MP4's index and closes the file.
            unsafe { self.sink.Finalize() }.map_err(say("The film could not be finished"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_h264_settings_come_from_the_first_key_frame() {
        // An access unit as WebCodecs gives it: delimiter, SPS, PPS (with 3- and 4-byte start codes), then a slice.
        let frame = [0, 0, 0, 1, 0x09, 0xf0, 0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80, 0, 0, 0, 1, 0x65, 0x88, 0x84];
        assert_eq!(sequence_header(&frame).unwrap(), vec![0, 0, 0, 1, 0x67, 0x64, 0x00, 0x28, 0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80]);
        assert!(sequence_header(&[0, 0, 1, 0x41, 0x9a]).is_none(), "a frame without SPS and PPS");
        assert!(sequence_header(&[0, 0, 0, 1, 0x67, 0x64]).is_none(), "an SPS alone isn't enough");
    }

    #[test]
    fn a_film_shape_must_be_one_the_encoders_take() {
        let ok = Shape { width: 1920, height: 1080, fps: 30, sample_rate: 48000, channels: 2, coded: false };
        assert_eq!(ok.checked(), Ok(ok));
        assert!(Shape { width: 1921, ..ok }.checked().is_err(), "odd width");
        assert!(Shape { width: 8192, ..ok }.checked().is_err(), "bigger than 4K");
        assert!(Shape { fps: 0, ..ok }.checked().is_err());
        assert!(Shape { sample_rate: 22050, ..ok }.checked().is_err());
        assert!(Shape { channels: 6, ..ok }.checked().is_err());
        assert!(Shape { sample_rate: 0, channels: 0, ..ok }.checked().is_ok(), "no sound at all is fine");
    }

    #[test]
    fn a_frame_is_read_in_the_order_windows_takes_and_must_be_the_films_size() {
        use base64::Engine as _;
        // 32 × 16, red on the left and blue on the right.
        let jpeg = base64::engine::general_purpose::STANDARD.decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAQACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAQF/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABYBAQEBAAAAAAAAAAAAAAAAAAcEBv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AMMBC2CUAgDx/9k=").unwrap();
        let shape = Shape { width: 32, height: 16, fps: 30, sample_rate: 0, channels: 0, coded: false };
        let bgra = picture(&jpeg, shape).unwrap();
        assert_eq!(bgra.len(), 32 * 16 * 4);
        let (left, right) = (&bgra[..4], &bgra[31 * 4..32 * 4]);
        assert!(left[2] > 180 && left[0] < 70, "red, last of the three: {left:?}");
        assert!(right[0] > 200 && right[2] < 50, "blue, first of the three: {right:?}");
        assert!(picture(&jpeg, Shape { width: 16, ..shape }).is_err(), "bigger than the film");
        assert!(picture(&jpeg, Shape { width: 64, ..shape }).is_err(), "smaller than the film");
        assert!(picture(b"not a picture", shape).is_err());
    }

    #[cfg(not(windows))]
    #[test]
    fn elsewhere_a_film_says_it_needs_windows_for_now() {
        let dir = std::env::temp_dir().join(format!("mobius-mp4-{}", std::process::id()));
        let err = open(&dir.join("film.mp4"), Shape { width: 64, height: 64, fps: 30, sample_rate: 48000, channels: 2, coded: false }).unwrap_err();
        assert!(err.contains("Windows"), "{err}");
    }
}
