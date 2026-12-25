import { describe, expect, it } from 'vitest';
import { keyScale } from './midi-effects';
import { KEYS, type Song, type Track } from './song-format';
import { STARTER_CLIPS, starterNotes, stepPitch } from './studio-clips';
import { dropLibraryItem, libraryItem } from './studio-device-drops';
import { LIBRARY, search } from './studio-library';

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, name: id.toUpperCase(), instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });
const song = (tracks: Track[], key = 'C major'): Song => ({ version: 2, tempo: 120, key, bars: 4, tracks });

describe('starter clips', () => {
  it('turn scale steps into the key’s notes, past the octave into the next', () => {
    expect([0, 1, 2, 7, -1].map((s) => stepPitch('C major', s, 4))).toEqual([60, 62, 64, 72, 59]);
    // A minor: A, B, C; step 2 is the minor third.
    expect([0, 1, 2].map((s) => stepPitch('A minor', s, 3))).toEqual([57, 59, 60]);
  });

  it('play Four Chords as I, V, vi and IV in a major key, and the same steps in a minor one', () => {
    const roots = (key: string) => [0, 4, 8, 12].map((bar) => Math.min(...starterNotes('four-chord', key).filter((n) => n.start === bar).map((n) => n.pitch)) % 12);
    // C, G, A, F.
    expect(roots('C major')).toEqual([0, 7, 9, 5]);
    // A minor: A, E, F, D.
    expect(roots('A minor')).toEqual([9, 4, 5, 2]);
    // Each chord is a triad on the root, with the root doubled below.
    expect(starterNotes('four-chord', 'C major').filter((n) => n.start === 0).map((n) => n.pitch % 12).sort()).toEqual([0, 0, 4, 7]);
  });

  it('keep every note in the key and inside the clip, in every key', () => {
    for (const key of KEYS) {
      const { base, notes } = keyScale(key);
      for (const c of STARTER_CLIPS) {
        const got = starterNotes(c.id, key);
        expect(got.length, `${c.id} in ${key}`).toBeGreaterThan(0);
        for (const n of got) {
          expect(n.start + n.length, c.id).toBeLessThanOrEqual(c.bars * 4 + 1e-9);
          expect(n.pitch).toBeGreaterThanOrEqual(24);
          expect(n.pitch).toBeLessThanOrEqual(96);
          if (c.kind !== 'beat') expect(notes, `${c.id} ${n.pitch} in ${key}`).toContain((((n.pitch - base) % 12) + 12) % 12);
        }
      }
    }
  });

  it('write beats on the drum notes, with quiet ghost notes', () => {
    const beat = starterNotes('breakbeat', 'C major');
    expect(new Set(beat.map((n) => n.pitch))).toEqual(new Set([36, 38, 42]));
    expect(beat.filter((n) => n.pitch === 36).map((n) => n.start)).toEqual([0, 2.5, 3.25]);
    expect(beat.some((n) => n.pitch === 38 && n.velocity < 0.5)).toBe(true);
    expect(starterNotes('nothing', 'C major')).toEqual([]);
  });

  it('are listed under Clips in the Browser, with Type and Character tags', () => {
    const clips = search(LIBRARY, 'clips', '', {});
    expect(clips).toHaveLength(STARTER_CLIPS.length);
    expect(search(LIBRARY, 'clips', '', { type: ['Bass'] }).map((c) => c.name)).toEqual(['Funk Line', 'Octave Bounce', 'Off-Beat Bass', 'Root Pulse', 'Walking Bass']);
    expect(search(LIBRARY, 'all', 'four', {}).map((c) => c.name)).toContain('Four on the Floor');
    // Each one that names a Library sound names one there is.
    for (const c of STARTER_CLIPS) if (c.sound) expect(libraryItem(c.sound)?.sound ?? libraryItem(c.sound)?.kit, c.id).toBeDefined();
  });
});

describe('dropping a starter clip', () => {
  it('puts a beat on a drums track after its last clip, in whole bars, made for the song', () => {
    const s = song([track('d', { instrument: 'drums', clips: [{ id: 'c1', start: 0, length: 6, notes: [] }] })]);
    expect(dropLibraryItem(s, libraryItem('clip:four-floor')!, 'd')).toBe('d');
    const placed = s.tracks[0]!.clips[1]!;
    expect([placed.start, placed.length, placed.name]).toEqual([8, 4, 'Four on the Floor']);
    expect(placed.notes.filter((n) => n.pitch === 36)).toHaveLength(4);
    expect(s.bars).toBe(4);
  });

  it('makes a new track with its sound when the chosen one plays the other kind, in the song’s key', () => {
    const s = song([track('d', { instrument: 'drums' })], 'E minor');
    const id = dropLibraryItem(s, libraryItem('clip:root-pulse')!, 'd');
    const t = s.tracks.find((x) => x.id === id)!;
    expect(t.id).not.toBe('d');
    expect([t.name, t.instrument, t.sound?.cutoff]).toEqual(['Root Pulse', 'bass', 600]);
    expect(t.clips[0]!.notes[0]!.pitch % 12).toBe(4);
    expect([t.clips[0]!.start, t.clips[0]!.length]).toEqual([0, 8]);
    // A beat dropped after the tracks gets a drums track with a kit.
    const beatId = dropLibraryItem(s, libraryItem('clip:backbeat')!, null);
    const beat = s.tracks.find((x) => x.id === beatId)!;
    expect([beat.instrument, !!beat.kit]).toEqual(['drums', true]);
  });

  it('puts notes on a track that plays notes, not on an audio track, and grows the song in 3/4', () => {
    const s: Song = { ...song([track('p'), track('a', { kind: 'audio' })]), signature: [3, 4] };
    expect(dropLibraryItem(s, libraryItem('clip:four-chord')!, 'p')).toBe('p');
    // Sixteen beats in 3/4 take six bars (18 beats).
    expect(s.tracks[0]!.clips[0]!.length).toBe(18);
    expect(s.bars).toBe(6);
    const id = dropLibraryItem(s, libraryItem('clip:hook')!, 'a');
    expect(id).not.toBe('a');
  });
});
