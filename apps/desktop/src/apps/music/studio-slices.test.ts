import { describe, expect, it } from 'vitest';
import { beatSlices, peaksSeconds, regionSlices, slicesFor, slicesInOrder, transientSlices } from './studio-slices';
import { readSampler } from './song-format';
import type { Peaks } from './studio-wave';

/** Peaks of a sound with a hit every `every` seconds: loud at the hit, fading to quiet before the next. */
function hits(seconds: number, every: number, quiet = 0.02): Peaks {
  const rate = 48_000, per = 240;
  const n = Math.round((seconds * rate) / per);
  const peaks: [number, number][] = Array.from({ length: n }, (_, i) => {
    const t = (i * per) / rate;
    const since = t % every;
    const v = Math.max(quiet, 0.9 * Math.exp(-since * 20));
    return [-v, v];
  });
  return { rate, per, peaks };
}

describe('slices', () => {
  it('cuts into equal parts and at beat divisions, at most 64', () => {
    expect(regionSlices(0, 2, 4)).toEqual([0, 0.5, 1, 1.5]);
    // A sixteenth at 120 is 0.125 s.
    expect(beatSlices(0.5, 1, 120, 0.25)).toEqual([0.5, 0.625, 0.75, 0.875]);
    expect(beatSlices(0, 100, 120, 0.125)).toHaveLength(64);
  });

  it('finds the hits, more of them the higher the sensitivity', () => {
    const p = hits(2, 0.25);
    expect(peaksSeconds(p)).toBe(2);
    const found = transientSlices(p, 0, 2, 0.5);
    expect(found).toHaveLength(8);
    found.forEach((t, k) => expect(Math.abs(t - k * 0.25)).toBeLessThan(0.011));
    // A quieter hit between: only found when more sensitive.
    const p2 = hits(1, 0.5);
    for (let i = 0; i < p2.peaks.length; i++) { const t = (i * p2.per) / p2.rate; if (t >= 0.25 && t < 0.3) { const v = 0.15 * Math.exp(-(t - 0.25) * 20); p2.peaks[i] = [-Math.max(v, 0.02), Math.max(v, 0.02)]; } }
    expect(transientSlices(p2, 0, 1, 0.1)).toHaveLength(2);
    expect(transientSlices(p2, 0, 1, 0.95).length).toBeGreaterThan(2);
  });

  it('follows the sampler settings, and plays the slices back in order at the song tempo', () => {
    const p = hits(1, 0.25);
    expect(slicesFor({ file: 'a.wav', mode: 'slice', sliceBy: 'region', regions: 2 }, p, 1, 120)).toEqual([0, 0.5]);
    expect(slicesFor({ file: 'a.wav', mode: 'slice', sliceBy: 'beat', division: 1, start: 0.25 }, p, 1, 120)).toEqual([0.25, 0.75]);
    expect(slicesFor({ file: 'a.wav', mode: 'slice', sliceBy: 'manual', slices: [0, 0.4] }, p, 1, 120)).toEqual([0, 0.4]);
    // At 120 a beat is half a second: slices at 0, 0.25 and 0.75 of a 1 s region.
    expect(slicesInOrder([0, 0.25, 0.75], 1, 120)).toEqual([
      { pitch: 36, start: 0, length: 0.5, velocity: 1 }, { pitch: 37, start: 0.5, length: 1, velocity: 1 }, { pitch: 38, start: 1.5, length: 0.5, velocity: 1 }]);
  });

  it('reads a slicing sampler from the song, slices in order and kept within 64', () => {
    const s = readSampler({ file: 'a.wav', mode: 'slice', slices: [0.5, 0, 0.5, -1, 'x'], sliceBy: 'beat', division: 0.25, playback: 'thru', regions: 999 });
    expect(s).toEqual({ file: 'a.wav', mode: 'slice', slices: [0, 0.5], sliceBy: 'beat', division: 0.25, playback: 'thru', regions: 64 });
    expect(readSampler({ file: 'a.wav', mode: 'oneshot', slices: [1] })).toEqual({ file: 'a.wav', mode: 'oneshot' });
  });
});
