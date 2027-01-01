/**
 * The Design canvas's geometry, kept apart from the screen so it can be tested: dragging a handle, snapping to the
 * edges and middles of what is nearby (with the guide lines to draw), lining layers up, and picking with a box.
 */
export interface Box { x: number; y: number; w: number; h: number }
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** A box from two corners, either way round. */
export function boxFrom(x0: number, y0: number, x1: number, y1: number): Box {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}

/** A box after dragging one of its handles by (dx, dy); Shift keeps its shape from a corner. Never smaller than `min`. */
export function resizeBox(b: Box, handle: Handle, dx: number, dy: number, keepRatio = false, min = 1): Box {
  let { x, y, w, h } = b;
  if (handle.includes('e')) w = b.w + dx;
  if (handle.includes('w')) { w = b.w - dx; x = b.x + dx; }
  if (handle.includes('s')) h = b.h + dy;
  if (handle.includes('n')) { h = b.h - dy; y = b.y + dy; }
  if (keepRatio && handle.length === 2 && b.w > 0 && b.h > 0) {
    const ratio = b.w / b.h;
    if (Math.abs(w / b.w) > Math.abs(h / b.h)) h = w / ratio; else w = h * ratio;
    if (handle.includes('w')) x = b.x + b.w - w;
    if (handle.includes('n')) y = b.y + b.h - h;
  }
  if (w < min) { if (handle.includes('w')) x = b.x + b.w - min; w = min; }
  if (h < min) { if (handle.includes('n')) y = b.y + b.h - min; h = min; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** A line to draw while snapping: vertical at `at` (x) or horizontal at `at` (y), from `from` to `to`. */
export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }

const xs = (b: Box) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b: Box) => [b.y, b.y + b.h / 2, b.y + b.h];

/**
 * How far to nudge a moving box so one of its edges or its middle lines up with an edge or middle of another box,
 * within `reach` on each axis, and the guides that show what it lined up with.
 */
export function snapBox(moving: Box, others: readonly Box[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  let best = { x: { d: reach + 1, at: 0 }, y: { d: reach + 1, at: 0 } };
  for (const o of others) {
    for (const a of xs(moving)) for (const t of xs(o)) { const d = t - a; if (Math.abs(d) < Math.abs(best.x.d)) best = { ...best, x: { d, at: t } }; }
    for (const a of ys(moving)) for (const t of ys(o)) { const d = t - a; if (Math.abs(d) < Math.abs(best.y.d)) best = { ...best, y: { d, at: t } }; }
  }
  const dx = Math.abs(best.x.d) <= reach ? best.x.d : 0;
  const dy = Math.abs(best.y.d) <= reach ? best.y.d : 0;
  const placed = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: Guide[] = [];
  if (Math.abs(best.x.d) <= reach) {
    const touching = others.filter((o) => xs(o).some((v) => Math.abs(v - best.x.at) < 0.5));
    guides.push({ axis: 'x', at: best.x.at, from: Math.min(placed.y, ...touching.map((o) => o.y)), to: Math.max(placed.y + placed.h, ...touching.map((o) => o.y + o.h)) });
  }
  if (Math.abs(best.y.d) <= reach) {
    const touching = others.filter((o) => ys(o).some((v) => Math.abs(v - best.y.at) < 0.5));
    guides.push({ axis: 'y', at: best.y.at, from: Math.min(placed.x, ...touching.map((o) => o.x)), to: Math.max(placed.x + placed.w, ...touching.map((o) => o.x + o.w)) });
  }
  return { dx, dy, guides };
}

export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** Where each box goes when lined up: along the edge or middle of `within` (the frame, for one layer) or of all of them. */
export function alignBoxes(boxes: readonly Box[], how: AlignHow, within?: Box): { x: number; y: number }[] {
  if (boxes.length === 0) return [];
  const area = within ?? {
    x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)),
    w: Math.max(...boxes.map((b) => b.x + b.w)) - Math.min(...boxes.map((b) => b.x)),
    h: Math.max(...boxes.map((b) => b.y + b.h)) - Math.min(...boxes.map((b) => b.y)),
  };
  return boxes.map((b) => {
    switch (how) {
      case 'left': return { x: area.x, y: b.y };
      case 'center': return { x: Math.round(area.x + (area.w - b.w) / 2), y: b.y };
      case 'right': return { x: area.x + area.w - b.w, y: b.y };
      case 'top': return { x: b.x, y: area.y };
      case 'middle': return { x: b.x, y: Math.round(area.y + (area.h - b.h) / 2) };
      case 'bottom': return { x: b.x, y: area.y + area.h - b.h };
    }
  });
}

/** Equal gaps between three or more boxes, across (`x`) or down (`y`); the first and last stay put. */
export function distributeBoxes(boxes: readonly Box[], axis: 'x' | 'y'): { x: number; y: number }[] {
  if (boxes.length < 3) return boxes.map((b) => ({ x: b.x, y: b.y }));
  const pos = (b: Box) => (axis === 'x' ? b.x : b.y);
  const size = (b: Box) => (axis === 'x' ? b.w : b.h);
  const order = boxes.map((b, i) => ({ b, i })).sort((a, c) => pos(a.b) - pos(c.b));
  const first = order[0]!.b, last = order[order.length - 1]!.b;
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - order.reduce((s, o) => s + size(o.b), 0)) / (order.length - 1);
  const out = boxes.map((b) => ({ x: b.x, y: b.y }));
  let at = pos(first);
  for (const o of order) {
    out[o.i] = axis === 'x' ? { x: Math.round(at), y: o.b.y } : { x: o.b.x, y: Math.round(at) };
    at += size(o.b) + gap;
  }
  return out;
}

/** Which boxes a picking box touches. */
export function boxesTouching<T extends Box>(items: readonly T[], pick: Box): T[] {
  return items.filter((b) => b.x < pick.x + pick.w && b.x + b.w > pick.x && b.y < pick.y + pick.h && b.y + b.h > pick.y);
}

/** The box around them all. */
export function around(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/**
 * The zoom and pan that show `box` in the middle of a view `w` by `h`, with `margin` around it on screen. Never closer
 * than `most` (so one small layer does not fill the screen) and never further out than 5%.
 */
export function zoomOnto(box: Box, w: number, h: number, margin = 40, most = 2): { zoom: number; pan: { x: number; y: number } } {
  const z = Math.max(0.05, Math.min(most, (w - margin * 2) / (box.w || 1), (h - margin * 2) / (box.h || 1)));
  const zoom = Math.round(z * 100) / 100;
  return { zoom, pan: { x: Math.round((w - box.w * zoom) / 2 - box.x * zoom), y: Math.round((h - box.h * zoom) / 2 - box.y * zoom) } };
}

/** What stands over the canvas while the Desk is on: the tools at its foot, and the card beside what is chosen. */
const FOOT = 76, CARD = 292;
/**
 * `zoomOnto` with the tools at the foot kept clear, and the card's place at the right too where the window has room for
 * both. A box small enough to miss the card in the middle stays in the middle.
 */
export function zoomClear(box: Box, w: number, h: number, most = 2): { zoom: number; pan: { x: number; y: number } } {
  const all = zoomOnto(box, w, h - FOOT, 40, most);
  const right = all.pan.x + (box.x + box.w) * all.zoom;
  return w < 900 || right <= w - CARD ? all : zoomOnto(box, w - CARD + 40, h - FOOT, 40, most);
}

/**
 * A resize of a layer that may be turned: the pointer's move is taken along the layer's own sides, and the box is
 * placed so the side or corner opposite the handle stays where it is on the canvas.
 */
export function turnedResize(t: { x: number; y: number; w: number; h: number; rotate?: number }, handle: Handle, dx: number, dy: number, keep: boolean) {
  if (!t.rotate) return resizeBox(t, handle, dx, dy, keep);
  const a = (t.rotate * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const next = resizeBox(t, handle, dx * cos + dy * sin, -dx * sin + dy * cos, keep);
  // The middle moved by c along the unturned sides; on the canvas it moves by c turned.
  const cx = next.x + next.w / 2 - (t.x + t.w / 2), cy = next.y + next.h / 2 - (t.y + t.h / 2);
  return { ...next, x: Math.round(next.x + cx * cos - cy * sin - cx), y: Math.round(next.y + cx * sin + cy * cos - cy) };
}

/** A move on the canvas taken along a turned layer's own sides. */
export function unturn(rotate: number | undefined, dx: number, dy: number): [number, number] {
  if (!rotate) return [dx, dy];
  const a = (rotate * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return [dx * cos + dy * sin, -dx * sin + dy * cos];
}

/** The columns (or rows) of a layout grid in a frame of size w by h, as boxes from its corner; none for a square grid. */
export function gridBoxes(g: { type: string; count?: number; gutter?: number; margin?: number }, w: number, h: number): Box[] {
  if (g.type !== 'columns' && g.type !== 'rows') return [];
  const count = Math.max(1, g.count ?? 1), gutter = g.gutter ?? 0, margin = g.margin ?? 0;
  const across = g.type === 'columns' ? w : h, other = g.type === 'columns' ? h : w;
  const size = Math.max(0, (across - margin * 2 - gutter * (count - 1)) / count);
  return Array.from({ length: count }, (_, i) => {
    const at = margin + i * (size + gutter);
    return g.type === 'columns' ? { x: at, y: 0, w: size, h: other } : { x: 0, y: at, w: other, h: size };
  });
}

/** A distance to show: along `axis` from `from` to `to`, drawn at `at` across. */
export interface Measure { axis: 'x' | 'y'; from: number; to: number; at: number }

/**
 * The distances between a picked box and another (Alt held over it, as Figma shows them): to each of its edges when
 * one holds the other, otherwise the gaps between them across and down, drawn through the middle of where they meet.
 */
export function distances(a: Box, b: Box): Measure[] {
  const holds = (o: Box, i: Box) => o.x <= i.x && o.y <= i.y && o.x + o.w >= i.x + i.w && o.y + o.h >= i.y + i.h;
  if (holds(b, a) || holds(a, b)) {
    const [o, i] = holds(b, a) ? [b, a] : [a, b];
    const cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    return [
      { axis: 'x' as const, from: o.x, to: i.x, at: cy }, { axis: 'x' as const, from: i.x + i.w, to: o.x + o.w, at: cy },
      { axis: 'y' as const, from: o.y, to: i.y, at: cx }, { axis: 'y' as const, from: i.y + i.h, to: o.y + o.h, at: cx },
    ].filter((m) => m.to - m.from > 0);
  }
  const mid = (lo1: number, hi1: number, lo2: number, hi2: number) => { const lo = Math.max(lo1, lo2), hi = Math.min(hi1, hi2); return lo <= hi ? (lo + hi) / 2 : (lo1 + hi1) / 2; };
  const out: Measure[] = [];
  const atY = mid(a.y, a.y + a.h, b.y, b.y + b.h), atX = mid(a.x, a.x + a.w, b.x, b.x + b.w);
  if (a.x + a.w <= b.x) out.push({ axis: 'x', from: a.x + a.w, to: b.x, at: atY });
  else if (b.x + b.w <= a.x) out.push({ axis: 'x', from: b.x + b.w, to: a.x, at: atY });
  if (a.y + a.h <= b.y) out.push({ axis: 'y', from: a.y + a.h, to: b.y, at: atX });
  else if (b.y + b.h <= a.y) out.push({ axis: 'y', from: b.y + b.h, to: a.y, at: atX });
  return out;
}

/** A step between ruler marks, in canvas px, that keeps them at least `gap` screen px apart. */
export function rulerStep(zoom: number, gap = 60): number {
  for (const s of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]) if (s * zoom >= gap) return s;
  return 10000;
}
