import { describe, expect, it } from 'vitest';
import { autoValueAt, parseSong, type Song } from './song-format';
import { addSection, copySection, deleteSection, heights, moveSection, sectionLength, sectionName, sectionsOf } from './studio-sections';

const note = (pitch: number) => ({ pitch, start: 0, length: 1, velocity: 0.8 });
/** Four bars: A (1 bar), B (2 bars), C (1 bar), each bar with a clip of its own pitch, and a volume line that climbs. */
const song = (): Song => {
  const read = parseSong(JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 4, locators: [{ beat: 0, name: 'A' }, { beat: 4, name: 'B' }, { beat: 12, name: 'C' }], tracks: [{ id: 't1', name: 'T', instrument: 'piano', color: 'blue',
    auto: { volume: [{ beat: 0, value: 0 }, { beat: 16, value: 1 }] }, clips: [0, 1, 2, 3].map((b) => ({ id: `c${b}`, start: b * 4, length: 4, notes: [note(60 + b)] })) }] }));
  if (!('song' in read)) throw new Error(read.error);
  return read.song;
};
const names = (s: Song) => sectionsOf(s).map((x) => [x.name, x.from, x.to]);
const pitches = (s: Song) => [...s.tracks[0]!.clips].sort((a, b) => a.start - b.start).map((c) => [c.start, c.notes[0]!.pitch]);

describe('a song’s sections', () => {
  it('run from one named place to the next, with what comes before the first', () => {
    const s = song();
    expect(names(s)).toEqual([['A', 0, 4], ['B', 4, 12], ['C', 12, 16]]);
    s.locators = [{ beat: 8, name: 'Late' }];
    expect(sectionsOf(s).map((x, i, all) => [sectionName(all, i), sectionLength(x, 4), x.marked])).toEqual([['Part 1', '2 bars', false], ['Late', '2 bars', true]]);
    delete s.locators;
    expect(sectionsOf(s).map((_, i, all) => sectionName(all, i))).toEqual(['Whole song']);
  });

  it('move with everything in them, either way', () => {
    const s = song();
    expect(moveSection(s, 1, 0)).toBe(true);
    expect(names(s)).toEqual([['B', 0, 8], ['A', 8, 12], ['C', 12, 16]]);
    expect(pitches(s)).toEqual([[0, 61], [4, 62], [8, 60], [12, 63]]);
    // Its automation went with it: a quarter of the way up where it starts, still.
    const line = s.tracks[0]!.auto!.volume!;
    expect(autoValueAt(line, 0, 0)).toBeCloseTo(0.25, 2);
    expect(autoValueAt(line, 7.9, 0)).toBeCloseTo(0.74, 1);
    expect(autoValueAt(line, 8.1, 0)).toBeLessThan(0.05);
    expect(s.bars).toBe(4);
    const t = song();
    expect(moveSection(t, 0, 3)).toBe(true);
    expect(names(t)).toEqual([['B', 0, 8], ['C', 8, 12], ['A', 12, 16]]);
    expect(pitches(t)).toEqual([[0, 61], [4, 62], [8, 63], [12, 60]]);
    expect(moveSection(t, 0, 1)).toBe(false);
  });

  it('are copied under a new name, taken out, and added empty', () => {
    const s = song();
    expect(copySection(s, 1)).toBe(true);
    expect(names(s)).toEqual([['A', 0, 4], ['B', 4, 12], ['B 2', 12, 20], ['C', 20, 24]]);
    expect(pitches(s).map((p) => p[1])).toEqual([60, 61, 62, 61, 62, 63]);
    expect(deleteSection(s, 0)).toBe(true);
    expect(names(s)).toEqual([['B', 0, 8], ['B 2', 8, 16], ['C', 16, 20]]);
    expect(addSection(s)).toBe(true);
    expect([s.bars, names(s).at(-1)]).toEqual([13, ['', 20, 52]]);
    const whole = song();
    delete whole.locators;
    expect(deleteSection(whole, 0)).toBe(false);
  });

  it('draw how loud the song is, evened out, the loudest beat at the top', () => {
    const h = heights([null, null, null, null, null, -10, -10, -10, -10, -10, -18, -18, -18, -18, -18]);
    expect([h[0], h[7], h[12]]).toEqual([0, 1, 0.5]);
    expect(h[4]! > 0 && h[4]! < h[5]!).toBe(true);
    expect(heights([])).toEqual([]);
  });
});
