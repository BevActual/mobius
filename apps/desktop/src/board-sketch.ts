import { boundsOf, freshItemId, isBoxed, thinPoints, type Board, type BoardColor, type Boxed, type Rect } from './board-format';

/**
 * A sketch on the board turned into what it was meant to be: hold the pen still at the end of a stroke and a rough box,
 * oval or diamond becomes the real one, a loop around some notes a section that holds them, and a line from one thing to
 * another an arrow that stays joined to both. Worked out here, at once, with no model. Kept apart from the screen so it
 * can be tested. (Canvas has its own, paint-quickshape.ts, for brush strokes.)
 */
export type Sketch =
  | { kind: 'shape'; shape: 'rect' | 'ellipse' | 'diamond'; box: Rect }
  | { kind: 'section'; box: Rect; holds: number }
  | { kind: 'arrow'; from: string; to: string; bent: boolean }
  | { kind: 'line'; points: [[number, number], [number, number]] };

type Point = readonly [number, number];
const GAP = 24;

/** How far, as a share of the box, a loop's points lie from each outline that fills the same box. */
function misfit(points: readonly Point[], box: Rect): Record<'rect' | 'ellipse' | 'diamond', number> {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  let rect = 0, ellipse = 0, diamond = 0;
  for (const [px, py] of points) {
    const x = Math.abs(px - cx) / (box.w / 2), y = Math.abs(py - cy) / (box.h / 2);
    rect += Math.abs(Math.max(x, y) - 1);
    ellipse += Math.abs(Math.hypot(x, y) - 1);
    diamond += Math.abs(x + y - 1) / Math.SQRT2;
  }
  return { rect: rect / points.length, ellipse: ellipse / points.length, diamond: diamond / points.length };
}

/** Points the same distance apart along a stroke, so a corner the pen slowed at does not count for more. */
function evenly(points: readonly Point[], n = 96): Point[] {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  const total = at[at.length - 1]!;
  const out: Point[] = [];
  for (let k = 0, i = 1; k < n; k++) {
    const want = (total * k) / (n - 1);
    while (i < points.length - 1 && at[i]! < want) i++;
    const span = at[i]! - at[i - 1]! || 1, t = Math.min(1, (want - at[i - 1]!) / span), a = points[i - 1]!, b = points[i]!;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** The thing at a point, or just beside it (`reach` away); the topmost where several are, and never a section. */
function thingAt(board: Board, [x, y]: Point, reach: number): Boxed | null {
  const off = (b: Rect) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
  let best: Boxed | null = null, near = reach;
  for (const it of board.items) if (isBoxed(it) && it.type !== 'section' && off(it) <= near) { best = it; near = off(it); }
  return best;
}

/** What a stroke was meant to be, or null when it is only a scribble. `scale` is how many board units a screen pixel is. */
export function readSketch(board: Board, points: readonly Point[], scale = 1): Sketch | null {
  if (points.length < 2) return null;
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  if (length < 24 * scale) return null;
  const a = points[0]!, b = points[points.length - 1]!;
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  const span = Math.hypot(box.w, box.h), gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // A loop: it comes back to about where it began, having gone around rather than there and back.
  if (gap < span * 0.25 && length > span * 1.8 && Math.min(box.w, box.h) > span * 0.12) {
    const held = board.items.filter((x) => { const r = isBoxed(x) ? boundsOf(x) : null; return r && r.x + r.w / 2 > box.x && r.x + r.w / 2 < box.x + box.w && r.y + r.h / 2 > box.y && r.y + r.h / 2 < box.y + box.h && r.w <= box.w * 1.1 && r.h <= box.h * 1.1; }).map((x) => boundsOf(x)!);
    if (held.length) {
      const x0 = Math.min(box.x, ...held.map((r) => r.x - GAP)), y0 = Math.min(box.y, ...held.map((r) => r.y - GAP));
      const x1 = Math.max(box.x + box.w, ...held.map((r) => r.x + r.w + GAP)), y1 = Math.max(box.y + box.h, ...held.map((r) => r.y + r.h + GAP));
      return { kind: 'section', holds: held.length, box: round({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }) };
    }
    const off = misfit(evenly(points), box);
    const shape = (Object.keys(off) as (keyof typeof off)[]).sort((p, q) => off[p] - off[q])[0]!;
    if (off[shape] > 0.2) return null;
    return { kind: 'shape', shape, box: round({ ...box, w: Math.max(24, box.w), h: Math.max(24, box.h) }) };
  }
  // How far the stroke strays from the straight way between its ends.
  const bow = Math.max(...points.map((p) => Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / (gap || 1)));
  const from = thingAt(board, a, 28 * scale), to = thingAt(board, b, 28 * scale);
  if (from && to && from.id !== to.id && length < gap * 2.2) return { kind: 'arrow', from: from.id, to: to.id, bent: bow > gap * 0.16 };
  if (bow > gap * 0.16 || length > gap * 1.35) return null;
  return { kind: 'line', points: [[Math.round(a[0]), Math.round(a[1])], [Math.round(b[0]), Math.round(b[1])]] };
}

const round = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

/** Puts a sketch on the board as the real thing, in the pen's color, and gives its id. */
export function addSketch(board: Board, sketch: Sketch, paint: BoardColor): string {
  if (sketch.kind === 'arrow') {
    const id = freshItemId(board, 'arrow');
    board.items.push({ id, type: 'arrow', from: sketch.from, to: sketch.to, text: '', ...(sketch.bent ? { route: 'curve' } : {}) });
    return id;
  }
  if (sketch.kind === 'line') {
    const id = freshItemId(board, 'ink');
    board.items.push({ id, type: 'ink', color: paint, points: thinPoints(sketch.points) });
    return id;
  }
  if (sketch.kind === 'section') {
    const id = freshItemId(board, 'section');
    // Behind everything, as the Section tool puts one.
    board.items.unshift({ id, type: 'section', ...sketch.box, color: paint === 'ink' ? 'grey' : paint, text: 'Section' });
    return id;
  }
  const id = freshItemId(board, 'shape');
  board.items.push({ id, type: 'shape', shape: sketch.shape, ...sketch.box, color: paint === 'ink' ? 'white' : paint, text: '' });
  return id;
}

/** What it says when a sketch turns into the real thing, for a screen reader. */
export const sketchSays = (s: Sketch): string => (s.kind === 'arrow' ? 'Arrow' : s.kind === 'line' ? 'Straight line' : s.kind === 'section' ? `Section around ${s.holds} ${s.holds === 1 ? 'item' : 'items'}` : s.shape === 'rect' ? 'Box' : s.shape === 'ellipse' ? 'Oval' : 'Diamond');
