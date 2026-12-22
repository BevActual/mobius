import { describe, expect, it } from 'vitest';
import { VOICE_RATE, bestStretch } from './recorded-voice';

/** Seconds of "talking" (a tone in 0.3 s bursts with short gaps) or a near-silent room, end to end. */
function sound(parts: Array<[seconds: number, level: number]>): Float32Array {
  const out: number[] = [];
  for (const [seconds, level] of parts) {
    for (let i = 0; i < seconds * VOICE_RATE; i++) {
      const gap = i % (0.35 * VOICE_RATE) > 0.3 * VOICE_RATE;
      out.push(level > 0 && !gap ? Math.sin(i / 20) * level : Math.sin(i * 1.7) * 0.0005);
    }
  }
  return Float32Array.from(out);
}
const rms = (s: Float32Array) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);

describe('the stretch a voice is made from', () => {
  it('is five seconds of talking, found between silences, at an even level', () => {
    const quiet = bestStretch(sound([[4, 0], [6, 0.02], [5, 0]]))!;
    const loud = bestStretch(sound([[1, 0], [6, 0.8], [2, 0]]))!;
    expect(quiet.length).toBe(5 * VOICE_RATE);
    expect(rms(quiet)).toBeGreaterThan(0.05);
    expect(Math.abs(rms(quiet) - rms(loud))).toBeLessThan(0.005);
    expect(Math.max(...quiet.map(Math.abs))).toBeLessThanOrEqual(0.95);
  });
  it('is all of a short recording, and nothing when there is too little talking', () => {
    expect(bestStretch(sound([[4, 0.3]]))!.length).toBe(4 * VOICE_RATE);
    expect(bestStretch(sound([[2, 0.3]]))).toBeNull();
    expect(bestStretch(sound([[9, 0], [1, 0.3], [9, 0]]))).toBeNull();
    expect(bestStretch(sound([[8, 0]]))).toBeNull();
    expect(bestStretch(new Float32Array(0))).toBeNull();
  });
});
