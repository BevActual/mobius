import { describe, expect, it } from 'vitest';
import { panned, pictureBox, zoomed } from './publish-crop';

// A frame 80 by 60 with a picture twice as wide as it is tall: it covers the frame at 120 by 60.
const frame = { w: 80, h: 60 };
const wide = { w: 2000, h: 1000 };

describe('a picture cropped by hand', () => {
  it('lies over its frame, middle to middle, until it is moved', () => {
    expect(pictureBox(frame, wide)).toEqual({ x: -20, y: 0, w: 120, h: 60 });
    expect(pictureBox({ ...frame, zoom: 2, focus: { x: 0, y: 1 } }, wide)).toEqual({ x: 0, y: -60, w: 240, h: 120 });
    expect(pictureBox({ ...frame, fit: 'fit' }, wide)).toEqual({ x: 0, y: 10, w: 80, h: 40 });
  });

  it('follows the pointer, and stops when its edge meets the frame', () => {
    const moved = { ...frame, ...panned(frame, wide, 10, 25) };
    expect(pictureBox(moved, wide).x).toBeCloseTo(-10, 1);
    // It is exactly as tall as the frame, so there is nowhere to go up or down.
    expect(moved.focus?.y).toBe(0.5);
    expect(panned(frame, wide, 500, 0).focus).toEqual({ x: 0, y: 0.5 });
    expect(panned(frame, wide, -500, 0).focus).toEqual({ x: 1, y: 0.5 });
  });

  it('zooms about the pointer, between whole and five times', () => {
    const at = { x: 60, y: 15 };
    const under = (it: typeof frame) => { const b = pictureBox(it, wide); return [(at.x - b.x) / b.w, (at.y - b.y) / b.h]; };
    const near = { ...frame, ...zoomed(frame, wide, 2, at) };
    expect(near.zoom).toBe(2);
    under(near).forEach((v, i) => expect(v).toBeCloseTo(under(frame)[i]!, 2));
    expect(zoomed(near, wide, 9).zoom).toBe(5);
    expect(zoomed(near, wide, 0.1).zoom).toBeUndefined();
  });
});
