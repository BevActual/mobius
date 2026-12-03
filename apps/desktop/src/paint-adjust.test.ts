import { describe, expect, it } from 'vitest';
import { adjustPixels, isPlainAdjust, plainAdjust, readAdjust } from './paint-adjust';

describe('paint adjustment layers', () => {
  it('reads settings from a file, each checked and kept in range', () => {
    expect(readAdjust('{"exposure":40,"contrast":-300,"tint":"x","saturation":12}')).toEqual({ ...plainAdjust(), exposure: 40, contrast: -100, saturation: 12 });
    expect(readAdjust('not json')).toBeNull();
    expect(readAdjust('[1]')).toBeNull();
    expect(isPlainAdjust(readAdjust('{}')!)).toBe(true);
  });

  it('changes the colour of pixels that are there and leaves see-through ones alone', () => {
    const px = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 0]);
    adjustPixels(px, { ...plainAdjust(), exposure: 50 });
    expect(px[0]).toBe(200);
    expect(px[3]).toBe(255);
    expect([...px.slice(4)]).toEqual([100, 100, 100, 0]);
    const grey = new Uint8ClampedArray([200, 80, 40, 255]);
    adjustPixels(grey, { ...plainAdjust(), saturation: -100 });
    expect(Math.abs(grey[0]! - grey[2]!)).toBeLessThanOrEqual(1);
  });

  it('does nothing when every slider is at zero', () => {
    const px = new Uint8ClampedArray([1, 2, 3, 4]);
    adjustPixels(px, plainAdjust());
    expect([...px]).toEqual([1, 2, 3, 4]);
  });
});
