import { describe, expect, it } from 'vitest';
import { followKey, keyScale, newMidiEffect, readMidiEffects, scaleNameOf, SCALES } from './midi-effects';
import { parseSong, writeSong, type Song, type Track } from './song-format';
import { dropLibraryItem, libraryItem } from './studio-device-drops';

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, name: id.toUpperCase(), instrument: 'bass', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });

describe('MIDI effects', () => {
  it('reads each kind with its settings kept in range, and leaves out what it does not know', () => {
    const read = readMidiEffects([
      { kind: 'chord', shifts: [{ shift: 4 }, { shift: 99, velocity: 9 }], strum: 900 },
      { kind: 'pitch', pitch: -100, mode: 'fold', on: false },
      { kind: 'arp', style: 'pinkyUp', rate: 99, retrigger: 'beat', hold: 1 },
      { kind: 'scale', notes: [11, 0, 0, 4, 13] },
      { kind: 'velocity', mode: 'nope', outHi: 300 },
      { kind: 'noteEcho', steps: 40, feedback: 2, mute: true },
      'junk',
    ])!;
    expect(read.map((e) => e.kind)).toEqual(['chord', 'pitch', 'arp', 'scale', 'velocity', 'noteEcho']);
    expect(read[5]).toMatchObject({ steps: 16, feedback: 0.95, mute: true, sync: true, pitch: 0 });
    expect(read[0]).toEqual({ kind: 'chord', on: true, shifts: [{ shift: 4, velocity: 1 }, { shift: 36, velocity: 2 }], strum: 400, crescendo: 0 });
    expect(read[1]).toMatchObject({ pitch: -48, mode: 'fold', on: false });
    expect(read[2]).toMatchObject({ style: 'pinkyUp', rate: 4, retrigger: 'beat', hold: false, steps: 0, distance: 12 });
    expect(read[3]).toMatchObject({ notes: [0, 4, 11] });
    expect(read[4]).toMatchObject({ mode: 'clip', outHi: 127 });
    expect(readMidiEffects([])).toBeUndefined();
  });
  it('starts a Scale on the song’s key and names a known scale', () => {
    expect(keyScale('A minor')).toEqual({ base: 9, notes: SCALES.minor!.notes });
    expect(keyScale('Eb major').base).toBe(3);
    expect(newMidiEffect('scale', 'D minor')).toMatchObject({ base: 2, notes: [0, 2, 3, 5, 7, 8, 10] });
    expect(scaleNameOf([0, 2, 4, 5, 7, 9, 11])).toBe('major');
    expect(scaleNameOf([0, 1])).toBeNull();
  });
  it('is kept in the song file, and a Browser MIDI effect goes on a track that plays notes, else a new one', () => {
    const song: Song = { version: 2, tempo: 120, key: 'A minor', bars: 4, tracks: [track('a', { midiFx: [newMidiEffect('chord')] }), track('b', { kind: 'audio' })] };
    const again = parseSong(writeSong(song));
    expect('song' in again && again.song.tracks[0]!.midiFx).toEqual([newMidiEffect('chord')]);
    expect(dropLibraryItem(song, libraryItem('midi:scale')!, 'a')).toBe('a');
    expect(song.tracks[0]!.midiFx!.map((e) => e.kind)).toEqual(['chord', 'scale']);
    expect(song.tracks[0]!.midiFx![1]).toMatchObject({ base: 9 });
    const id = dropLibraryItem(song, libraryItem('midi:pitch')!, 'b');
    expect(song.tracks.find((t) => t.id === id)).toMatchObject({ name: 'Pitch', midiFx: [{ kind: 'pitch' }] });
    expect(song.tracks.find((t) => t.id === id)!.kind).toBeUndefined();
  });
});

describe('MIDI effects following the song key', () => {
  it('keep a Scale in the key, give Pitch and Random its scale to step through, and drop it when they stop following', () => {
    const fx = readMidiEffects([
      { kind: 'scale', base: 0, notes: [0, 2, 4, 5, 7, 9, 11], follow: true },
      { kind: 'pitch', pitch: 2, follow: true },
      { kind: 'random', chance: 1, scale: { base: 3, notes: [0] } },
    ])!;
    expect(followKey(fx, 'A minor')).toBe(true);
    expect(fx[0]).toMatchObject({ base: 9, notes: [0, 2, 3, 5, 7, 8, 10], follow: true });
    expect(fx[1]).toMatchObject({ scale: { base: 9, notes: [0, 2, 3, 5, 7, 8, 10] } });
    // Random doesn't follow, so any scale it was saved with goes.
    expect(fx[2]).not.toHaveProperty('scale');
    expect(followKey(fx, 'A minor')).toBe(false);
  });

  it('take the song key when the song is read, so a key changed in the file reaches them', () => {
    const text = JSON.stringify({ version: 2, tempo: 120, key: 'D major', bars: 4, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, clips: [], midiFx: [{ kind: 'scale', base: 0, follow: true }, { kind: 'pitch', pitch: 1, follow: true }] }] });
    const r = parseSong(text);
    if ('error' in r) throw new Error(r.error);
    const [scale, pitch] = r.song.tracks[0]!.midiFx!;
    expect(scale).toMatchObject({ base: 2, follow: true });
    expect(pitch).toMatchObject({ follow: true, scale: { base: 2 } });
    // Written and read again, it still follows.
    const again = parseSong(writeSong(r.song));
    if ('error' in again) throw new Error(again.error);
    expect(again.song.tracks[0]!.midiFx![1]).toMatchObject({ follow: true });
  });
});
