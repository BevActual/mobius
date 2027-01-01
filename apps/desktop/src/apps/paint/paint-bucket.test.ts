import { describe, expect, it } from 'vitest';
import { bucketMask } from './paint-bucket';

/** A 6 × 6 white picture with a black ring (an outlined square) from 1 to 4. */
function ring(): Uint8ClampedArray {
  const d = new Uint8ClampedArray(6 * 6 * 4).fill(255);
  for (let y = 1; y <= 4; y++) for (let x = 1; x <= 4; x++) {
    if (x === 1 || x === 4 || y === 1 || y === 4) { const i = (y * 6 + x) * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
  }
  return d;
}

describe('bucketMask', () => {
  it('fills inside the line and stops at it', () => {
    const got = bucketMask(ring(), 6, 6, 2, 2, 32, 0)!;
    expect(got.box).toEqual({ x0: 2, y0: 2, x1: 4, y1: 4 });
    expect([...got.mask].filter(Boolean)).toHaveLength(4);
  });
  it('grows under the line by the gap', () => {
    const got = bucketMask(ring(), 6, 6, 2, 2, 32, 1)!;
    expect(got.box).toEqual({ x0: 1, y0: 1, x1: 5, y1: 5 });
  });
  it('fills nothing outside the picture', () => {
    expect(bucketMask(ring(), 6, 6, -1, 2, 32, 0)).toBeNull();
  });
});
