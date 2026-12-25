import { describe, expect, it } from 'vitest';
import { TRANSFORM_DEFAULTS, arpeggiate, chop, connect, fitKey, humanize, ornament, quantize, readTransformSettings, recombine, reverse, runTransform, strum } from './note-transform';
import type { SongNote } from '../music/song-format';

const n = (pitch: number, start: number, length = 1, velocity = 0.8): SongNote => ({ pitch, start, length, velocity });
const C = [n(60, 0, 2), n(64, 0, 2), n(67, 0, 2)];
const none = new Set<number>();

describe('the Transform tools', () => {
  it('arpeggiate plays a chord a grid step at a time, up, down or both, for as long as it lasted', () => {
    expect(arpeggiate(C, none, 0.5).notes.map((x) => [x.pitch, x.start, x.length])).toEqual([[60, 0, 0.5], [64, 0.5, 0.5], [67, 1, 0.5], [60, 1.5, 0.5]]);
    expect(arpeggiate(C, none, 0.5, 'down').notes.map((x) => x.pitch)).toEqual([67, 64, 60, 67]);
    expect(arpeggiate(C, none, 0.25, 'updown').notes.map((x) => x.pitch)).toEqual([60, 64, 67, 64, 60, 64, 67, 64]);
    // A lone note stays; what came of a pick stays picked.
    const r = arpeggiate([n(48, 0), ...C], new Set([1, 2, 3]), 1);
    expect(r.notes.map((x) => [x.pitch, x.start])).toEqual([[48, 0], [60, 0], [64, 1]]);
    expect([...r.picked]).toEqual([1, 2]);
  });

  it('strum spreads a chord from the bottom (or the top), each note ending where it did', () => {
    expect(strum(C, none, 0.125).notes.map((x) => [x.pitch, x.start, x.length])).toEqual([[60, 0, 2], [64, 0.125, 1.875], [67, 0.25, 1.75]]);
    expect(strum(C, none, 0.125, true).notes.map((x) => [x.pitch, x.start])).toEqual([[67, 0], [64, 0.125], [60, 0.25]]);
    // Never past a sixty-fourth of what is left.
    expect(strum([n(60, 0, 0.1), n(64, 0, 0.1)], none, 1).notes[1]!.length).toBe(0.062);
    // A step that rounds still ends each note exactly where it ended.
    expect(strum([n(57, 0, 4), n(60, 0, 4)], none, 0.0625).notes.map((x) => x.start + x.length)).toEqual([4, 4]);
  });

  it('chop cuts long notes into grid steps and leaves short ones', () => {
    expect(chop([n(60, 0, 1.5), n(62, 2, 0.25)], none, 0.5).notes.map((x) => [x.start, x.length])).toEqual([[0, 0.5], [0.5, 0.5], [1, 0.5], [2, 0.25]]);
  });

  it('connect holds each note until the next starts, the last as it was', () => {
    expect(connect([n(60, 0, 0.25), n(64, 0, 0.5), n(62, 1, 0.25), n(65, 3, 0.5)], none).notes.map((x) => x.length)).toEqual([1, 1, 2, 0.5]);
  });

  it('humanize moves starts and velocities a little, the same way for the same seed, inside the song', () => {
    const notes = [n(60, 0), n(62, 1), n(64, 2), n(65, 3)];
    const a = humanize(notes, none, 4, 7).notes;
    expect(a).toEqual(humanize(notes, none, 4, 7).notes);
    expect(a).not.toEqual(notes);
    for (const x of a) {
      expect(x.start).toBeGreaterThanOrEqual(0);
      expect(x.start + x.length).toBeLessThanOrEqual(4);
      expect(Math.abs(x.velocity - 0.8)).toBeLessThanOrEqual(0.081);
    }
  });

  it('reverse plays the notes backwards across their span', () => {
    expect(reverse([n(60, 0, 1), n(62, 1, 0.5), n(64, 2, 2)], none).notes.map((x) => [x.pitch, x.start])).toEqual([[64, 0], [62, 2.5], [60, 3]]);
  });

  it('fit to key moves notes outside the key to the nearest one in it, down on a tie', () => {
    expect(fitKey([n(61, 0), n(63, 1), n(66, 2), n(60, 3)], none, 'C major').notes.map((x) => x.pitch)).toEqual([60, 62, 65, 60]);
    expect(fitKey([n(64, 0)], none, 'A minor').notes[0]!.pitch).toBe(64);
  });

  it('arpeggiate plays the other orders, shortens each note by its gate, and climbs pass by pass', () => {
    expect(arpeggiate(C, none, 0.5, 'downup').notes.map((x) => x.pitch)).toEqual([67, 64, 60, 64]);
    expect(arpeggiate([n(60, 0), n(64, 0), n(67, 0), n(71, 0)], none, 0.25, 'converge').notes.map((x) => x.pitch)).toEqual([60, 71, 64, 67]);
    expect(arpeggiate([n(60, 0), n(64, 0), n(67, 0), n(71, 0)], none, 0.25, 'diverge').notes.map((x) => x.pitch)).toEqual([67, 64, 71, 60]);
    expect(arpeggiate(C, none, 0.5, 'up', { gate: 0.5 }).notes.map((x) => x.length)).toEqual([0.25, 0.25, 0.25, 0.25]);
    // Up an octave on the second pass, then back to the chord.
    expect(arpeggiate([n(60, 0, 3), n(64, 0, 3)], none, 0.5, 'up', { distance: 12, steps: 2 }).notes.map((x) => x.pitch)).toEqual([60, 64, 72, 76, 60, 64]);
    // Random keeps every note of the chord in each pass, and the same seed plays the same order.
    const r = arpeggiate(C, none, 0.25, 'random', { seed: 5 }).notes.map((x) => x.pitch);
    expect(r).toEqual(arpeggiate(C, none, 0.25, 'random', { seed: 5 }).notes.map((x) => x.pitch));
    expect([...r.slice(0, 3)].sort()).toEqual([60, 64, 67]);
  });

  it('strum tension bends the spacing but keeps the whole spread', () => {
    const four = [n(60, 0, 2), n(64, 0, 2), n(67, 0, 2), n(71, 0, 2)];
    const even = strum(four, none, 0.1).notes.map((x) => x.start);
    const fast = strum(four, none, 0.1, false, 1).notes.map((x) => x.start);
    const slow = strum(four, none, 0.1, false, -1).notes.map((x) => x.start);
    expect(even).toEqual([0, 0.1, 0.2, 0.3]);
    expect(fast[3]).toBe(0.3); expect(slow[3]).toBe(0.3);
    // Speeding up: the first gap is the widest; slowing: the last.
    expect(fast[1]! - fast[0]!).toBeGreaterThan(fast[3]! - fast[2]!);
    expect(slow[1]! - slow[0]!).toBeLessThan(slow[3]! - slow[2]!);
  });

  it('chop cuts into equal parts and can leave a gap after each piece', () => {
    expect(chop([n(60, 0, 3)], none, 0.25, 3).notes.map((x) => [x.start, x.length])).toEqual([[0, 1], [1, 1], [2, 1]]);
    expect(chop([n(60, 0, 1)], none, 0.5, 0, 0.5).notes.map((x) => [x.start, x.length])).toEqual([[0, 0.25], [0.5, 0.25]]);
  });

  it('quantize pulls notes part of the way, and leaves their ends unless asked', () => {
    const late = [n(60, 0.1, 0.8)];
    expect(quantize(late, none, 0.25, 8).notes[0]).toMatchObject({ start: 0, length: 0.75 });
    expect(quantize(late, none, 0.25, 8, 0.5).notes[0]).toMatchObject({ start: 0.05, length: 0.775 });
    expect(quantize(late, none, 0.25, 8, 1, false).notes[0]).toMatchObject({ start: 0, length: 0.8 });
  });

  it('ornament puts a flam just before each note, or on the beat with the note moved later', () => {
    const r = ornament([n(60, 1, 1, 1)], none, 'C major', { kind: 'flam', spacing: 0.0625, velocity: 0.5 });
    expect(r.notes.map((x) => [x.pitch, x.start, x.length, x.velocity])).toEqual([[60, 0.938, 0.063, 0.5], [60, 1, 1, 1]]);
    const on = ornament([n(60, 1, 1, 1)], none, 'C major', { kind: 'flam', place: 'on', count: 2, spacing: 0.125 });
    expect(on.notes.map((x) => [x.start, x.length])).toEqual([[1, 0.125], [1.125, 0.125], [1.25, 0.75]]);
    // At the very start of the song there is no room before, so it goes on the beat.
    expect(ornament([n(60, 0, 1)], none, 'C major').notes.map((x) => x.start)).toEqual([0, 0.063]);
    // Nor before the start of its clip in Arrange.
    expect(ornament([n(60, 8, 1)], none, 'C major', {}, false, [0, 8]).notes.map((x) => x.start)).toEqual([8, 8.063]);
  });

  it('ornament grace notes walk into the top of each chord along the scale', () => {
    const r = ornament([n(60, 2, 1), n(64, 2, 1)], none, 'C major', { kind: 'grace', count: 2, from: 'below' });
    expect(r.notes.map((x) => x.pitch)).toEqual([60, 62, 60, 64]);
    expect(ornament([n(64, 2)], none, 'C major', { kind: 'grace', from: 'above' }).notes.map((x) => x.pitch)).toEqual([65, 64]);
    // Drums only flam, and chance 0 adds nothing.
    expect(ornament([n(38, 2)], none, 'C major', { kind: 'grace' }, true).notes.map((x) => x.pitch)).toEqual([38, 38]);
    expect(ornament([n(38, 2)], none, 'C major', { chance: 0 }).notes).toHaveLength(1);
  });

  it('recombine hands pitches, lengths or velocities round and keeps the rhythm', () => {
    const line = [n(60, 0, 0.5, 0.2), n(62, 1, 1, 0.5), n(64, 2, 0.25, 0.9)];
    expect(recombine(line, none, 8, 'pitch', 'mirror').notes.map((x) => [x.pitch, x.start])).toEqual([[64, 0], [62, 1], [60, 2]]);
    expect(recombine(line, none, 8, 'pitch', 'rotate', 1).notes.map((x) => x.pitch)).toEqual([62, 64, 60]);
    expect(recombine(line, none, 8, 'length', 'mirror').notes.map((x) => x.length)).toEqual([0.25, 1, 0.5]);
    expect(recombine(line, none, 8, 'velocity', 'rotate', -1).notes.map((x) => x.velocity)).toEqual([0.9, 0.2, 0.5]);
    const sh = recombine(line, none, 8, 'pitch', 'shuffle', 1, 3).notes;
    expect(sh.map((x) => x.start)).toEqual([0, 1, 2]);
    expect(sh.map((x) => x.pitch).sort()).toEqual([60, 62, 64]);
    // Chords move whole: a lone note given a chord's pitches becomes that chord.
    const withChord = recombine([n(48, 0), n(60, 1), n(64, 1)], none, 8, 'pitch', 'mirror').notes;
    expect(withChord.map((x) => [x.pitch, x.start])).toEqual([[60, 0], [64, 0], [48, 1]]);
  });

  it('settings fill in from the defaults and each tool runs with its own', () => {
    const s = readTransformSettings({ chop: { by: 'parts', parts: 2 }, strum: 'junk' });
    expect(s.chop).toEqual({ ...TRANSFORM_DEFAULTS.chop, by: 'parts', parts: 2 });
    expect(s.strum).toEqual(TRANSFORM_DEFAULTS.strum);
    expect(runTransform('chop', s, [n(60, 0, 2)], none, { grid: 0.25, total: 8, key: 'C major', drums: false }).notes).toHaveLength(2);
    // A rate of 0 follows the editor's grid.
    expect(runTransform('quantize', s, [n(60, 0.3)], none, { grid: 0.5, total: 8, key: 'C major', drums: false }).notes[0]!.start).toBe(0.5);
  });
});
