/**
 * A board is JSON, so other tools and the agent can read and change it:
 *
 *     { "version": 1,
 *       "items": [
 *         { "id": "s1", "type": "sticky", "x": 0, "y": 0, "w": 180, "h": 180, "color": "yellow", "text": "Walkable" },
 *         { "id": "b1", "type": "shape", "shape": "diamond", "x": 300, "y": 0, "w": 200, "h": 120, "color": "blue", "text": "Under $6k?" },
 *         { "id": "t1", "type": "text", "x": 0, "y": -80, "w": 400, "h": 40, "text": "Offsite", "size": 28 },
 *         { "id": "a1", "type": "arrow", "from": "s1", "to": "b1", "text": "then", "route": "elbow" },
 *         { "id": "i1", "type": "ink", "color": "ink", "points": [[0, 0], [10, 4], [22, 9]] }
 *       ] }
 *
 * Stickies, shapes and text sit where their x and y say, first drawn first; an arrow joins two of them by id and
 * follows them when they move, straight or, with `route`, in right angles ("elbow") or a curve ("curve"), and `"bend": [0, -120]` is how far its middle was pulled aside; ink is a pen line. Colours are names from `BOARD_COLORS`. Anything missing takes a
 * plain default, so a hand-written file still opens. A sticky or shape may carry `"votes": 3`, the dots it got in a
 * vote (FigJam's and Miro's dot voting), so whoever reads the file sees the result, and a sticky `"by": "Priya"`, who
 * wrote it.
 */
import { apartId } from '../../common/basics/apart-id';

export const BOARD_COLORS = {
  yellow: { fill: '#fff3a3', edge: '#e0c53b' },
  orange: { fill: '#ffd8a8', edge: '#e8963c' },
  pink: { fill: '#ffc9de', edge: '#e0679a' },
  green: { fill: '#c8f0c4', edge: '#4cad5a' },
  blue: { fill: '#c6e2ff', edge: '#3d8be0' },
  purple: { fill: '#ddd6ff', edge: '#7a6ae6' },
  grey: { fill: '#e8e8ed', edge: '#8e8e93' },
  white: { fill: '#ffffff', edge: '#c7c7cc' },
  ink: { fill: '#1d1d1f', edge: '#1d1d1f' },
} as const;
export type BoardColor = keyof typeof BOARD_COLORS;
export const COLOR_NAMES = Object.keys(BOARD_COLORS) as BoardColor[];
export type ShapeKind = 'rect' | 'ellipse' | 'diamond' | 'pill' | 'data' | 'database' | 'document';
/** Every shape, with its flowchart name: process, start/end, decision, input/output, database, document. */
export const SHAPE_KINDS: readonly ShapeKind[] = ['rect', 'ellipse', 'diamond', 'pill', 'data', 'database', 'document'];
/** A shape's outline drawn in a 100 by 100 box (stretched to the shape's size), for the shapes a box or oval can't draw. */
export const SHAPE_OUTLINES: Partial<Record<ShapeKind, string>> = {
  diamond: 'M50 1 99 50 50 99 1 50z',
  data: 'M18 1H99L82 99H1z',
  database: 'M1 12C1 -2 99 -2 99 12V88C99 102 1 102 1 88ZM1 12C1 26 99 26 99 12',
  document: 'M1 1H99V86C76 72 52 104 1 90Z',
};

/** `locked`: kept where it is, as FigJam's Lock: it cannot be moved, resized or deleted until unlocked. */
interface Base { id: string; locked?: boolean }
export interface Sticky extends Base { type: 'sticky'; x: number; y: number; w: number; h: number; color: BoardColor; text: string; votes?: number; /** Who wrote it, by the name they share with. */ by?: string }
export interface Shape extends Base { type: 'shape'; shape: ShapeKind; x: number; y: number; w: number; h: number; color: BoardColor; text: string; votes?: number }
export interface TextItem extends Base { type: 'text'; x: number; y: number; w: number; h: number; text: string; size: number }
/** A line between two items: solid or dashed, with a head at the end (default), both ends, or none. */
export type ArrowLine = 'solid' | 'dashed';
export type ArrowHeads = 'end' | 'both' | 'none';
/** How an arrow runs: straight from edge to edge, in right angles (elbow), or in a curve; the last two leave and meet a side at its middle. */
export type ArrowRoute = 'straight' | 'elbow' | 'curve';
export const ARROW_ROUTES: readonly { id: ArrowRoute; label: string }[] = [{ id: 'straight', label: 'Straight' }, { id: 'elbow', label: 'Elbow' }, { id: 'curve', label: 'Curved' }];
export interface Arrow extends Base { type: 'arrow'; from: string; to: string; text: string; line?: ArrowLine; heads?: ArrowHeads; route?: Exclude<ArrowRoute, 'straight'>; /** Pulled aside by hand: where its middle is, from halfway between the middles of the two it joins. */ bend?: [number, number] }
export interface Ink extends Base { type: 'ink'; color: BoardColor; points: [number, number][] }
/** A section: a titled area, drawn behind everything, that carries what sits inside it when it moves (FigJam's sections, Miro's frames). */
export interface Section extends Base { type: 'section'; x: number; y: number; w: number; h: number; color: BoardColor; text: string }
/** A picture: a file in the workspace (`src`, a workspace path), with an optional caption as its text. */
export interface Picture extends Base { type: 'image'; x: number; y: number; w: number; h: number; src: string; text: string }
export type BoardItem = Sticky | Shape | TextItem | Arrow | Ink | Section | Picture;
export type Boxed = Sticky | Shape | TextItem | Section | Picture;
export interface Board { version: 1; items: BoardItem[] }

/** The name this person shows as to those they share with, kept where they invite someone (Settings, Sync); empty until they gave one. */
export function ownName(): string {
  try { return window.localStorage.getItem('mobius.share.from')?.trim().slice(0, 80) ?? ''; } catch { return ''; }
}
/** How far a note leans, in degrees: a little, each its own way, and always the same for the same note. */
export function leanOf(id: string): number {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ((h % 13) - 6) / 6;
}

/** The most dots one item can hold. */
export const MAX_VOTES = 999;

const num = (v: unknown, fallback: number, min = -1_000_000, max = 1_000_000) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
const str = (v: unknown, fallback: string, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : fallback);
const color = (v: unknown, fallback: BoardColor): BoardColor => (typeof v === 'string' && v in BOARD_COLORS ? (v as BoardColor) : fallback);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const isBoxed = (item: BoardItem): item is Boxed => item.type === 'sticky' || item.type === 'shape' || item.type === 'text' || item.type === 'section' || item.type === 'image';

function readItem(v: unknown, i: number, taken: Set<string>): BoardItem | null {
  const o = obj(v);
  const type = o.type;
  let id = str(o.id, '', 40).trim() || `i${i + 1}`;
  while (taken.has(id)) id = `${id}-${i}`;
  const box = (w: number, h: number) => ({ x: num(o.x, 0), y: num(o.y, 0), w: num(o.w, w, 8, 20_000), h: num(o.h, h, 8, 20_000) });
  let item: BoardItem | null = null;
  if (type === 'sticky' || type === undefined) item = { id, type: 'sticky', ...box(180, 180), color: color(o.color, 'yellow'), text: str(o.text, '') };
  else if (type === 'shape') item = { id, type: 'shape', shape: SHAPE_KINDS.includes(o.shape as ShapeKind) ? o.shape as ShapeKind : 'rect', ...box(200, 120), color: color(o.color, 'white'), text: str(o.text, '') };
  else if (type === 'text') item = { id, type: 'text', ...box(320, 40), text: str(o.text, 'Text'), size: num(o.size, 20, 8, 200) };
  else if (type === 'arrow' && typeof o.from === 'string' && typeof o.to === 'string') {
    item = { id, type: 'arrow', from: o.from, to: o.to, text: str(o.text, '', 200) };
    if (o.line === 'dashed') item.line = 'dashed';
    if (o.heads === 'both' || o.heads === 'none') item.heads = o.heads;
    if (o.route === 'elbow' || o.route === 'curve') item.route = o.route;
    if (Array.isArray(o.bend) && o.bend.length === 2) { const bend: [number, number] = [num(o.bend[0], 0, -20_000, 20_000), num(o.bend[1], 0, -20_000, 20_000)]; if (bend[0] || bend[1]) item.bend = bend; }
  }
  else if (type === 'section') item = { id, type: 'section', ...box(640, 420), color: color(o.color, 'grey'), text: str(o.text, 'Section', 200) };
  else if (type === 'image' && typeof o.src === 'string' && o.src.trim() && !o.src.includes('..')) item = { id, type: 'image', ...box(320, 240), src: str(o.src, '', 500), text: str(o.text, '', 200) };
  else if (type === 'ink' && Array.isArray(o.points)) {
    const points = o.points.slice(0, 5000).filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number').map((p): [number, number] => [num(p[0], 0), num(p[1], 0)]);
    if (points.length >= 2) item = { id, type: 'ink', color: color(o.color, 'ink'), points };
  }
  if (item && o.locked === true) item.locked = true;
  if (item && (item.type === 'sticky' || item.type === 'shape')) { const v = num(o.votes, 0, 0, MAX_VOTES); if (v > 0) item.votes = v; }
  if (item?.type === 'sticky') { const by = str(o.by, '', 80).trim(); if (by) item.by = by; }
  if (item) taken.add(id);
  return item;
}

/** The board in a file, or why it cannot be read. Arrows to items that are not there are left out. */
export function parseBoard(text: string): { board: Board } | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text || '{}'); } catch (e) { return { error: e instanceof Error ? e.message : 'not JSON' }; }
  const o = obj(raw);
  const taken = new Set<string>();
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 5000).map((v, i) => readItem(v, i, taken)).filter((x): x is BoardItem => x !== null);
  const boxes = new Set(items.filter(isBoxed).map((x) => x.id));
  return { board: { version: 1, items: items.filter((x) => x.type !== 'arrow' || (boxes.has(x.from) && boxes.has(x.to) && x.from !== x.to)) } };
}

/** One item per line, with only what differs from the defaults, so a change shows as the lines it touched. */
export function writeBoard(board: Board): string {
  const line = (x: BoardItem) => {
    switch (x.type) {
      case 'sticky': return { id: x.id, type: x.type, x: x.x, y: x.y, w: x.w, h: x.h, color: x.color, text: x.text, ...(x.votes ? { votes: x.votes } : {}), ...(x.by ? { by: x.by } : {}) };
      case 'shape': return { id: x.id, type: x.type, shape: x.shape, x: x.x, y: x.y, w: x.w, h: x.h, color: x.color, ...(x.text ? { text: x.text } : {}), ...(x.votes ? { votes: x.votes } : {}) };
      case 'text': return { id: x.id, type: x.type, x: x.x, y: x.y, w: x.w, h: x.h, text: x.text, ...(x.size !== 20 ? { size: x.size } : {}) };
      case 'arrow': return { id: x.id, type: x.type, from: x.from, to: x.to, ...(x.text ? { text: x.text } : {}), ...(x.line === 'dashed' ? { line: x.line } : {}), ...(x.heads && x.heads !== 'end' ? { heads: x.heads } : {}), ...(x.route ? { route: x.route } : {}), ...(x.bend ? { bend: x.bend } : {}) };
      case 'ink': return { id: x.id, type: x.type, color: x.color, points: x.points };
      case 'section': return { id: x.id, type: x.type, x: x.x, y: x.y, w: x.w, h: x.h, color: x.color, text: x.text };
      case 'image': return { id: x.id, type: x.type, x: x.x, y: x.y, w: x.w, h: x.h, src: x.src, ...(x.text ? { text: x.text } : {}) };
    }
  };
  const lineOf = (x: BoardItem) => ({ ...line(x), ...(x.locked ? { locked: true } : {}) });
  const body = board.items.map((x, i) => `    ${JSON.stringify(lineOf(x))}${i < board.items.length - 1 ? ',' : ''}`);
  return ['{', '  "version": 1,', `  "items": [${body.length ? '' : ']'}`, ...(body.length ? [...body, '  ]'] : []), '}', ''].join('\n');
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Where an item sits: its box, or for ink the box around its line; arrows have none of their own. */
export function boundsOf(item: BoardItem): Rect | null {
  if (isBoxed(item)) return { x: item.x, y: item.y, w: item.w, h: item.h };
  if (item.type === 'ink') {
    const xs = item.points.map((p) => p[0]), ys = item.points.map((p) => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return null;
}

/** The box around everything on the board, or null when it is empty. */
export function boardBounds(board: Board): Rect | null {
  const boxes = board.items.map((x) => (x.type === 'arrow' ? arrowPath(board, x)?.box ?? null : boundsOf(x))).filter((b): b is Rect => b !== null);
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The point on a box's edge on the way from its centre toward `to`, where an arrow starts or ends. */
export function edgePoint(box: Rect, to: { x: number; y: number }, shape: ShapeKind = 'rect'): { x: number; y: number } {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const dx = to.x - cx, dy = to.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const hw = box.w / 2, hh = box.h / 2;
  let t: number;
  if (shape === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (shape === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: Math.round(cx + dx * t), y: Math.round(cy + dy * t) };
}

/** An arrow's two ends, on the edges of the items it joins; null when either is missing. */
export function arrowEnds(board: Board, arrow: Arrow, moved?: (item: Boxed) => Rect): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = board.items.find((x) => x.id === arrow.from), b = board.items.find((x) => x.id === arrow.to);
  if (!a || !b || !isBoxed(a) || !isBoxed(b)) return null;
  const ra = moved ? moved(a) : a, rb = moved ? moved(b) : b;
  const ca = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 }, cb = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
  const p = edgePoint(ra, cb, a.type === 'shape' ? a.shape : 'rect');
  const q = edgePoint(rb, ca, b.type === 'shape' ? b.shape : 'rect');
  return { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
}

type Point = { x: number; y: number };
export interface ArrowRun { d: string; mid: Point; x1: number; y1: number; x2: number; y2: number; /** The box the line stays in, where it goes outside the things it joins. */ box?: Rect }
const round1 = (v: number) => Math.round(v * 10) / 10;
const middle = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const shapeOf = (x: Boxed): ShapeKind => (x.type === 'shape' ? x.shape : 'rect');
const boxOf = (points: readonly Point[]): Rect => {
  const x = Math.min(...points.map((p) => p.x)), y = Math.min(...points.map((p) => p.y));
  return { x, y, w: Math.max(...points.map((p) => p.x)) - x, h: Math.max(...points.map((p) => p.y)) - y };
};
/** A few points along a curve, close enough to say what it passes behind. */
const along = (p: Point, c1: Point, c2: Point, q: Point): Point[] => Array.from({ length: 33 }, (_, i) => {
  const t = i / 32, u = 1 - t, at = (k: 'x' | 'y') => u * u * u * p[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * q[k];
  return { x: at('x'), y: at('y') };
});
/** Whether a line through these points passes through `r`, grown by `by`. */
function crosses(points: readonly Point[], r: Rect, by: number): boolean {
  const l = r.x - by, t = r.y - by, rt = r.x + r.w + by, bt = r.y + r.h + by;
  return points.some((p, i) => {
    if (p.x > l && p.x < rt && p.y > t && p.y < bt) return true;
    const q = points[i + 1];
    if (!q || Math.max(p.x, q.x) <= l || Math.min(p.x, q.x) >= rt || Math.max(p.y, q.y) <= t || Math.min(p.y, q.y) >= bt) return false;
    // Cut to the box, side by side (Liang and Barsky): something left of it is inside.
    let from = 0, to = 1;
    for (const [d, a] of [[p.x - q.x, p.x - l], [q.x - p.x, rt - p.x], [p.y - q.y, p.y - t], [q.y - p.y, bt - p.y]] as const) {
      if (d === 0) { if (a <= 0) return false; } else if (d < 0) from = Math.max(from, a / d); else to = Math.min(to, a / d);
    }
    return from < to;
  });
}

interface Drawn { points: Point[]; run: ArrowRun }
const drawn = (points: Point[], d: string, mid: Point, p: Point, q: Point): Drawn => ({ points, run: { d, mid: { x: round1(mid.x), y: round1(mid.y) }, x1: round1(p.x), y1: round1(p.y), x2: round1(q.x), y2: round1(q.y) } });

/** The line from `a` to `b` through `via`, which is its middle: a curve, a square turn or a corner, as its route says. */
function through(route: Arrow['route'], a: Boxed, b: Boxed, ra: Rect, rb: Rect, via: Point): Drawn {
  const ca = middle(ra), cb = middle(rb), n = round1;
  if (route === 'elbow') {
    const across = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
    // Past both things on the other axis: out of the side that faces there, along, and back in.
    if (across ? via.y < Math.min(ra.y, rb.y) || via.y > Math.max(ra.y + ra.h, rb.y + rb.h) : via.x < Math.min(ra.x, rb.x) || via.x > Math.max(ra.x + ra.w, rb.x + rb.w)) {
      if (across) {
        const up = via.y < ca.y, p = { x: ca.x, y: up ? ra.y : ra.y + ra.h }, q = { x: cb.x, y: up ? rb.y : rb.y + rb.h };
        return drawn([p, { x: p.x, y: via.y }, { x: q.x, y: via.y }, q], `M${n(p.x)} ${n(p.y)}V${n(via.y)}H${n(q.x)}V${n(q.y)}`, { x: (p.x + q.x) / 2, y: via.y }, p, q);
      }
      const left = via.x < ca.x, p = { x: left ? ra.x : ra.x + ra.w, y: ca.y }, q = { x: left ? rb.x : rb.x + rb.w, y: cb.y };
      return drawn([p, { x: via.x, y: p.y }, { x: via.x, y: q.y }, q], `M${n(p.x)} ${n(p.y)}H${n(via.x)}V${n(q.y)}H${n(q.x)}`, { x: via.x, y: (p.y + q.y) / 2 }, p, q);
    }
    // Between them: the piece in the middle stands where it was pulled to.
    if (across) {
      const p = { x: via.x < ca.x ? ra.x : ra.x + ra.w, y: ca.y }, q = { x: via.x < cb.x ? rb.x : rb.x + rb.w, y: cb.y };
      return drawn([p, { x: via.x, y: p.y }, { x: via.x, y: q.y }, q], `M${n(p.x)} ${n(p.y)}H${n(via.x)}V${n(q.y)}H${n(q.x)}`, { x: via.x, y: (p.y + q.y) / 2 }, p, q);
    }
    const p = { x: ca.x, y: via.y < ca.y ? ra.y : ra.y + ra.h }, q = { x: cb.x, y: via.y < cb.y ? rb.y : rb.y + rb.h };
    return drawn([p, { x: p.x, y: via.y }, { x: q.x, y: via.y }, q], `M${n(p.x)} ${n(p.y)}V${n(via.y)}H${n(q.x)}V${n(q.y)}`, { x: (p.x + q.x) / 2, y: via.y }, p, q);
  }
  if (!route) {
    const p = edgePoint(ra, via, shapeOf(a)), q = edgePoint(rb, via, shapeOf(b));
    return drawn([p, via, q], `M${p.x} ${p.y}L${n(via.x)} ${n(via.y)}L${q.x} ${q.y}`, via, p, q);
  }
  // One bow whose middle is `via`: where both ends head is twice as far out.
  const toward = { x: 2 * via.x - (ca.x + cb.x) / 2, y: 2 * via.y - (ca.y + cb.y) / 2 };
  const p = edgePoint(ra, toward, shapeOf(a)), q = edgePoint(rb, toward, shapeOf(b));
  const c = { x: 2 * via.x - (p.x + q.x) / 2, y: 2 * via.y - (p.y + q.y) / 2 };
  const c1 = { x: p.x + (2 / 3) * (c.x - p.x), y: p.y + (2 / 3) * (c.y - p.y) }, c2 = { x: q.x + (2 / 3) * (c.x - q.x), y: q.y + (2 / 3) * (c.y - q.y) };
  return drawn(along(p, c1, c2, q), `M${p.x} ${p.y}C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${q.x} ${q.y}`, via, p, q);
}

/** The line as its route draws it with nothing in the way: a curve or a square turn leaves from the middle of the side facing the other. */
function plainly(route: 'elbow' | 'curve', ra: Rect, rb: Rect): Drawn {
  const ca = middle(ra), cb = middle(rb), r = round1;
  const across = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
  const sx = Math.sign(cb.x - ca.x) || 1, sy = Math.sign(cb.y - ca.y) || 1;
  const p = across ? { x: ca.x + sx * ra.w / 2, y: ca.y } : { x: ca.x, y: ca.y + sy * ra.h / 2 };
  const q = across ? { x: cb.x - sx * rb.w / 2, y: cb.y } : { x: cb.x, y: cb.y - sy * rb.h / 2 };
  if (route === 'elbow') {
    if (across) { const mx = r((p.x + q.x) / 2); return drawn([p, { x: mx, y: p.y }, { x: mx, y: q.y }, q], `M${r(p.x)} ${r(p.y)}H${mx}V${r(q.y)}H${r(q.x)}`, { x: mx, y: (p.y + q.y) / 2 }, p, q); }
    const my = r((p.y + q.y) / 2);
    return drawn([p, { x: p.x, y: my }, { x: q.x, y: my }, q], `M${r(p.x)} ${r(p.y)}V${my}H${r(q.x)}V${r(q.y)}`, { x: (p.x + q.x) / 2, y: my }, p, q);
  }
  // Each end pulled straight out of its side by half the distance between them (at least 40).
  const pull = Math.max(40, Math.hypot(q.x - p.x, q.y - p.y) / 2);
  const c1 = across ? { x: p.x + sx * pull, y: p.y } : { x: p.x, y: p.y + sy * pull };
  const c2 = across ? { x: q.x - sx * pull, y: q.y } : { x: q.x, y: q.y - sy * pull };
  return drawn(along(p, c1, c2, q), `M${r(p.x)} ${r(p.y)}C${r(c1.x)} ${r(c1.y)} ${r(c2.x)} ${r(c2.y)} ${r(q.x)} ${r(q.y)}`, { x: (p.x + 3 * c1.x + 3 * c2.x + q.x) / 8, y: (p.y + 3 * c1.y + 3 * c2.y + q.y) / 8 }, p, q);
}

/** How far an arrow keeps from what it goes around, and how far out it looks for a way. */
const CLEAR = 12, LOOK_STEP = 20, LOOK_MOST = 40;
/** The nearest way around what lies between the two, a little further out each time, to one side and the other; null when there is none. */
function around(arrow: Arrow, a: Boxed, b: Boxed, ra: Rect, rb: Rect, others: readonly Rect[]): Drawn | null {
  const ca = middle(ra), cb = middle(rb), m = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const long = Math.hypot(cb.x - ca.x, cb.y - ca.y) || 1, across = Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y);
  // Square turns go straight up or along; a bow goes out square to the line between the two. Up, or left, comes first.
  let out = arrow.route === 'elbow' ? (across ? { x: 0, y: -1 } : { x: -1, y: 0 }) : { x: (cb.y - ca.y) / long, y: -(cb.x - ca.x) / long };
  if (out.y > 0 || (out.y === 0 && out.x > 0)) out = { x: -out.x, y: -out.y };
  for (let i = 1; i <= LOOK_MOST; i++) for (const side of [1, -1]) {
    const far = i * LOOK_STEP * side, way = through(arrow.route, a, b, ra, rb, { x: m.x + out.x * far, y: m.y + out.y * far });
    if (!others.some((r) => crosses(way.points, r, CLEAR))) return way;
  }
  return null;
}

/**
 * An arrow's line as an SVG path, and the middle of it (where its label sits). Straight runs edge to edge toward the
 * other's centre; elbow and curve leave from the middle of the side facing the other item (left/right when they are
 * further apart across than down, else top/bottom) and meet the facing side of the other. One pulled aside by hand
 * (`bend`) goes where it was pulled. An elbow or a curve with a note in its way goes around it; a straight one is straight.
 */
export function arrowPath(board: Board, arrow: Arrow, moved?: (item: Boxed) => Rect): ArrowRun | null {
  const a = board.items.find((x) => x.id === arrow.from), b = board.items.find((x) => x.id === arrow.to);
  if (!a || !b || !isBoxed(a) || !isBoxed(b)) return null;
  const at = (x: Boxed): Rect => (moved ? moved(x) : x), ra = at(a), rb = at(b), ca = middle(ra), cb = middle(rb);
  const boxed = ({ points, run }: Drawn): ArrowRun => ({ ...run, box: boxOf(points) });
  if (arrow.bend) return boxed(through(arrow.route, a, b, ra, rb, { x: (ca.x + cb.x) / 2 + arrow.bend[0], y: (ca.y + cb.y) / 2 + arrow.bend[1] }));
  if (!arrow.route) { const ends = arrowEnds(board, arrow, moved)!; return { d: `M${ends.x1} ${ends.y1}L${ends.x2} ${ends.y2}`, mid: { x: (ends.x1 + ends.x2) / 2, y: (ends.y1 + ends.y2) / 2 }, ...ends }; }
  const plain = plainly(arrow.route, ra, rb);
  // What it could pass behind: not a section, which lies under it, nor what one of its ends lies on.
  const inside = (p: Point, r: Rect) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
  const others = board.items.flatMap((x): Rect[] => { if (!isBoxed(x) || x === a || x === b || x.type === 'section') return []; const r = at(x); return inside(ca, r) || inside(cb, r) || inside(middle(r), ra) || inside(middle(r), rb) ? [] : [r]; });
  // A line that only brushes an edge is still seen.
  if (!others.some((r) => crosses(plain.points, r, -4))) return plain.run;
  const way = around(arrow, a, b, ra, rb, others);
  return way ? boxed(way) : plain.run;
}

/** Ids of items new in `after` or different from `before`. */
export function changedItems(before: Board | null, after: Board): Set<string> {
  const was = new Map((before?.items ?? []).map((x) => [x.id, JSON.stringify(x)]));
  return new Set(after.items.filter((x) => was.get(x.id) !== JSON.stringify(x)).map((x) => x.id));
}

/** Ids of items `before` had that `after` no longer has. */
export function removedItems(before: Board | null, after: Board): string[] {
  const now = new Set(after.items.map((x) => x.id));
  return (before?.items ?? []).filter((x) => !now.has(x.id)).map((x) => x.id);
}

/** An id not used on the board yet, starting with the kind's letter. */
export function freshItemId(board: Board, type: BoardItem['type']): string {
  const prefix = { sticky: 's', shape: 'b', text: 't', arrow: 'a', ink: 'i', section: 'f', image: 'p' }[type];
  const used = new Set(board.items.map((x) => x.id));
  return apartId(prefix, board.items.filter((x) => x.type === type).length + 1, used);
}

/** A pen line with the points closer than `min` to the last one kept left out, so a stroke stays small in the file. */
export function thinPoints(points: readonly [number, number][], min = 3): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= min) out.push([Math.round(p[0]), Math.round(p[1])]);
  }
  const end = points[points.length - 1];
  if (end && out.length && (out[out.length - 1]![0] !== Math.round(end[0]) || out[out.length - 1]![1] !== Math.round(end[1]))) out.push([Math.round(end[0]), Math.round(end[1])]);
  return out;
}

/** Moves an item by dx, dy; arrows follow their ends and do not move themselves. */
export function moveItem(item: BoardItem, dx: number, dy: number): void {
  if (isBoxed(item)) { item.x += dx; item.y += dy; }
  else if (item.type === 'ink') item.points = item.points.map(([x, y]) => [x + dx, y + dy]);
}

/**
 * Copies of `items` added to the board, moved by dx, dy, each with a new id; an arrow comes along only when both its
 * ends do, joined to their copies. Gives the new ids.
 */
export function pasteItems(board: Board, items: readonly BoardItem[], dx: number, dy: number): string[] {
  const ids = new Map<string, string>();
  const made: string[] = [];
  for (const it of items.filter((x) => x.type !== 'arrow')) {
    const copy = structuredClone(it);
    copy.id = freshItemId(board, it.type);
    // A copy is a new idea: it starts without the dots the original got.
    if (votable(copy)) delete copy.votes;
    moveItem(copy, dx, dy);
    board.items.push(copy);
    ids.set(it.id, copy.id);
    made.push(copy.id);
  }
  for (const it of items) {
    if (it.type !== 'arrow') continue;
    const from = ids.get(it.from), to = ids.get(it.to);
    if (!from || !to) continue;
    const id = freshItemId(board, 'arrow');
    board.items.push({ ...it, id, from, to });
    made.push(id);
  }
  return made;
}

/**
 * Lines the chosen stickies, shapes and text up in a tidy grid, as FigJam's Tidy up does: in reading order (top to
 * bottom, then left to right), starting where the top-left one was, as close to square as they go, `gap` apart.
 */
export function tidyItems(board: Board, ids: ReadonlySet<string>, gap = 24): void {
  const items = board.items.filter((x): x is Boxed => isBoxed(x) && ids.has(x.id));
  if (items.length < 2) return;
  const rowOf = (y: number) => Math.round(y / 60);
  items.sort((a, b) => rowOf(a.y) - rowOf(b.y) || a.x - b.x);
  const x0 = Math.min(...items.map((i) => i.x)), y0 = Math.min(...items.map((i) => i.y));
  const cols = Math.ceil(Math.sqrt(items.length));
  const cellW = Math.max(...items.map((i) => i.w)) + gap, cellH = Math.max(...items.map((i) => i.h)) + gap;
  items.forEach((item, n) => { item.x = x0 + (n % cols) * cellW; item.y = y0 + Math.floor(n / cols) * cellH; });
}

/** Everything a section holds: the items whose whole box (or line) lies inside it, sections inside it included. */
export function insideSection(board: Board, section: Section): string[] {
  const inner = (b: Rect) => b.x >= section.x && b.y >= section.y && b.x + b.w <= section.x + section.w && b.y + b.h <= section.y + section.h;
  return board.items.filter((x) => x.id !== section.id).filter((x) => { const b = boundsOf(x); return b !== null && inner(b); }).map((x) => x.id);
}

/** What moving `ids` takes along: the items themselves, and everything inside any section among them. Locked ones stay. */
export function movingWith(board: Board, ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const it = board.items.find((x) => x.id === id);
    if (!it || it.locked) continue;
    out.add(id);
    if (it.type === 'section') for (const inner of insideSection(board, it)) if (!board.items.find((x) => x.id === inner)?.locked) out.add(inner);
  }
  return [...out];
}

/** Front or back, as every drawing app's Arrange: the chosen items to the end of the list (drawn last, on top) or the start. */
export function arrange(board: Board, ids: ReadonlySet<string>, where: 'front' | 'back' | 'forward' | 'backward'): void {
  const picked = board.items.filter((x) => ids.has(x.id));
  if (!picked.length) return;
  if (where === 'front' || where === 'back') {
    const rest = board.items.filter((x) => !ids.has(x.id));
    board.items = where === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    return;
  }
  const items = [...board.items];
  const order = where === 'forward' ? [...items.keys()].reverse() : [...items.keys()];
  for (const i of order) {
    if (!ids.has(items[i]!.id)) continue;
    const j = where === 'forward' ? i + 1 : i - 1;
    if (j < 0 || j >= items.length || ids.has(items[j]!.id)) continue;
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  board.items = items;
}

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
/** Lines the chosen boxes up on one edge or centre of the box around them all. Locked ones stay. */
export function alignItems(board: Board, ids: ReadonlySet<string>, how: Align): void {
  const items = board.items.filter((x): x is Boxed => isBoxed(x) && ids.has(x.id) && !x.locked);
  if (items.length < 2) return;
  const x0 = Math.min(...items.map((i) => i.x)), x1 = Math.max(...items.map((i) => i.x + i.w));
  const y0 = Math.min(...items.map((i) => i.y)), y1 = Math.max(...items.map((i) => i.y + i.h));
  for (const i of items) {
    if (how === 'left') i.x = x0;
    else if (how === 'right') i.x = x1 - i.w;
    else if (how === 'centre') i.x = Math.round((x0 + x1) / 2 - i.w / 2);
    else if (how === 'top') i.y = y0;
    else if (how === 'bottom') i.y = y1 - i.h;
    else i.y = Math.round((y0 + y1) / 2 - i.h / 2);
  }
}

/** Spaces three or more chosen boxes evenly across (or down), the first and last staying where they are. */
export function distributeItems(board: Board, ids: ReadonlySet<string>, axis: 'across' | 'down'): void {
  const items = board.items.filter((x): x is Boxed => isBoxed(x) && ids.has(x.id) && !x.locked);
  if (items.length < 3) return;
  const pos = axis === 'across' ? 'x' : 'y', size = axis === 'across' ? 'w' : 'h';
  items.sort((a, b) => a[pos] - b[pos]);
  const first = items[0]!, last = items[items.length - 1]!;
  const span = last[pos] + last[size] - first[pos];
  const gap = (span - items.reduce((n, i) => n + i[size], 0)) / (items.length - 1);
  let at = first[pos];
  for (const i of items) { i[pos] = Math.round(at); at += i[size] + gap; }
}

/** Removes items and the arrows that joined them. */
export function removeItems(board: Board, ids: ReadonlySet<string>): void {
  board.items = board.items.filter((x) => !ids.has(x.id) && !(x.type === 'arrow' && (ids.has(x.from) || ids.has(x.to))));
}

/** Where a new sticky goes: right of the one selected, or at the centre of the view, kept off any sticky already there. */
export function placeNew(board: Board, at: { x: number; y: number }, size: { w: number; h: number }): { x: number; y: number } {
  let x = Math.round(at.x - size.w / 2), y = Math.round(at.y - size.h / 2);
  for (let tries = 0; tries < 50; tries++) {
    const clash = board.items.some((it) => isBoxed(it) && Math.abs(it.x - x) < 12 && Math.abs(it.y - y) < 12);
    if (!clash) break;
    x += 24; y += 24;
  }
  return { x, y };
}

/** The items whose boxes meet a rectangle, for selecting by dragging over them. */
export function itemsIn(board: Board, r: Rect): string[] {
  const meets = (b: Rect) => b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y;
  return board.items.filter((x) => { const b = boundsOf(x); return b !== null && meets(b); }).map((x) => x.id);
}

/** The board as plain text for the agent and for search: what each item says, stickies grouped by colour. */
export function boardOutline(board: Board): string {
  const named = new Map(board.items.filter(isBoxed).map((x) => [x.id, x.text.split('\n')[0] || x.id]));
  const lines: string[] = [];
  for (const x of board.items) {
    if (x.type === 'text') lines.push(`# ${x.text}`);
    else if (x.type === 'sticky') lines.push(`- [${x.color} sticky] ${x.text.replace(/\n/g, ' ')}`);
    else if (x.type === 'shape') lines.push(`- [${x.shape}] ${x.text.replace(/\n/g, ' ')}`);
    else if (x.type === 'arrow') lines.push(`- ${named.get(x.from)} → ${named.get(x.to)}${x.text ? ` (${x.text})` : ''}`);
    else if (x.type === 'section') lines.push(`## ${x.text}`);
    else if (x.type === 'image') lines.push(`- [picture ${x.src}]${x.text ? ` ${x.text}` : ''}`);
  }
  return lines.join('\n');
}

/** Whether an item can be voted on: stickies and shapes, the ideas on a board. */
export const votable = (item: BoardItem): item is Sticky | Shape => item.type === 'sticky' || item.type === 'shape';

/** Adds `by` dots to an item (a negative `by` takes them away), kept between none and `MAX_VOTES`. */
export function vote(board: Board, id: string, by: number): void {
  const it = board.items.find((x) => x.id === id);
  if (!it || !votable(it)) return;
  const n = Math.max(0, Math.min(MAX_VOTES, (it.votes ?? 0) + by));
  if (n) it.votes = n; else delete it.votes;
}

/** Takes every dot off the board. */
export function clearVotes(board: Board): void {
  for (const it of board.items) if (votable(it)) delete it.votes;
}

/** The items with dots, most first; ties keep board order. */
export function voteResults(board: Board): (Sticky | Shape)[] {
  return board.items.filter((x): x is Sticky | Shape => votable(x) && (x.votes ?? 0) > 0).sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
}

/**
 * The sections in the order a presentation walks them: top to bottom in rows, left to right within a row (a section
 * starts a new row when its top is below the middle of the row's first section).
 */
export function sectionOrder(board: Board): Section[] {
  const all = board.items.filter((x): x is Section => x.type === 'section').sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Section[][] = [];
  for (const s of all) {
    const row = rows[rows.length - 1];
    if (row && s.y < row[0]!.y + row[0]!.h / 2) row.push(s); else rows.push([s]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
