import { describe, expect, it } from 'vitest';
import { blobBox, centsOff, correctAll, correctShift, curvePath, notesIn, pitchRange, pitchWords, shiftOf, withShift, type PitchAnalysis } from './studio-pitch';

const a: PitchAnalysis = {
  hop: 0.5,
  curve: [null, 57.1, 57, null, 64.2, 64, 64],
  notes: [{ start: 0.5, end: 1.5, pitch: 57.05, level: -12 }, { start: 2, end: 3.5, pitch: 64.2, level: -10 }],
};

describe('pitch editor layout', () => {
  it('keeps the notes the clip plays, cut to it', () => {
    expect(notesIn(a, 1, 1.5)).toEqual([{ start: 1, end: 1.5, pitch: 57.05, level: -12 }, { start: 2, end: 2.5, pitch: 64.2, level: -10 }]);
    expect(notesIn(a, 4, 1)).toEqual([]);
  });
  it('shows at least an octave of rows around the notes, a blob on its nearest row', () => {
    const r = pitchRange(a.notes);
    expect(r).toEqual({ lo: 55, hi: 67 });
    expect(pitchRange([])).toEqual({ lo: 48, hi: 72 });
    expect(blobBox(a.notes[1]!, 0, 4, r)).toEqual({ left: 0.5, width: 0.375, top: 3 / 13, height: 1 / 13 });
  });
  it('names a note with how far off it is, and draws the line broken where nothing sounds', () => {
    expect(centsOff(64.2)).toBe(20);
    expect(pitchWords(a.notes[1]!)).toBe('E4 +20 cents, 2.00 to 3.50 s');
    expect(pitchWords({ start: 0, end: 1, pitch: 60, level: 0 })).toBe('C4, 0.00 to 1.00 s');
    expect(curvePath(a, 0, 3.5, { lo: 55, hi: 67 }, 7)).toBe('M1.0 10.400L2.0 10.500M4.0 3.300L5.0 3.500L6.0 3.500');
  });
});

describe('moving notes', () => {
  const n = { start: 2, end: 3.5, pitch: 64.2, level: -10 };
  const m = { start: 0.5, end: 1.5, pitch: 57.05, level: -12 };
  it('keeps each moved note by its stretch of the file, and puts one back at 0', () => {
    let tune = withShift(undefined, n, 2.004);
    expect(tune).toEqual([{ start: 2, end: 3.5, shift: 2 }]);
    tune = withShift(tune, m, -1);
    expect(tune!.map((u) => u.start)).toEqual([0.5, 2]);
    expect(shiftOf({ tune }, { ...n, start: 2.01 })).toBe(2);
    expect(withShift(withShift(tune, m, 0), n, 0)).toBeUndefined();
    expect(withShift(undefined, n, 99)![0]!.shift).toBe(24);
  });
  it('corrects a note to its nearest note from where it sounds, one or all', () => {
    expect(correctShift(n, 0)).toBe(-0.2);
    expect(correctShift(n, 2)).toBe(1.8);
    expect(correctAll(undefined, [n, m])).toEqual([{ start: 0.5, end: 1.5, shift: -0.05 }, { start: 2, end: 3.5, shift: -0.2 }]);
  });
});
