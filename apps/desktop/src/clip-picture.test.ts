import { describe, expect, it } from 'vitest';
import { addOverlay, changeDrawn, drawnRect, parseCut, pullCorner, writeCut, type Cut, type Overlay } from './cut-format';
import { frameOf } from './clip-picture';
import { movingLayers } from './paint-clip';
import { clipLabel, paintClip, paintOf, renamedIn } from './paint-link';

const film: Cut = { version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 10, title: '' }] };
const over = (more: Partial<Overlay> = {}): Overlay => ({ id: 'v1', clip: '@paint/Fox', at: 0, in: 0, out: 2, place: 'full', volume: 0, ...more });
const layer = (id: string, more: object = {}) => ({ id, name: id, visible: true, opacity: 1, ...more });

describe('a Paint animation in a film', () => {
  it('is named by its picture', () => {
    expect([paintOf('@paint/The leap'), paintOf('a.mp4'), paintOf('@paint/')]).toEqual(['The leap', null, null]);
    expect([clipLabel(paintClip('Fox')), clipLabel('a.mp4')]).toEqual(['Fox', 'a.mp4']);
  });

  it('is kept in the cut with where and how it plays, and nothing that is plain', () => {
    const put = addOverlay(film, paintClip('Fox'), 1, 2, 'full', { shadow: true })!;
    const there = changeDrawn(put.cut, put.id, { scale: 0.5, x: 0.1, y: -0.2, loop: true, whole: true });
    expect(parseCut(writeCut(there)).overlays).toEqual([{ ...over({ at: 1 }), scale: 0.5, x: 0.1, y: -0.2, loop: true, shadow: true, whole: true }]);
    const plain = changeDrawn(there, put.id, { scale: 1, x: 0, y: 0, loop: false, shadow: false, whole: false });
    expect(parseCut(writeCut(plain)).overlays).toEqual([over({ at: 1 })]);
    // A file's own nonsense is brought into range.
    expect(parseCut(JSON.stringify({ ...film, overlays: [{ ...over(), scale: 900, x: 'left', y: -50 }] })).overlays![0]).toMatchObject({ scale: 4, y: -2 });
  });

  it('follows a picture given a new name', () => {
    const cut = { ...film, overlays: [over(), over({ id: 'v2', clip: 'b.mp4' })] };
    expect(renamedIn(cut, 'Fox', 'Vixen').overlays!.map((v) => v.clip)).toEqual(['@paint/Vixen', 'b.mp4']);
    expect(renamedIn(cut, 'Hare', 'Vixen')).toBe(cut);
  });

  it('is sized by a corner with the corner across from it held still', () => {
    const box = { x: 0.2, y: 0.3, w: 0.4, h: 0.2 };
    const corners = (v: Overlay) => { const r = drawnRect(v, 16 / 9, 1600, 900); return { l: r.x + box.x * r.w, t: r.y + box.y * r.h, r: r.x + (box.x + box.w) * r.w, b: r.y + (box.y + box.h) * r.h }; };
    const was = over({ x: 0.1, y: 0.05 }), before = corners(was);
    const big = corners({ ...was, ...pullCorner(was, 16 / 9, box, 'br', 640, 180, 1600, 900) });
    expect(big.l).toBeCloseTo(before.l, 0);
    expect(big.t).toBeCloseTo(before.t, 0);
    expect(big.r - big.l).toBeCloseTo((before.r - before.l) * 2, 0);
    const small = corners({ ...was, ...pullCorner(was, 16 / 9, box, 'tl', 320, 90, 1600, 900) });
    expect(small.r).toBeCloseTo(before.r, 0);
    expect(small.b).toBeCloseTo(before.b, 0);
    expect(small.r - small.l).toBeCloseTo((before.r - before.l) / 2, 0);
  });

  it('shows each frame at its time, then holds the last or starts again', () => {
    expect([0, 0.04, 0.08, 1.99, 5].map((t) => frameOf(t, 24, 48))).toEqual([1, 1, 2, 48, 48]);
    expect([2, 2.05, 5].map((t) => frameOf(t, 24, 48, true))).toEqual([1, 2, 25]);
    // Every frame's own start, to the hundredth of a second as a cut keeps it.
    expect(Array.from({ length: 24 }, (_, i) => frameOf(i / 24, 24, 48))).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  it('leaves the still layers out, but not one clipped to a drawing', () => {
    const cel = { at: 1, hold: 2 };
    const layers = [layer('Shade', { clip: true }), layer('Fox', { cel }), layer('Leaves', { clip: true }), layer('Trees'), layer('Dust', { cel }), layer('Paper')];
    expect(movingLayers(layers).map((l) => l.id)).toEqual(['Shade', 'Fox', 'Dust']);
  });
});
