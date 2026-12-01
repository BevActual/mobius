import { describe, expect, it } from 'vitest';
import { blobBox, centsOff, correctAll, correctShift, curvePath, notesIn, pitchRange, pitchWords, shiftOf, withShift, withMove, driftOf, movedCurve, heard, quantizeAll, roomFor, sourceAt, timeMap, timeOf, formantOf, nearestIn, stepIn, layerTune, layerTrack, scaleStep, LAYERS, melodyNotes, type PitchAnalysis } from './studio-pitch';
import { keyPitches } from './song-format';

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

describe('pitch drift', () => {
  const n = { start: 2, end: 3.5, pitch: 64.2, level: -10 };
  it('takes out a share of a note’s drift, kept with its move, and a note back as sung is left out', () => {
    let tune = withMove(undefined, n, { drift: 0.756 });
    expect(tune).toEqual([{ start: 2, end: 3.5, shift: 0, drift: 0.76 }]);
    tune = withShift(tune, n, 1);
    expect(tune).toEqual([{ start: 2, end: 3.5, shift: 1, drift: 0.76 }]);
    expect(driftOf({ tune }, n)).toBe(0.76);
    expect(withMove(withShift(tune, n, 0), n, { drift: 0 })).toBeUndefined();
  });
});

describe('the pitch line of moved notes', () => {
  it('moves with its note and draws in toward its pitch as drift is taken out', () => {
    const a = { hop: 1, curve: [60.4, 59.6, 60.2, null, 62], notes: [] };
    expect(movedCurve(a, [{ start: 0, end: 3, shift: 1, drift: 0.5 }]).curve.map((p) => (p === null ? p : Math.round(p * 100) / 100))).toEqual([61.3, 60.9, 61.2, null, 62]);
  });
});

describe('moving notes in time', () => {
  const notes = [
    { start: 0.5, end: 1, pitch: 57, level: -12 },
    { start: 1.2, end: 1.6, pitch: 60, level: -12 },
    { start: 2, end: 2.4, pitch: 64, level: -12 },
  ];
  const bounds = { start: 0, end: 3 };
  it('keeps a note’s move in time with its move in pitch, and plays it from there', () => {
    let tune = withMove(undefined, notes[1]!, { time: 0.12345 });
    expect(tune).toEqual([{ start: 1.2, end: 1.6, shift: 0, time: 0.123 }]);
    tune = withShift(tune, notes[1]!, 2);
    expect(timeOf({ tune }, notes[1]!)).toBe(0.123);
    expect(heard(tune, notes[1]!)).toMatchObject({ start: 1.323, end: 1.723 });
    expect(withMove(withShift(tune, notes[1]!, 0), notes[1]!, { time: 0 })).toBeUndefined();
  });
  it('stops a note 20 ms short of its neighbours where they now play, and of the clip’s ends', () => {
    expect(roomFor(undefined, notes, 1, 0.5, bounds)).toBe(0.38);
    expect(roomFor(undefined, notes, 1, -0.5, bounds)).toBe(-0.18);
    const tune = withMove(undefined, notes[2]!, { time: -0.3 });
    expect(roomFor(tune, notes, 1, 0.5, bounds)).toBe(0.08);
    expect(roomFor(undefined, notes, 0, -1, bounds)).toBe(-0.5);
    expect(roomFor(undefined, notes, 2, 1, bounds)).toBe(0.6);
  });
  it('quantizes each note’s start to its nearest grid line where there is room', () => {
    const tune = quantizeAll(undefined, notes, { zero: 0, step: 0.25 }, bounds);
    // 0.5 is on a line; 1.2 goes to 1.25; 2 is on a line.
    expect(tune).toEqual([{ start: 1.2, end: 1.6, shift: 0, time: 0.05 }]);
    expect(quantizeAll(tune, notes, { zero: 0.1, step: 0.5 }, bounds)!.map((u) => [u.start, u.time])).toEqual([[0.5, 0.1], [1.2, -0.08], [2, 0.1]]);
    // (The second stops 20 ms after the first, moved later.)
  });
  it('maps time as the engine does: only the gaps to the notes either side stretch', () => {
    const map = timeMap([{ start: 1.2, end: 1.6, shift: 0, time: 0.1 }], notes, 3);
    expect(map.map(([h, f]) => [Math.round(h * 1000) / 1000, f])).toEqual([[0, 0], [1, 1], [1.3, 1.2], [1.7, 1.6], [2, 2], [3, 3]]);
    expect(sourceAt(map, 1.5)).toBeCloseTo(1.4);
    expect(sourceAt(map, 0.7)).toBeCloseTo(0.7);
    expect(sourceAt(map, 1.15)).toBeCloseTo(1.1);
    const line = { hop: 0.1, curve: Array.from({ length: 30 }, (_, i) => (i >= 12 && i < 16 ? 60 : null)), notes };
    const moved = movedCurve(line, [{ start: 1.2, end: 1.6, shift: 1, time: 0.1 }]).curve;
    expect(moved.findIndex((p) => p !== null)).toBe(13);
    expect(moved[13]).toBe(61);
  });
});

describe('formants and the song’s key', () => {
  const n = { start: 2, end: 3.5, pitch: 64.2, level: -10 };
  const aMinor = new Set([9, 11, 0, 2, 4, 5, 7]);
  it('keeps a note’s formant move, to tenths, −12 to 12, with its other moves', () => {
    let tune = withMove(undefined, n, { formant: 3.14 });
    expect(tune).toEqual([{ start: 2, end: 3.5, shift: 0, formant: 3.1 }]);
    tune = withShift(tune, n, 1);
    expect(formantOf({ tune }, n)).toBe(3.1);
    expect(withMove(undefined, n, { formant: -40 })![0]!.formant).toBe(-12);
    expect(withMove(withShift(tune, n, 0), n, { formant: 0 })).toBeUndefined();
  });
  it('finds the nearest note in the key, leaning the way the pitch leans, and steps through the key', () => {
    expect(nearestIn(61.2)).toBe(61);
    expect(nearestIn(60.9, aMinor)).toBe(60);
    expect(nearestIn(61.2, aMinor)).toBe(62);
    expect(nearestIn(65.9, aMinor)).toBe(65);
    expect(nearestIn(66.1, aMinor)).toBe(67);
    expect(stepIn(64.2, 1, aMinor)).toBe(65);
    expect(stepIn(65, 1, aMinor)).toBe(67);
    expect(stepIn(64.2, -1, aMinor)).toBe(64);
    expect(stepIn(64, -1, aMinor)).toBe(62);
    expect(stepIn(64, 1)).toBe(65);
  });
  it('corrects into the key when one is given', () => {
    const sharp = { ...n, pitch: 61.2 };
    expect(correctShift(sharp, 0)).toBe(-0.2);
    expect(correctShift(sharp, 0, aMinor)).toBe(0.8);
    expect(correctAll(undefined, [{ ...n, pitch: 60.9 }], aMinor)).toEqual([{ start: 2, end: 3.5, shift: -0.9 }]);
  });
});

describe('voice layers', () => {
  const take = [{ start: 0.5, end: 1, pitch: 57.1, level: -12 }, { start: 1.2, end: 1.8, pitch: 58.9, level: -12 }, { start: 2, end: 3, pitch: 64, level: -10 }];
  const aMinor = keyPitches('A minor');
  const bounds = { start: 0, end: 4 };
  const sung = (tune: ReturnType<typeof layerTune>) => take.map((n) => Math.round((n.pitch + shiftOf({ tune }, n)) * 100) / 100);

  it('a harmony moves each note along the song’s scale from the note as corrected', () => {
    expect(scaleStep(57, 2, aMinor)).toBe(60);
    expect(scaleStep(64, -5, aMinor)).toBe(55);
    // A, B, E sung (a little off): a third above in A minor is C, D, G.
    expect(sung(layerTune(undefined, take, 'thirdUp', aMinor, bounds))).toEqual([60, 62, 67]);
    expect(sung(layerTune(undefined, take, 'thirdDown', aMinor, bounds))).toEqual([53, 55, 60]);
    expect(sung(layerTune(undefined, take, 'fifthUp', aMinor, bounds))).toEqual([64, 65, 71]);
    // An octave keeps the take's own tuning; a note already moved is layered from where it now sounds.
    expect(sung(layerTune(undefined, take, 'octaveUp', aMinor, bounds))).toEqual([69.1, 70.9, 76]);
    const moved = withShift(undefined, take[2]!, 1);
    expect(sung(layerTune(moved, take, 'thirdUp', aMinor, bounds))[2]).toBe(69);
  });

  it('a double is the same notes a few cents and milliseconds apart, the same each time, and stays in the clip', () => {
    const d = layerTune(undefined, take, 'double', aMinor, bounds);
    expect(layerTune(undefined, take, 'double', aMinor, bounds)).toEqual(d);
    for (const n of take) {
      expect(Math.abs(shiftOf({ tune: d }, n))).toBeGreaterThanOrEqual(0.05);
      expect(Math.abs(shiftOf({ tune: d }, n))).toBeLessThanOrEqual(0.12);
      expect(Math.abs(timeOf({ tune: d }, n))).toBeLessThanOrEqual(0.025);
      expect(driftOf({ tune: d }, n)).toBeGreaterThanOrEqual(0.15);
    }
    const tight = layerTune(undefined, [{ start: 0, end: 4, pitch: 60, level: -10 }], 'double', aMinor, bounds);
    expect(timeOf({ tune: tight }, { start: 0, end: 4, pitch: 60, level: -10 })).toBe(0);
  });

  it('names the layer’s track after the take, a double panned away from it and quieter', () => {
    expect(layerTrack('Vocal', 'double', { volume: 0.8, pan: 0 })).toEqual({ name: 'Vocal double', volume: 0.64, pan: 0.4 });
    expect(layerTrack('Vocal', 'thirdUp', { volume: 1, pan: -0.2 })).toEqual({ name: 'Vocal third above', volume: 0.7, pan: -0.2 });
    expect(LAYERS.map((l) => l.kind)).toContain('octaveDown');
  });
});

describe('notes to an instrument', () => {
  const sung = [{ start: 0.5, end: 1, pitch: 57.2, level: -10 }, { start: 1.25, end: 2.5, pitch: 63.6, level: -60 }, { start: 3.9, end: 5, pitch: 60, level: 0 }];

  it('puts each note where it plays, in the clip’s beats, at its nearest note, harder when louder, cut to the clip', () => {
    // Half a second a beat, the clip from 0.5 s into the file, 6 beats long.
    // Half a second a beat, the clip from 0.5 s into the file, 6 beats long: the last note starts past its end.
    expect(melodyNotes(sung, undefined, 0.5, 0.5, 6)).toEqual([
      { pitch: 57, start: 0, length: 1, velocity: 0.86 },
      { pitch: 64, start: 1.5, length: 2.5, velocity: 0.3 },
    ]);
    // A longer clip keeps it, its start on a 64th of a beat and its end cut to the clip.
    expect(melodyNotes(sung, undefined, 0.5, 0.5, 8)[2]).toEqual({ pitch: 60, start: 435 / 64, length: 8 - 435 / 64, velocity: 1 });
  });

  it('keeps the pitch editor’s moves: a note moved up and later plays moved', () => {
    const tune = withMove(undefined, sung[0]!, { shift: 2, time: 0.25 });
    expect(melodyNotes(sung, tune, 0.5, 0.5, 8)[0]).toEqual({ pitch: 59, start: 0.5, length: 1, velocity: 0.86 });
    expect(melodyNotes(sung, undefined, 0, 0, 8)).toEqual([]);
  });
});

