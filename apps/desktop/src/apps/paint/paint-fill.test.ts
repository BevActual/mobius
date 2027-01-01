import { describe, expect, it } from 'vitest';
import { fillName, fillRegion } from './paint-fill';

describe('paint generative fill', () => {
  it('sends the selection with room round it, kept inside the picture and no bigger than the model takes', () => {
    expect(fillRegion({ x: 100, y: 100, w: 40, h: 20 }, 1000, 800, 1536)).toEqual({ x: 68, y: 68, w: 104, h: 84, sw: 104, sh: 84 });
    expect(fillRegion({ x: 0, y: 0, w: 4000, h: 1000 }, 4000, 3000, 1536)).toMatchObject({ x: 0, y: 0, w: 4000, h: 3000, sw: 1536, sh: 1152 });
  });
  it('names the layer by what was asked', () => {
    expect(fillName('  a small   red boat ')).toBe('Fill: a small red boat');
    expect(fillName('')).toBe('Fill: removed');
    expect(fillName('x'.repeat(100))).toHaveLength(60);
  });
});
