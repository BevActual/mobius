import { describe, expect, it } from 'vitest';
import { standsAbove } from './live-foot';

const at = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
describe('where the Live bar stands', () => {
  it('is at its own place when nothing is at the foot, or only beside it or hidden', () => {
    expect(standsAbove([], 1200, 800)).toBe(0);
    expect(standsAbove([at(0, 740, 200, 784), at(0, 0, 0, 0), at(300, 60, 900, 104)], 1200, 800)).toBe(0);
  });

  it('is above the tallest thing at the foot, and never higher than half the window', () => {
    // Its foot is 12 px over the top of a field that begins 62 px from the bottom.
    expect(standsAbove([at(320, 738, 880, 784)], 1200, 800) + 20).toBe(74);
    expect(standsAbove([at(320, 738, 880, 784), at(48, 700, 1152, 764)], 1200, 800) + 20).toBe(112);
    expect(standsAbove([at(320, 200, 880, 784)], 1200, 800) + 20).toBe(412);
  });
});
