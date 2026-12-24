/**
 * What a drawing is made of, kept beside its pixels (docs/design/paint.md, "Animation"): each line as it was drawn, and
 * each area filled. In-between drawings are worked out from these (paint-between.ts). A drawing changed any other way
 * (a filter, smudge, a pasted picture) has none, as they no longer say what is there.
 */
import type { BrushSettings } from './paint-doc';

/** A point of a line: where, how wide the brush was there, and how hard the pen pressed. */
export type MarkPoint = readonly [x: number, y: number, width: number, pressure: number];
export type XY = readonly [x: number, y: number];
export interface LineMark { kind: 'line'; brush: BrushSettings; color: string; alpha: number; erase: boolean; points: readonly MarkPoint[] }
/** An area filled from `at`; `shape` is its outline, for when the lines round it move. */
export interface FillMark { kind: 'fill'; color: string; alpha: number; at: XY; tolerance: number; gap: number; shape: readonly XY[]; area: number }
export type Mark = LineMark | FillMark;

/** More than this in one drawing are not kept. */
export const MAX_MARKS = 2000;

/** The points that matter: what is dropped was within `off` pixels of the line between those kept, width included. */
export function simplify<P extends readonly number[]>(points: readonly P[], off: number): P[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1; keep[points.length - 1] = 1;
  const todo: [number, number][] = [[0, points.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const p = points[a]!, q = points[b]!, dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, long = dx * dx + dy * dy;
    let far = off, at = -1;
    for (let i = a + 1; i < b; i++) {
      const m = points[i]!, t = long ? Math.min(1, Math.max(0, ((m[0]! - p[0]!) * dx + (m[1]! - p[1]!) * dy) / long)) : 0;
      const away = Math.max(Math.hypot(m[0]! - p[0]! - t * dx, m[1]! - p[1]! - t * dy), m.length > 2 ? Math.abs(m[2]! - p[2]! - t * (q[2]! - p[2]!)) / 2 : 0);
      if (away > far) { far = away; at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** The outline of the largest piece of `mask` (1 inside), clockwise, as pixel centers. */
export function traceOf(mask: ArrayLike<number>, w: number, h: number): XY[] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!mask[y * w + x];
  // The first pixel met going down the rows is on the outside of the piece it belongs to.
  let start = -1;
  for (let i = 0; i < w * h; i++) if (mask[i]) { start = i; break; }
  if (start < 0) return [];
  const sx = start % w, sy = (start - sx) / w;
  const ways = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
  const out: XY[] = [[sx, sy]];
  let x = sx, y = sy, from = 6, first = -1;
  for (let n = 0; n < 4 * (w + h) * 16; n++) {
    let way = -1;
    for (let k = 0; k < 8; k++) { const d = (from + k) % 8; if (at(x + ways[d]![0], y + ways[d]![1])) { way = d; break; } }
    if (way < 0 || (x === sx && y === sy && way === first)) break;
    if (first < 0) first = way;
    x += ways[way]![0]; y += ways[way]![1];
    out.push([x, y]);
    from = (way + 6) % 8;
  }
  return out;
}

/** `m` with each of its points put through `move`, and its widths made `scale` times as wide. */
export function moved(m: Mark, move: (p: XY) => XY, scale = 1): Mark {
  if (m.kind === 'fill') return { ...m, at: move(m.at), shape: m.shape.map(move), area: m.area * scale * scale };
  return { ...m, points: m.points.map(([x, y, w, p]) => { const [a, b] = move([x, y]); return [a, b, w * scale, p] as const; }) };
}

const tenth = (n: number) => Math.round(n * 10) / 10;
const hundredth = (n: number) => Math.round(n * 100) / 100;
/** Marks as the picture's file has them: the brushes once each, the points as one run of numbers. */
export function writeMarks(marks: readonly Mark[]): string {
  const brushes: string[] = [];
  const m = marks.map((k) => {
    if (k.kind === 'fill') return { f: [tenth(k.at[0]), tenth(k.at[1]), k.tolerance, k.gap, Math.round(k.area)], c: k.color, a: hundredth(k.alpha), p: k.shape.flatMap(([x, y]) => [tenth(x), tenth(y)]) };
    const b = JSON.stringify(k.brush);
    let i = brushes.indexOf(b);
    if (i < 0) i = brushes.push(b) - 1;
    return { b: i, c: k.color, a: hundredth(k.alpha), ...(k.erase ? { e: 1 } : {}), p: k.points.flatMap(([x, y, w, p]) => [tenth(x), tenth(y), tenth(w), hundredth(p)]) };
  });
  return JSON.stringify({ v: 1, b: brushes.map((b) => JSON.parse(b) as BrushSettings), m });
}
/** Reads them back; null when they are not marks. */
export function readMarks(text: string | undefined): Mark[] | null {
  if (!text) return null;
  try {
    const got = JSON.parse(text) as { v?: number; b?: BrushSettings[]; m?: { b?: number; f?: number[]; c?: string; a?: number; e?: number; p?: number[] }[] };
    if (got.v !== 1 || !Array.isArray(got.b) || !Array.isArray(got.m) || got.m.length > MAX_MARKS) return null;
    const out: Mark[] = [];
    for (const k of got.m) {
      const p = k.p, color = k.c, alpha = k.a;
      if (!Array.isArray(p) || !p.every(Number.isFinite) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color) || typeof alpha !== 'number') return null;
      if (k.f) {
        const [x, y, tolerance, gap, area] = k.f;
        if (k.f.length !== 5 || !k.f.every(Number.isFinite)) return null;
        out.push({ kind: 'fill', color, alpha, at: [x!, y!], tolerance: tolerance!, gap: gap!, area: area!, shape: Array.from({ length: Math.floor(p.length / 2) }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!] as const) });
        continue;
      }
      const brush = got.b[k.b ?? -1];
      if (!brush || typeof brush.spacing !== 'number' || p.length < 4) return null;
      out.push({ kind: 'line', brush, color, alpha, erase: k.e === 1, points: Array.from({ length: Math.floor(p.length / 4) }, (_, i) => [p[i * 4]!, p[i * 4 + 1]!, p[i * 4 + 2]!, p[i * 4 + 3]!] as const) });
    }
    return out;
  } catch { return null; }
}
