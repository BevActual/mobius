import { describe, expect, it } from 'vitest';
import { waveBars } from './video-wave';

describe('sound waveforms', () => {
  it('draws only the part that plays, scaled to the loudest moment', () => {
    const wave = { peaks: new Float32Array([0.2, 0.4, 0.8, 0.4]), duration: 4 };
    expect(waveBars(wave, 0, 4, 4)).toEqual([0.25, 0.5, 1, 0.5]);
    expect(waveBars(wave, 2, 4, 2)).toEqual([1, 0.5]);
    expect(waveBars(wave, 2, 2, 2)).toEqual([]);
  });
});
