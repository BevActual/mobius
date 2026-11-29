//! The audio block shared between the engine and a plug-in's host process: one file, mapped by both.
//!
//! The engine writes a block of input and its events, then bumps `seq_in`. The host sees the new number, processes,
//! writes the output and sets `seq_out` to the same number. Only the two counters are atomics; everything else is
//! written by one side while the other waits on a counter, so the release store of a counter publishes the data
//! written before it.
//!
//! Layout, little-endian, every field four-byte aligned:
//!
//! | offset | field |
//! | --- | --- |
//! | 0 | magic `MBPL` |
//! | 4 | layout version |
//! | 8 | most frames in a block |
//! | 12 | channels |
//! | 16 | `seq_in` (atomic, engine) |
//! | 20 | `seq_out` (atomic, host) |
//! | 24 | frames in this block |
//! | 28 | events in this block |
//! | 64 | input, then output: `channels × max_frames` f32 each, channel after channel |
//! | then | events: [`MAX_EVENTS`] × 24 bytes |
#![allow(unsafe_code)]

use memmap2::MmapMut;
use std::fs::OpenOptions;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};

const MAGIC: u32 = u32::from_le_bytes(*b"MBPL");
const VERSION: u32 = 1;
const HEADER: usize = 64;
const SEQ_IN: usize = 16;
const SEQ_OUT: usize = 20;
const FRAMES: usize = 24;
const EVENTS: usize = 28;
const EVENT_SIZE: usize = 24;
/// The most events one block carries; more are dropped (and counted by the caller).
pub const MAX_EVENTS: usize = 512;
/// Every plug-in is hosted in stereo for now: a mono plug-in gets the left channel, a mono output is copied to both.
pub const CHANNELS: usize = 2;

/// One timed event in a block, the same three kinds our own devices receive.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Event {
    NoteOn { time: u32, channel: u16, key: u16, velocity: f64 },
    NoteOff { time: u32, channel: u16, key: u16, velocity: f64 },
    /// A parameter set to a plain value (in the plug-in's own range, as its parameter list gives it).
    Param { time: u32, id: u32, value: f64 },
}

impl Event {
    pub fn time(&self) -> u32 {
        match *self {
            Event::NoteOn { time, .. } | Event::NoteOff { time, .. } | Event::Param { time, .. } => time,
        }
    }

    fn write(&self, out: &mut [u8]) {
        let (kind, time, a, b, value) = match *self {
            Event::NoteOn { time, channel, key, velocity } => (1u32, time, u32::from(key), u32::from(channel), velocity),
            Event::NoteOff { time, channel, key, velocity } => (2, time, u32::from(key), u32::from(channel), velocity),
            Event::Param { time, id, value } => (3, time, id, 0, value),
        };
        out[0..4].copy_from_slice(&kind.to_le_bytes());
        out[4..8].copy_from_slice(&time.to_le_bytes());
        out[8..12].copy_from_slice(&a.to_le_bytes());
        out[12..16].copy_from_slice(&b.to_le_bytes());
        out[16..24].copy_from_slice(&value.to_le_bytes());
    }

    fn read(bytes: &[u8]) -> Option<Event> {
        let word = |at: usize| u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
        let mut value = [0u8; 8];
        value.copy_from_slice(&bytes[16..24]);
        let value = f64::from_le_bytes(value);
        let (time, a, b) = (word(4), word(8), word(12));
        let key = u16::try_from(a).ok()?;
        let channel = u16::try_from(b).ok()?;
        match word(0) {
            1 => Some(Event::NoteOn { time, channel, key, velocity: value }),
            2 => Some(Event::NoteOff { time, channel, key, velocity: value }),
            3 => Some(Event::Param { time, id: a, value }),
            _ => None,
        }
    }
}

/// The mapped block, as either side sees it.
pub struct Block {
    map: MmapMut,
    max_frames: usize,
}

fn size(max_frames: usize) -> usize {
    HEADER + 2 * CHANNELS * max_frames * 4 + MAX_EVENTS * EVENT_SIZE
}

impl Block {
    /// The engine's side: makes the file, sized for `max_frames`, and writes the header.
    pub fn create(path: &Path, max_frames: usize) -> std::io::Result<Block> {
        let file = OpenOptions::new().read(true).write(true).create(true).truncate(true).open(path)?;
        file.set_len(size(max_frames) as u64)?;
        // SAFETY: the file was just made by us for this block and is only ever mapped by the engine and the one host
        // process it starts; neither side truncates it while mapped, so the mapping stays valid for its lifetime.
        let map = unsafe { MmapMut::map_mut(&file)? };
        let mut block = Block { map, max_frames };
        block.put(0, MAGIC);
        block.put(4, VERSION);
        block.put(8, max_frames as u32);
        block.put(12, CHANNELS as u32);
        Ok(block)
    }

    /// The host's side: maps the file the engine made, checking it is a block of this layout.
    pub fn open(path: &Path) -> std::io::Result<Block> {
        let file = OpenOptions::new().read(true).write(true).open(path)?;
        // SAFETY: as in `create`; the engine keeps the file at its size until this process has ended.
        let map = unsafe { MmapMut::map_mut(&file)? };
        let bad = |why: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, why.to_string());
        if map.len() < HEADER {
            return Err(bad("the block is too small"));
        }
        let mut block = Block { map, max_frames: 0 };
        if block.get(0) != MAGIC || block.get(4) != VERSION || block.get(12) != CHANNELS as u32 {
            return Err(bad("the block is not one this program understands"));
        }
        block.max_frames = block.get(8) as usize;
        if block.map.len() < size(block.max_frames) {
            return Err(bad("the block is smaller than its header says"));
        }
        Ok(block)
    }

    pub fn max_frames(&self) -> usize {
        self.max_frames
    }

    fn get(&self, at: usize) -> u32 {
        u32::from_le_bytes([self.map[at], self.map[at + 1], self.map[at + 2], self.map[at + 3]])
    }

    fn put(&mut self, at: usize, value: u32) {
        self.map[at..at + 4].copy_from_slice(&value.to_le_bytes());
    }

    fn counter(&self, at: usize) -> &AtomicU32 {
        // SAFETY: `at` is SEQ_IN or SEQ_OUT, four-byte aligned inside the header (the mapping itself is page
        // aligned) and in bounds. Both processes touch these four bytes only through atomics, and the reference
        // lives no longer than `&self`, which keeps the mapping alive.
        unsafe { &*(self.map.as_ptr().add(at) as *const AtomicU32) }
    }

    pub fn seq_in(&self) -> u32 {
        self.counter(SEQ_IN).load(Ordering::Acquire)
    }

    pub fn seq_out(&self) -> u32 {
        self.counter(SEQ_OUT).load(Ordering::Acquire)
    }

    /// The engine: the block is written; `seq` is its number.
    pub fn send(&self, seq: u32) {
        self.counter(SEQ_IN).store(seq, Ordering::Release);
    }

    /// The host: block `seq` is processed and its output written.
    pub fn done(&self, seq: u32) {
        self.counter(SEQ_OUT).store(seq, Ordering::Release);
    }

    pub fn frames(&self) -> usize {
        (self.get(FRAMES) as usize).min(self.max_frames)
    }

    pub fn set_frames(&mut self, frames: usize) {
        self.put(FRAMES, frames.min(self.max_frames) as u32);
    }

    fn samples(&self, output: bool, channel: usize) -> std::ops::Range<usize> {
        let plane = CHANNELS * self.max_frames * 4;
        let start = HEADER + usize::from(output) * plane + channel * self.max_frames * 4;
        start..start + self.max_frames * 4
    }

    fn read_samples(&self, output: bool, channel: usize, into: &mut [f32]) {
        let bytes = &self.map[self.samples(output, channel)];
        for (sample, b) in into.iter_mut().zip(bytes.chunks_exact(4)) {
            *sample = f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        }
    }

    fn write_samples(&mut self, output: bool, channel: usize, from: &[f32]) {
        let range = self.samples(output, channel);
        for (b, sample) in self.map[range].chunks_exact_mut(4).zip(from) {
            b.copy_from_slice(&sample.to_le_bytes());
        }
    }

    pub fn read_input(&self, channel: usize, into: &mut [f32]) {
        self.read_samples(false, channel, into);
    }

    pub fn write_input(&mut self, channel: usize, from: &[f32]) {
        self.write_samples(false, channel, from);
    }

    pub fn read_output(&self, channel: usize, into: &mut [f32]) {
        self.read_samples(true, channel, into);
    }

    pub fn write_output(&mut self, channel: usize, from: &[f32]) {
        self.write_samples(true, channel, from);
    }

    fn events_start(&self) -> usize {
        HEADER + 2 * CHANNELS * self.max_frames * 4
    }

    /// Writes the block's events, sorted by time as CLAP wants them; returns how many fitted.
    pub fn write_events(&mut self, events: &[Event]) -> usize {
        let count = events.len().min(MAX_EVENTS);
        let start = self.events_start();
        for (i, event) in events.iter().take(count).enumerate() {
            let at = start + i * EVENT_SIZE;
            event.write(&mut self.map[at..at + EVENT_SIZE]);
        }
        self.put(EVENTS, count as u32);
        count
    }

    /// Reads the block's events into `into` (cleared first), dropping any it cannot read.
    pub fn read_events(&self, into: &mut Vec<Event>) {
        into.clear();
        let count = (self.get(EVENTS) as usize).min(MAX_EVENTS);
        let start = self.events_start();
        for i in 0..count {
            let at = start + i * EVENT_SIZE;
            if let Some(event) = Event::read(&self.map[at..at + EVENT_SIZE]) {
                into.push(event);
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn both_sides_see_the_same_block() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("block");
        let mut engine = Block::create(&path, 64).unwrap();
        let mut host = Block::open(&path).unwrap();
        assert_eq!(host.max_frames(), 64);

        engine.set_frames(8);
        engine.write_input(0, &[0.5; 8]);
        engine.write_input(1, &[-0.25; 8]);
        let events = [
            Event::NoteOn { time: 0, channel: 1, key: 60, velocity: 0.8 },
            Event::Param { time: 4, id: 7, value: 0.5 },
            Event::NoteOff { time: 7, channel: 1, key: 60, velocity: 0.0 },
        ];
        assert_eq!(engine.write_events(&events), 3);
        engine.send(1);

        assert_eq!(host.seq_in(), 1);
        assert_eq!(host.frames(), 8);
        let mut left = [0.0; 8];
        host.read_input(0, &mut left);
        assert_eq!(left, [0.5; 8]);
        let mut seen = Vec::new();
        host.read_events(&mut seen);
        assert_eq!(seen, events);
        host.write_output(1, &[0.75; 8]);
        host.done(1);

        assert_eq!(engine.seq_out(), 1);
        let mut right = [0.0; 8];
        engine.read_output(1, &mut right);
        assert_eq!(right, [0.75; 8]);
    }

    #[test]
    fn a_file_that_is_not_a_block_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("block");
        std::fs::write(&path, vec![0u8; 4096]).unwrap();
        assert!(Block::open(&path).is_err());
    }

    #[test]
    fn too_many_events_are_cut_at_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let mut block = Block::create(&dir.path().join("block"), 16).unwrap();
        let many = vec![Event::Param { time: 0, id: 1, value: 0.0 }; MAX_EVENTS + 10];
        assert_eq!(block.write_events(&many), MAX_EVENTS);
    }
}
