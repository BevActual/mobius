import { describe, expect, it } from 'vitest';
import { framed, framingAt, pointNear, readPoints, setFraming } from './cut-points';
import { moveAt, moveToPoints, parseCut, writeCut, type Shot } from './cut-format';
import { splitAt } from '../../apps/video/video-view';

const A = { at: 1, zoom: 1, x: 0.5, y: 0.5 }, B = { at: 3, zoom: 2, x: 0.75, y: 0.25 };
const shot: Shot = { id: 's1', clip: 'a.mp4', in: 1, out: 5, title: '' };

describe("a shot's own move", () => {
  it('stays before the first point and after the last, and glides between', () => {
    expect(framingAt([A, B], 0)).toEqual({ zoom: 1, x: 0.5, y: 0.5 });
    expect(framingAt([A, B], 9)).toEqual({ zoom: 2, x: 0.75, y: 0.25 });
    expect(framingAt([A, B], 2)).toEqual({ zoom: 1.5, x: 0.625, y: 0.375 });
    expect(framingAt([], 2)).toEqual({ zoom: 1, x: 0.5, y: 0.5 });
  });

  it('goes on through a point on the way, and never past one', () => {
    const pts = [{ at: 0, zoom: 1, x: 0.5, y: 0.5 }, { at: 1, zoom: 2, x: 0.5, y: 0.5 }, { at: 2, zoom: 3, x: 0.5, y: 0.5 }, { at: 3, zoom: 2, x: 0.5, y: 0.5 }];
    // Still moving at 1 s: as far either side of it.
    expect(framingAt(pts, 1.05).zoom - framingAt(pts, 0.95).zoom).toBeGreaterThan(0.05);
    for (let t = 0; t <= 3; t += 0.05) expect(framingAt(pts, t).zoom).toBeLessThanOrEqual(3);
  });

  it("never shows the picture's edge", () => {
    expect(framed({ zoom: 2, x: 0, y: 1 })).toEqual({ zoom: 2, x: 0.25, y: 0.75 });
    expect(framed({ zoom: 9, x: 0.5, y: 0.5 }).zoom).toBe(4);
    for (let t = 1; t <= 5; t += 0.1) {
      const m = moveAt({ ...shot, points: [{ at: 1, zoom: 1.2, x: 0, y: 0 }, { at: 2, zoom: 4, x: 1, y: 1 }, { at: 5, zoom: 1, x: 0.5, y: 0.5 }] }, t - 1);
      expect(Math.abs(m.x)).toBeLessThanOrEqual((m.scale - 1) / 2 + 1e-9);
      expect(Math.abs(m.y)).toBeLessThanOrEqual((m.scale - 1) / 2 + 1e-9);
    }
  });

  it('changes the point at the playhead, or puts a new one there', () => {
    expect(pointNear([A, B], 2.95)).toBe(B);
    expect(pointNear([A, B], 2)).toBeNull();
    expect(setFraming([A, B], 3.04, { zoom: 3 })).toEqual([A, { ...B, zoom: 3 }]);
    expect(setFraming([A, B], 2, { x: 0.6 }).map((p) => p.at)).toEqual([1, 2, 3]);
    // Pulled back out, a point off to the side comes to the middle again.
    expect(setFraming([A, B], 3, { zoom: 1 })[1]).toEqual({ at: 3, zoom: 1, x: 0.5, y: 0.5 });
  });

  it('is kept in the cut, in place of a ready-made move, and follows the speed, a trim and a split', () => {
    const file = { version: 1, shots: [{ ...shot, move: 'in', points: [B, { at: 'x' }, A] }] };
    const cut = parseCut(JSON.stringify(file));
    expect(cut.shots[0]).toEqual({ ...shot, points: [A, B] });
    expect(parseCut(writeCut(cut))).toEqual(cut);
    // Twice as fast, 1 film second in is 3 s into the clip.
    expect(moveAt({ ...cut.shots[0]!, speed: 2 }, 1)).toEqual({ scale: 2, x: -0.5, y: 0.5 });
    const halves = splitAt(cut, 1)!.cut.shots;
    expect(moveAt(halves[1]!, 0)).toEqual(moveAt(cut.shots[0]!, 1));
    expect(readPoints('junk')).toEqual([]);
  });

  it('starts from the ready-made move the shot had', () => {
    for (const move of ['in', 'out', 'left', 'right'] as const) {
      const was: Shot = { ...shot, move };
      const now: Shot = { ...shot, points: moveToPoints(was) };
      for (const dt of [0, 1, 2.5, 4]) for (const k of ['scale', 'x', 'y'] as const) expect(moveAt(now, dt)[k]).toBeCloseTo(moveAt(was, dt)[k], 2);
    }
    expect(moveToPoints(shot)).toEqual([{ at: 1, zoom: 1, x: 0.5, y: 0.5 }]);
  });
});
