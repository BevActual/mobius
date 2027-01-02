/**
 * QuickShape, as Procreate's: draw a line or a loop and hold the pen still at its end, and the stroke becomes a clean
 * straight line, ellipse or box. Kept apart from the screen so it can be tested.
 */
export type QuickShape = { kind: 'line'; x0: number; y0: number; x1: number; y1: number } | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number } | { kind: 'box'; x0: number; y0: number; x1: number; y1: number };

/** How long the pen must rest at the end of a stroke, in ms. */
export const HOLD_MS = 550;
/** How far (screen pixels) the pen may wander while resting. */
export const HOLD_SLOP = 4;

/**
 * The shape a stroke was meant to be: when it comes back near where it began (a loop), a box if it kept to the sides of
 * the box around it better than to the ellipse inside that, and else the ellipse; otherwise a straight
 * line from its start to its end. Null for a stroke too short to mean anything (under `min` long).
 */
export function quickShape(points: readonly { x: number; y: number }[], min = 8): QuickShape | null {
  if (points.length < 2) return null;
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  if (length < min) return null;
  const a = points[0]!, b = points[points.length - 1]!;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const span = Math.hypot(x1 - x0, y1 - y0);
  // A loop: the ends close together, and the stroke went well around (much longer than the gap between its ends).
  const gap = Math.hypot(b.x - a.x, b.y - a.y);
  if (gap < span * 0.25 && length > span * 1.8) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(1, (x1 - x0) / 2), ry = Math.max(1, (y1 - y0) / 2);
    // Each place as a share of the way from the middle to a side: 1 on the box is its larger share, on the ellipse their hypotenuse.
    let box = 0, oval = 0;
    for (let i = 1; i < points.length; i++) {
      const p = points[i]!, run = Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y), u = Math.abs(p.x - cx) / rx, v = Math.abs(p.y - cy) / ry;
      box += run * Math.abs(1 - Math.max(u, v)); oval += run * Math.abs(1 - Math.hypot(u, v));
    }
    if (box < oval) return { kind: 'box', x0, y0, x1, y1 };
    return { kind: 'ellipse', cx, cy, rx, ry };
  }
  return { kind: 'line', x0: a.x, y0: a.y, x1: b.x, y1: b.y };
}

/** Points along a shape, about `step` apart, for the brush to follow (an ellipse or a box comes back to where it began). */
export function shapePath(s: QuickShape, step = 2): { x: number; y: number }[] {
  if (s.kind === 'line') {
    const n = Math.max(1, Math.ceil(Math.hypot(s.x1 - s.x0, s.y1 - s.y0) / step));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: s.x0 + ((s.x1 - s.x0) * i) / n, y: s.y0 + ((s.y1 - s.y0) * i) / n }));
  }
  if (s.kind === 'box') {
    const corners = [[s.x0, s.y0], [s.x1, s.y0], [s.x1, s.y1], [s.x0, s.y1], [s.x0, s.y0]] as const;
    return corners.slice(1).flatMap(([x1, y1], i) => shapePath({ kind: 'line', x0: corners[i]![0], y0: corners[i]![1], x1, y1 }, step).slice(i ? 1 : 0));
  }
  // Ramanujan's perimeter, for the number of points.
  const h = ((s.rx - s.ry) / (s.rx + s.ry)) ** 2;
  const around = Math.PI * (s.rx + s.ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  const n = Math.max(12, Math.ceil(around / step));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: s.cx + s.rx * Math.cos((2 * Math.PI * i) / n), y: s.cy + s.ry * Math.sin((2 * Math.PI * i) / n) }));
}

/** A line's end moved to `to` while the pen is still down (Procreate lets the snapped line be swung about); with
 *  `snap`, its angle keeps to steps of 15°. An ellipse or a box stays as it is. */
export function dragShape(s: QuickShape, to: { x: number; y: number }, snap = false): QuickShape {
  if (s.kind !== 'line') return s;
  if (!snap) return { ...s, x1: to.x, y1: to.y };
  const len = Math.hypot(to.x - s.x0, to.y - s.y0);
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(to.y - s.y0, to.x - s.x0) / step) * step;
  return { ...s, x1: s.x0 + Math.cos(angle) * len, y1: s.y0 + Math.sin(angle) * len };
}
