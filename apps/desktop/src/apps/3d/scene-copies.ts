/**
 * One shape that stands in many places: a forest's trees, a meadow's flowers. The shape is kept once, with a list of
 * where it stands (`Copies`, eight numbers each); nothing here makes a copy of its triangles. Each time the scene is
 * drawn, what is out of sight is left out and what is far off is drawn with fewer triangles, by how large it is on the
 * screen, so a larger place costs little more than what can be seen of it.
 */
import { flatten, smoothNormals, type Copies, type Geometry, type Vec3 } from './scene-format';
import { weld } from './scene-edit';
import { fewer } from './scene-reshape';

let made = 0;
/** Where a shape stands: `at` says it for each copy, as its turn (a quaternion), its place and its size. */
export function copiesAt(count: number, at: (i: number, out: Float32Array, k: number) => void): Copies {
  const data = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) at(i, data, i * 8);
  return { count, data, key: `copies ${++made}` };
}

/** Steps further off: as it is, with a third of its triangles, and then twice as its outline alone, of so many rings with so many corners. */
const THIRD = 0.35, OUTLINES = [[5, 5], [3, 3]] as const;
export const STEPS = 4;
/** With no more triangles than this a shape is drawn as it is at each step. */
const SIMPLE = [Infinity, 60, 60, 14];
/** A shape's outline: a ring round it at each of a few heights, so that from far off it is as wide and as tall as it is. */
function outline(g: Geometry, RINGS: number, SIDES: number): Geometry {
  const P = g.positions;
  let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < P.length; i += 3) { lo = Math.min(lo, P[i]!); hi = Math.max(hi, P[i]!); }
  const tall = Math.max(1e-6, hi - lo), box = Array.from({ length: RINGS }, () => [Infinity, Infinity, -Infinity, -Infinity]);
  const take = (n: number, x: number, y: number) => { const b = box[n]!; b[0] = Math.min(b[0]!, x); b[1] = Math.min(b[1]!, y); b[2] = Math.max(b[2]!, x); b[3] = Math.max(b[3]!, y); };
  // Along every edge, where it passes a ring's height and at its ends.
  for (let t = 0; t + 2 < g.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = g.indices[t + k]! * 3, b = g.indices[t + ((k + 1) % 3)]! * 3, u = ((P[a + 2]! - lo) / tall) * (RINGS - 1), v = ((P[b + 2]! - lo) / tall) * (RINGS - 1);
    take(Math.round(u), P[a]!, P[a + 1]!);
    for (let n = Math.ceil(Math.min(u, v)); n <= Math.max(u, v); n++) if (u !== v) { const w = (n - u) / (v - u); take(n, P[a]! + (P[b]! - P[a]!) * w, P[a + 1]! + (P[b + 1]! - P[a + 1]!) * w); }
  }
  const positions: number[] = [], indices: number[] = [];
  box.forEach(([x0, y0, x1, y1], n) => {
    for (let s = 0; s < SIDES; s++) {
      // What sticks out of a crown is air between: a little less than its widest.
      const a = ((s + n * 0.5) / SIDES) * Math.PI * 2, r = x1! >= x0! ? 0.45 : 0;
      positions.push(((x0! + x1!) / 2 || 0) + (r ? (x1! - x0!) * r * Math.cos(a) : 0), ((y0! + y1!) / 2 || 0) + (r ? (y1! - y0!) * r * Math.sin(a) : 0), lo + (tall * n) / (RINGS - 1));
      if (!n) continue;
      const p = (n - 1) * SIDES + s, q = (n - 1) * SIDES + ((s + 1) % SIDES);
      indices.push(p, q, p + SIDES, q, q + SIDES, p + SIDES);
    }
  });
  for (let s = 1; s + 1 < SIDES; s++) { const top = (RINGS - 1) * SIDES; indices.push(top, top + s, top + s + 1, 0, s + 1, s); }
  const at = new Float32Array(positions);
  return { positions: at, normals: smoothNormals(at, indices), indices: new Uint32Array(indices) };
}
/** The shape with fewer triangles, for far off; itself when there is nothing to gain. */
export function simpler(g: Geometry, step: number, smooth: boolean): Geometry {
  const count = g.indices.length / 3;
  // A picture on it would slip where corners go.
  if (!step || count <= SIMPLE[step]! || g.uvs) return g;
  if (step > 1) { const [rings, sides] = OUTLINES[step - 2] ?? OUTLINES[1], far = outline(g, rings, sides); return smooth ? far : flatten(far); }
  // Leaving corners out one by one takes long on a very fine shape.
  if (count > 20_000) { const near = outline(g, 12, 12); return smooth ? near : flatten(near); }
  const m = fewer(weld(g.positions, g.indices), THIRD);
  if (!m.indices.length || m.indices.length >= g.indices.length) return g;
  const positions = new Float32Array(m.positions), out: Geometry = { positions, normals: smoothNormals(positions, m.indices), indices: new Uint32Array(m.indices) };
  return smooth ? out : flatten(out);
}
/** Pixels a triangle should cover at least, on the whole: with fewer, a simpler shape looks the same. */
const PIXELS = [8, 4.5, 0.25];
/** Smaller than this across, in pixels, it is not drawn. */
const UNSEEN = 1.1;
/** Which step a shape of `triangles` is drawn at when it is `px` pixels across; -1 for not at all. */
export function stepAt(px: number, triangles: number): number {
  if (px < UNSEEN) return -1;
  // About a third of the square round it is the shape.
  const each = (px * px * 0.35) / Math.max(1, triangles);
  const step = PIXELS.findIndex((p) => each >= p);
  return step < 0 ? PIXELS.length : step;
}

interface Cell { mid: Vec3; r: number; from: number; count: number; /** Its largest copy. */ big: number }
/** The copies gathered by the square they stand in, so that a whole square is seen or not, and near or far. */
export interface Cells { data: Float32Array; cells: Cell[] }
const cellsOnce = new WeakMap<Copies, Cells>();
export function cellsOf(c: Copies): Cells {
  const had = cellsOnce.get(c);
  if (had) return had;
  const D = c.data, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < c.count; i++) for (let k = 0; k < 2; k++) { lo[k] = Math.min(lo[k]!, D[i * 8 + 4 + k]!); hi[k] = Math.max(hi[k]!, D[i * 8 + 4 + k]!); }
  // About forty in a square, and at most 32 squares across.
  const wide = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, 1e-6), n = Math.max(1, Math.min(32, Math.round(Math.sqrt(c.count / 40)))), at = new Map<number, number[]>();
  for (let i = 0; i < c.count; i++) {
    const x = Math.min(n - 1, Math.floor(((D[i * 8 + 4]! - lo[0]!) / wide) * n)), y = Math.min(n - 1, Math.floor(((D[i * 8 + 5]! - lo[1]!) / wide) * n)), k = y * n + x, list = at.get(k);
    if (list) list.push(i); else at.set(k, [i]);
  }
  const data = new Float32Array(c.count * 8), cells: Cell[] = [];
  let from = 0;
  for (const list of at.values()) {
    const l: Vec3 = [Infinity, Infinity, Infinity], h: Vec3 = [-Infinity, -Infinity, -Infinity];
    let big = 0;
    list.forEach((i, j) => {
      data.set(D.subarray(i * 8, i * 8 + 8), (from + j) * 8);
      for (let k = 0; k < 3; k++) { l[k] = Math.min(l[k]!, D[i * 8 + 4 + k]!); h[k] = Math.max(h[k]!, D[i * 8 + 4 + k]!); }
      big = Math.max(big, D[i * 8 + 7]!);
    });
    cells.push({ mid: [(l[0] + h[0]) / 2, (l[1] + h[1]) / 2, (l[2] + h[2]) / 2], r: Math.hypot(h[0] - l[0], h[1] - l[1], h[2] - l[2]) / 2, from, count: list.length, big });
    from += list.length;
  }
  const out = { data, cells };
  cellsOnce.set(c, out);
  return out;
}

/** What of them is drawn: each step's copies one after another in `data`, `counts` of them. */
export interface Shown { data: Float32Array; counts: number[] }
/**
 * The copies seen from `eye` through `vp` (which takes the copies' own space to the screen, as the eye is in it).
 * `reach` is how far the shape goes from its foot at size 1, `triangles` how many it has, and `scale` how many pixels
 * across something one metre wide is, one metre off.
 */
export function seen(cells: Cells, vp: ArrayLike<number>, eye: Vec3, reach: number, triangles: number, scale: number): Shown {
  // The six sides of what is in view, as planes that look inward.
  const planes: number[][] = [];
  for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
    const p = [0, 1, 2, 3].map((c) => vp[c * 4 + 3]! + s * vp[c * 4 + k]!), l = Math.hypot(p[0]!, p[1]!, p[2]!);
    if (l > 1e-12) planes.push(p.map((v) => v / l));
  }
  const steps: Cell[][] = Array.from({ length: STEPS }, () => []);
  let all = 0;
  for (const c of cells.cells) {
    const r = c.r + reach * c.big, [x, y, z] = c.mid;
    if (planes.some((p) => p[0]! * x + p[1]! * y + p[2]! * z + p[3]! < -r)) continue;
    const near = Math.max(1e-3, Math.hypot(x - eye[0], y - eye[1], z - eye[2]) - r), step = stepAt((reach * c.big * scale) / near, triangles);
    if (step < 0) continue;
    steps[step]!.push(c); all += c.count;
  }
  const data = new Float32Array(all * 8);
  let at = 0;
  for (const c of steps.flat()) { data.set(cells.data.subarray(c.from * 8, (c.from + c.count) * 8), at); at += c.count * 8; }
  return { data, counts: steps.map((s) => s.reduce((n, c) => n + c.count, 0)) };
}
/** How far a shape goes from its own middle. */
export function reachOf(g: Geometry): number {
  let far = 0;
  for (let i = 0; i < g.positions.length; i += 3) far = Math.max(far, g.positions[i]! ** 2 + g.positions[i + 1]! ** 2 + g.positions[i + 2]! ** 2);
  return Math.sqrt(far);
}
