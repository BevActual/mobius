import { describe, expect, it } from 'vitest';
import type { Song, Track } from './song-format';
import { audioTakeClip, finishSessionTake, recordsIntoSlots, sessionRecordTarget, startSessionTake, takeNote } from './studio-session-record';

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, name: id.toUpperCase(), instrument: 'bass', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });
const song = (tracks: Track[]): Song => ({ version: 2, tempo: 120, key: 'C major', bars: 8, tracks });
const clip = (bars = 1) => ({ name: 'Riff', bars, notes: [] });

describe('startSessionTake', () => {
  it('puts an empty clip, as long as the longest, in an empty slot of a MIDI track', () => {
    const s = song([track('a', { slots: [clip()] })]);
    expect(startSessionTake(s, 'a', 2)).toBe(true);
    expect(s.tracks[0]!.slots).toEqual([clip(), null, { name: 'A', bars: 16, notes: [] }]);
  });
  it('leaves a taken slot, a sampler track and a frozen one alone', () => {
    const s = song([track('a', { slots: [clip()] }), track('b', { kind: 'sampler' }), track('c', { frozen: { file: 'x.wav' } })]);
    expect(startSessionTake(s, 'a', 0)).toBe(false);
    expect(startSessionTake(s, 'b', 0)).toBe(false);
    expect(startSessionTake(s, 'c', 0)).toBe(false);
  });
  it('holds a slot of an audio track for its input while it records', () => {
    const s = song([track('v', { kind: 'audio' })]);
    expect(recordsIntoSlots(s.tracks[0])).toBe(true);
    expect(startSessionTake(s, 'v', 1)).toBe(true);
    expect(s.tracks[0]!.slots).toEqual([null, { name: 'V', bars: 16, notes: [] }]);
    expect(recordsIntoSlots(track('f', { kind: 'audio', frozen: { file: 'x.wav' } }))).toBe(false);
  });
});

describe('takeNote', () => {
  const held = (start: number) => ({ pitch: 40, start, velocity: 0.8 });
  it('places a new clip’s notes from its start, a key pressed early from the start', () => {
    expect(takeNote(held(10), 11, 8, 64, false)).toEqual({ pitch: 40, start: 2, length: 1, velocity: 0.8 });
    expect(takeNote(held(7.5), 8.5, 8, 64, false)).toEqual({ pitch: 40, start: 0, length: 0.5, velocity: 0.8 });
    expect(takeNote(held(6), 7, 8, 64, false)).toBeNull();
  });
  it('overdubbing, lands a note where it was heard in the loop, kept inside it', () => {
    expect(takeNote(held(13), 13.5, 4, 4, true)).toEqual({ pitch: 40, start: 1, length: 0.5, velocity: 0.8 });
    expect(takeNote(held(7.5), 9.5, 4, 4, true)).toEqual({ pitch: 40, start: 3.5, length: 0.5, velocity: 0.8 });
  });
});

describe('finishSessionTake', () => {
  it('keeps the bars recorded, made up to a clip length, and the notes in them', () => {
    const s = song([track('a', { slots: [{ name: 'A', bars: 16, notes: [{ pitch: 40, start: 1, length: 1, velocity: 1 }, { pitch: 42, start: 9, length: 4, velocity: 1 }] }] })]);
    finishSessionTake(s, { trackId: 'a', slot: 0, overdub: false }, 10.5);
    const c = s.tracks[0]!.slots![0]!;
    expect(c.bars).toBe(4);
    expect(c.notes.map((n) => [n.start, n.length])).toEqual([[1, 1], [9, 4]]);
    finishSessionTake(s, { trackId: 'a', slot: 0, overdub: false }, 2);
    expect(c.bars).toBe(4);
  });
  it('makes an empty take a bar long and leaves an overdub’s clip as it was', () => {
    const s = song([track('a', { slots: [{ name: 'A', bars: 16, notes: [] }, clip(2)] })]);
    finishSessionTake(s, { trackId: 'a', slot: 0, overdub: false }, 0.5);
    expect(s.tracks[0]!.slots![0]!.bars).toBe(1);
    finishSessionTake(s, { trackId: 'a', slot: 1, overdub: true }, 40);
    expect(s.tracks[0]!.slots![1]!.bars).toBe(2);
  });
});

describe('sessionRecordTarget', () => {
  it('overdubs the playing clip, else records into the chosen empty slot, else the first empty one, else a new scene', () => {
    const s = song([track('a', { slots: [clip(), null, clip()] })]);
    expect(sessionRecordTarget(s, 'a', 2, null, 8)).toEqual({ slot: 2, overdub: true });
    expect(sessionRecordTarget(s, 'a', null, 5, 8)).toEqual({ slot: 5, overdub: false });
    expect(sessionRecordTarget(s, 'a', null, 0, 8)).toEqual({ slot: 1, overdub: false });
    const full = song([track('a', { slots: [clip(), clip()] })]);
    expect(sessionRecordTarget(full, 'a', null, null, 2)).toEqual({ slot: 2, overdub: false });
    expect(sessionRecordTarget(song([track('b', { kind: 'sampler' })]), 'b', null, null, 8)).toBeNull();
  });
});

describe('recording audio into Session slots', () => {
  it('never overdubs an audio track: Session Record goes to its next empty slot', () => {
    const s = song([track('v', { kind: 'audio', slots: [clip()] })]);
    expect(sessionRecordTarget(s, 'v', 0, null, 4)).toEqual({ slot: 1, overdub: false });
  });
  it('makes a warped clip that plays the take from when its slot was launched, in whole clip lengths', () => {
    // At 120 bpm a beat is half a second. The take started at beat 6, 0.25 s into its file; the slot launched at beat 8.
    const take = { file: 'Samples/Recorded/Vox 1.wav', start: 6, offset: 0.25, seconds: 6 };
    expect(audioTakeClip(take, 8, 120, 4, 'Vox')).toEqual({ name: 'Vox', bars: 4, notes: [], audio: { file: 'Samples/Recorded/Vox 1.wav', offset: 1.25, warp: true, mode: 'beats', bpm: 120 } });
    // 5 s heard from the launch is 10 beats: 3 bars, made up to 4.
    expect(audioTakeClip({ ...take, start: 8, offset: 0 }, 8, 120, 4, 'Vox')).toMatchObject({ bars: 4, audio: { file: take.file, warp: true } });
    expect(audioTakeClip({ ...take, start: 8, offset: 0 }, 8, 120, 4, 'Vox')!.audio).not.toHaveProperty('offset');
    // A short one is a bar; nothing after the launch is no clip.
    expect(audioTakeClip({ ...take, seconds: 1.3 }, 8, 120, 4, 'Vox')).toMatchObject({ bars: 1 });
    expect(audioTakeClip({ ...take, seconds: 1 }, 8, 120, 4, 'Vox')).toBeNull();
  });
});
