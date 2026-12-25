import { describe, expect, it } from 'vitest';
import type { Shape } from './cad-format';
import { dimsOf, drawDims } from './cad-dims';
import { framing, VIEWS } from './cad-view';

const box = { id: 's1', name: 'Plate', kind: 'box', op: 'add', at: [0, 0, 0], size: [60, 40, 20] } as Shape;
const from = (view: keyof typeof VIEWS) => framing([-30, -20, 0], [30, 20, 20], VIEWS[view], 1.5);

describe('the chosen shape’s sizes beside it', () => {
  it('shows a box’s three sizes from above a corner, and only the two that face the person from the front', () => {
    expect(drawDims(box, from('3d'), 900, 600).map((d) => [d.id, d.value])).toEqual([['width', 60], ['depth', 40], ['height', 20]]);
    expect(drawDims(box, from('front'), 900, 600).map((d) => d.id)).toEqual(['width', 'height']);
  });
  it('stands each line outside the shape: the width below it, the height at its right', () => {
    const [width, height] = drawDims(box, from('front'), 900, 600);
    expect(width!.at[1]).toBeGreaterThan(width!.from[1]);
    expect(height!.at[0]).toBeGreaterThan(height!.from[0]);
    // 60 across is three times 20 up, on screen too.
    const long = (d: typeof width) => Math.hypot(d!.b[0] - d!.a[0], d!.b[1] - d!.a[1]);
    expect(long(width) / long(height)).toBeCloseTo(3, 0);
  });
  it('keeps the one being typed in, however short the shape gets', () => {
    const flat = { ...box, size: [60, 40, 0.1] } as Shape;
    expect(drawDims(flat, from('front'), 900, 600).map((d) => d.id)).toEqual(['width']);
    expect(drawDims(flat, from('front'), 900, 600, 'height').map((d) => d.id)).toEqual(['width', 'height']);
  });
  it('measures round shapes across, and writes back the radius', () => {
    const post = { ...box, kind: 'cylinder', r: 10, h: 20 } as Shape;
    const across = dimsOf(post)[0]!;
    expect([across.mark, across.value]).toEqual(['⌀', 20]);
    across.set(post, 30);
    expect(post.r).toBe(15);
    expect(dimsOf({ ...box, kind: 'mesh' } as Shape)).toEqual([]);
  });
});
