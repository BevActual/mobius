import { describe, expect, it } from 'vitest';
import { bowedShape, drumBars, driven, echoes, filterGain, HEARD, heightOfDb, dbOfHeight, hertzAt, overtones, placeOfHertz, pumpLevel, squeezed, stringShape, swellAt, vowelCurve } from './studio-faces';

const peakAt = (v: readonly number[]) => v.indexOf(Math.max(...v)) / (v.length - 1);

describe('the pictures of sounds', () => {
  it('spreads what is heard evenly by octave, and back', () => {
    expect(hertzAt(0)).toBe(HEARD.lo);
    expect(hertzAt(1)).toBeCloseTo(HEARD.hi);
    for (const hz of [40, 440, 9000]) expect(hertzAt(placeOfHertz(hz))).toBeCloseTo(hz);
    expect(placeOfHertz(5)).toBe(0);
  });

  it('draws a filter closing after its edge, with a peak at it when it rings', () => {
    expect(filterGain('lowpass', 100, 1000, 1)).toBeCloseTo(1, 1);
    expect(filterGain('lowpass', 8000, 1000, 1)).toBeLessThan(0.1);
    expect(filterGain('highpass', 100, 1000, 1)).toBeLessThan(0.1);
    expect(filterGain('lowpass', 1000, 1000, 6)).toBeGreaterThan(filterGain('lowpass', 1000, 1000, 1));
  });

  it('gives each wave its own overtones: a sine has one, a saw all of them', () => {
    expect(overtones('sine', 8).filter((v) => v > 0.3)).toHaveLength(1);
    expect(overtones('saw', 8).filter((v) => v > 0.05)).toHaveLength(8);
  });

  it('holds a string at both ends', () => {
    for (const shape of [stringShape(0.2, 0.3), bowedShape(0.3)]) {
      expect(shape[0]).toBeCloseTo(0);
      expect(shape[shape.length - 1]).toBeCloseTo(0);
    }
  });

  it('ducks on the beat and is back at the end of its length', () => {
    expect(pumpLevel(0, 0.8, 0.5)).toBeCloseTo(0.2);
    expect(pumpLevel(0.5, 0.8, 0.5)).toBe(1);
    expect(pumpLevel(0.9, 0.8, 0.5)).toBe(1);
  });

  it('draws echoes fading, side to side when they bounce', () => {
    const bounce = echoes({ left: 2, right: 2, feedback: 0.5, pingpong: true, span: 16 });
    expect(bounce.slice(0, 3).map((e) => e.side)).toEqual(['left', 'right', 'left']);
    expect(bounce[1]!.level).toBeLessThan(bounce[0]!.level);
    expect(echoes({ left: 2, right: 3, feedback: 0.5, pingpong: false, span: 16 }).some((e) => e.side === 'right')).toBe(true);
    // A repeat time of nothing must not draw forever.
    expect(echoes({ left: 0, right: 0, feedback: 1, pingpong: false, span: 16 })).toEqual([]);
  });

  it('squeezes only what is over the line', () => {
    expect(squeezed(-30, -18, 4)).toBe(-30);
    expect(squeezed(-10, -18, 4)).toBe(-16);
    expect(dbOfHeight(heightOfDb(-24))).toBeCloseTo(-24);
  });

  it('keeps a driven wave inside, and turns it over evenly', () => {
    expect(Math.abs(driven(1, 24, 1))).toBeLessThanOrEqual(1.0001);
    expect(driven(-0.4, 12, 0.3)).toBeCloseTo(-driven(0.4, 12, 0.3));
  });

  it('swells in, holds, and dies away after the note', () => {
    expect(swellAt(0, 0.1, 0.3, 0.6)).toBe(0);
    expect(swellAt(0.4, 0.1, 0.3, 0.6)).toBe(1);
    expect(swellAt(1.2, 0.1, 0.3, 0.6)).toBeLessThan(0.1);
  });

  it('draws a different mouth for each vowel', () => {
    expect(peakAt(vowelCurve('oo', 'oo', 0, 0, 0.5))).toBeLessThan(peakAt(vowelCurve('ah', 'ah', 0, 0, 0.5)));
  });

  it('draws a closed hat shorter than a crash, and both longer when the kit rings longer', () => {
    const ring = (bars: readonly number[]) => bars.reduce((a, b) => a + b, 0);
    expect(ring(drumBars(42))).toBeLessThan(ring(drumBars(49)));
    expect(ring(drumBars(38, 2))).toBeGreaterThan(ring(drumBars(38)));
    expect(drumBars(99).every((v) => v > 0 && v <= 1)).toBe(true);
  });
});
