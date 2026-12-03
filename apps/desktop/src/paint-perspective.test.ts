import { describe, expect, it } from 'vitest';
import { PERSPECTIVE_OFF, guidesOf, nearestGuide, onGuide, perspectiveGuides, pointsIn, readPerspective, withKind } from './paint-perspective';

describe('perspective guides', () => {
  it('each kind starts with its points, keeping ones already placed', () => {
    const one = withKind(PERSPECTIVE_OFF, 'one');
    expect(one.points).toHaveLength(1);
    const moved = { ...one, points: [{ x: 0.3, y: 0.2 }] };
    const two = withKind(moved, 'two');
    expect(two.points).toEqual([{ x: 0.3, y: 0.2 }, { x: 0.92, y: 0.42 }]);
    expect(withKind(two, 'three').points).toHaveLength(3);
    expect(withKind(two, 'off').points).toEqual([]);
    expect(pointsIn(two, 1000, 500)).toEqual([{ x: 300, y: 100 }, { x: 920, y: 210 }]);
  });

  it('reads back what was stored, and puts odd values right', () => {
    expect(readPerspective(null)).toEqual(PERSPECTIVE_OFF);
    expect(readPerspective({ kind: 'nope' }).kind).toBe('off');
    const p = readPerspective({ kind: 'two', points: [{ x: 9, y: 0.5 }, 'x'], snap: false });
    expect(p).toEqual({ kind: 'two', points: [{ x: 3, y: 0.5 }, { x: 0.92, y: 0.42 }], snap: false });
  });

  it('draws a horizon and a fan of lines from each point', () => {
    const lines = perspectiveGuides(withKind(PERSPECTIVE_OFF, 'two'), 100, 100);
    expect(lines).toHaveLength(1 + 2 * 24);
    // The 2-point horizon runs through both points.
    const [x1, y1, x2, y2] = lines[0]!;
    expect(Math.abs((y2 - y1) / (x2 - x1))).toBeLessThan(1e-9);
    expect(perspectiveGuides(PERSPECTIVE_OFF, 100, 100)).toEqual([]);
  });

  it('a stroke keeps to the guide nearest the way it went', () => {
    const p = { kind: 'one' as const, points: [{ x: 0.5, y: 0.5 }], snap: true };
    const guides = guidesOf(p, 200, 200);
    // From the top left, heading roughly at the centre: on the line to the vanishing point.
    const from = { x: 0, y: 0 };
    const towards = nearestGuide(guides, from, { x: 10, y: 12 })!;
    expect(towards).toEqual({ kind: 'point', x: 100, y: 100 });
    const on = onGuide(towards, from, { x: 50, y: 70 });
    expect(on.x).toBeCloseTo(on.y, 9);
    expect(on.x).toBeCloseTo(60, 9);
    // Mostly sideways: straight across, in 1-point perspective.
    const across = nearestGuide(guides, from, { x: 20, y: 2 })!;
    expect(across).toEqual({ kind: 'dir', dx: 1, dy: 0 });
    expect(onGuide(across, from, { x: 80, y: 9 })).toEqual({ x: 80, y: 0 });
    // Mostly downwards: straight down.
    expect(nearestGuide(guides, from, { x: 1, y: 30 })).toEqual({ kind: 'dir', dx: 0, dy: 1 });
    // Three-point has only its points.
    expect(guidesOf(withKind(PERSPECTIVE_OFF, 'three'), 100, 100).every((g) => g.kind === 'point')).toBe(true);
    expect(nearestGuide(guides, from, from)).toBeNull();
  });
});
