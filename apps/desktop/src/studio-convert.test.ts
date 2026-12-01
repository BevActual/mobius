import { describe, expect, it } from 'vitest';
import { clipNotes, converted, melodyLine, withoutOvertones, type HeardNote } from './studio-convert';

const n = (pitch: number, start: number, end: number, velocity = 0.7): HeardNote => ({ pitch, start, end, velocity });

describe('audio to MIDI', () => {
  it('leaves out a quiet overtone sounding with its note, and keeps a played octave', () => {
    const heard = [n(48, 0, 1, 0.8), n(60, 0, 1, 0.3), n(64, 0, 1, 0.3), n(72, 2, 3, 0.3)];
    expect(withoutOvertones(heard).map((x) => x.pitch)).toEqual([48, 64, 72]);
    expect(withoutOvertones([n(48, 0, 1, 0.8), n(60, 0, 1, 0.6)]).map((x) => x.pitch)).toEqual([48, 60]);
  });

  it('keeps one line, the loudest note wherever notes sound together and the higher on a tie', () => {
    const line = melodyLine([n(60, 0, 1, 0.5), n(64, 0, 1, 0.5), n(55, 0.5, 2, 0.9)]);
    expect(line.map((x) => [x.pitch, x.start, x.end])).toEqual([[64, 0, 0.5], [55, 0.5, 2]]);
  });

  it('drops what is left of a note too short to hear', () => {
    expect(melodyLine([n(60, 0, 1.02, 0.4), n(62, 0, 1, 0.8)]).map((x) => x.pitch)).toEqual([62]);
  });

  it('puts notes in the clip\'s beats from its offset, cut to its length, kept to 1/64', () => {
    // 120 bpm: half a second a beat; the clip starts 1 s into the file and is 4 beats long.
    const notes = clipNotes([n(60, 0.5, 1.5, 0.05), n(62, 1.5, 2.001), n(64, 2.5, 9)], 1, 0.5, 4);
    expect(notes).toEqual([
      { pitch: 60, start: 0, length: 1, velocity: 0.1 },
      { pitch: 62, start: 1, length: 1, velocity: 0.7 },
      { pitch: 64, start: 3, length: 1, velocity: 0.7 },
    ]);
  });

  it('gives chords for harmony and one line for melody', () => {
    const chord = [n(60, 0, 1), n(64, 0, 1), n(67, 0, 1, 0.8)];
    expect(converted('harmony', chord, 0, 0.5, 4).map((x) => x.pitch)).toEqual([60, 64, 67]);
    expect(converted('melody', chord, 0, 0.5, 4).map((x) => x.pitch)).toEqual([67]);
    expect(converted('harmony', chord, 0, 0, 4)).toEqual([]);
  });
});
