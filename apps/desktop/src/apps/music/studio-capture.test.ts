import { describe, expect, it } from 'vitest';
import { Heard, HEARD_MAX, capturedClip, lastPhrase, type HeardNote } from './studio-capture';

const note = (pitch: number, at: number, end: number | undefined, beat: number | null = null, endBeat: number | null = null): HeardNote =>
  ({ track: 't1', pitch, velocity: 0.8, at, ...(end === undefined ? {} : { end }), beat, ...(endBeat === null ? {} : { endBeat }) });

describe('Heard', () => {
  it('ends the held note of a pitch, keeps notes by track and drops the oldest past its size', () => {
    const h = new Heard();
    h.press({ track: 't1', pitch: 60, velocity: 1, at: 0, beat: null });
    h.press({ track: 't2', pitch: 60, velocity: 1, at: 0.1, beat: null });
    h.lift('t1', 60, 0.5, null);
    expect(h.on('t1')).toEqual([{ track: 't1', pitch: 60, velocity: 1, at: 0, beat: null, end: 0.5, endBeat: null }]);
    expect(h.on('t2')[0]!.end).toBeUndefined();
    h.forget('t1');
    expect(h.has('t1')).toBe(false);
    for (let i = 0; i < HEARD_MAX + 5; i++) h.press({ track: 't3', pitch: 60, velocity: 1, at: i, beat: null });
    expect(h.on('t3')).toHaveLength(HEARD_MAX);
    expect(h.has('t2')).toBe(false);
    expect(h.on('t3')[0]!.at).toBe(5);
  });
});

describe('lastPhrase', () => {
  it('starts after the last silence longer than the gap, counting notes held across it', () => {
    const notes = [note(60, 0, 0.5), note(62, 5, 9), note(64, 6, 6.5), note(65, 8.5, 9), note(67, 9.5, 10)];
    // 0.5 to 5 is a silence of 4.5 s; the long 62 covers the rest.
    expect(lastPhrase(notes, 2, 20).map((n) => n.pitch)).toEqual([62, 64, 65, 67]);
    expect(lastPhrase(notes, 0.4, 20).map((n) => n.pitch)).toEqual([67]);
    expect(lastPhrase([], 2, 0)).toEqual([]);
  });
});

describe('capturedClip', () => {
  it('lands where it was played while the song played, from the bar of its first note', () => {
    // Played from beat 5.5 (bar 2) to beat 11: two bars of 4/4 starting at beat 4.
    const phrase = [note(60, 0, 0.5, 5.5, 6.5), note(64, 1, 3, 7, 11)];
    expect(capturedClip(phrase, 120, 4, 3, 11)).toEqual({ start: 4, bars: 2, notes: [{ pitch: 60, start: 1.5, length: 1, velocity: 0.8 }, { pitch: 64, start: 3, length: 4, velocity: 0.8 }] });
  });

  it('starts from its first note when the song was stopped, at the song tempo, and ends held notes now', () => {
    // At 120 a beat is half a second: notes at 10 s and 11.5 s are beats 0 and 3; the second is held until 12 s.
    const phrase = [note(60, 10, 10.25), note(67, 11.5, undefined)];
    expect(capturedClip(phrase, 120, 4, 12, null)).toEqual({ start: null, bars: 1, notes: [{ pitch: 60, start: 0, length: 0.5, velocity: 0.8 }, { pitch: 67, start: 3, length: 1, velocity: 0.8 }] });
  });

  it('makes it the first clip length that holds it, and nothing for no notes', () => {
    // A note starting in the fifth bar of 3/4 needs eight bars.
    const c = capturedClip([note(60, 0, 0.1), note(62, 6.1, 6.2)], 120, 3, 7, null)!;
    expect(c.bars).toBe(8);
    expect(capturedClip([], 120, 4, 0, null)).toBeNull();
  });
});
