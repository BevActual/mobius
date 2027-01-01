/**
 * A line through points as a shape (scene-format.ts, kind `line`): a pipe or a cable along it, a ribbon, the line turned
 * round on a lathe (a vase, a glass, a lamp's foot), or its outline filled and given depth. The line runs smoothly
 * through its points, but for those that are sharp; the file keeps only the points.
 */
import type { MeshData } from './scene-edit';
import { triangulateFace } from './scene-bevel';
import type { Line, LinePoint, Vec3 } from './scene-format';
import { lineShapes } from './scene-letter-shapes';
import { creased } from './scene-modifiers';

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec3, b: Vec3): Vec3 => add(a, b, -1);
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3) => Math.hypot(...a);
const unit = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Turned about `w` by `a`. */
const about = (v: Vec3, w: Vec3, a: number): Vec3 => add(add([v[0] * Math.cos(a), v[1] * Math.cos(a), v[2] * Math.cos(a)], cross(w, v), Math.sin(a)), w, dot(w, v) * (1 - Math.cos(a)));

export interface Spot { p: Vec3; wide: number }
/** Whether it comes round to where it began. A flat shape's outline always does. */
export const isClosed = (l: Line): boolean => (l.form === 'flat' || (!!l.closed && l.form !== 'turned')) && l.points.length > 2;

/** The way the line goes at a point, and the handles' length each way: easy through a smooth one, straight at a sharp one. */
function wayAt(points: readonly LinePoint[], i: number, closed: boolean, next: boolean): Vec3 {
  const n = points.length, here = points[i]!, to = points[next ? (i + 1) % n : (i + n - 1) % n]!, from = points[next ? (i + n - 1) % n : (i + 1) % n]!, d = sub(to.at, here.at), l = len(d), end = !closed && (next ? i === 0 : i === n - 1);
  if (here.sharp || end || !l) return [d[0] / 3, d[1] / 3, d[2] / 3];
  // Along the bisector, so that a short piece beside a long one does not swing out.
  const t = unit(add(unit(d), unit(sub(from.at, here.at)), -1));
  // As long as makes points on a circle a circle.
  const k = (2 * l) / (3 * (1 + Math.max(0, dot(t, unit(d)))));
  return [t[0] * k, t[1] * k, t[2] * k];
}
/** Places along the line, closer together where it bends. */
export function along(l: Line, fine = 1): Spot[] {
  const { points } = l, closed = isClosed(l), n = points.length, out: Spot[] = [];
  if (n < 2) return points.map((p) => ({ p: p.at, wide: p.wide ?? 1 }));
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = points[i]!, b = points[(i + 1) % n]!, h = add(a.at, wayAt(points, i, closed, true)), k = add(b.at, wayAt(points, (i + 1) % n, closed, false));
    const [u, v, w] = [unit(sub(h, a.at)), unit(sub(k, h)), unit(sub(b.at, k))], bend = Math.acos(Math.min(1, Math.max(-1, dot(u, v)))) + Math.acos(Math.min(1, Math.max(-1, dot(v, w)))), wide = (a.wide ?? 1) !== (b.wide ?? 1);
    const steps = Math.min(64, Math.max(wide ? 8 : 1, Math.ceil((bend * fine) / 0.14)));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, r = 1 - t, c = [r * r * r, 3 * r * r * t, 3 * r * t * t, t * t * t] as const, e = t * t * (3 - 2 * t);
      out.push({ p: [0, 1, 2].map((d) => c[0] * a.at[d]! + c[1] * h[d]! + c[2] * k[d]! + c[3] * b.at[d]!) as Vec3, wide: (a.wide ?? 1) + ((b.wide ?? 1) - (a.wide ?? 1)) * e });
    }
  }
  if (!closed) { const b = points[n - 1]!; out.push({ p: b.at, wide: b.wide ?? 1 }); }
  // Two points in one place make no way to go.
  return out.filter((s, i) => i === 0 || len(sub(s.p, out[i - 1]!.p)) > 1e-7).filter((s, i, all) => !closed || i !== all.length - 1 || all.length < 2 || len(sub(s.p, all[0]!.p)) > 1e-7);
}

/** An outline (against the clock seen from where the line goes) carried along the line without twisting. */
function swept(spots: readonly Spot[], closed: boolean, outline: readonly [number, number][]): MeshData {
  const n = spots.length, m = outline.length, positions: number[] = [], indices: number[] = [], at = (i: number) => spots[(i + n) % n]!.p;
  const ways = spots.map((_, i) => { const a = i > 0 || closed ? unit(sub(at(i), at(i - 1))) : null, b = i < n - 1 || closed ? unit(sub(at(i + 1), at(i))) : null; return a && b ? unit(add(a, b)) : (a ?? b)!; });
  // It starts with its flat side up, and turns only as the line does.
  const up: Vec3 = Math.abs(ways[0]![2]) < 0.95 ? [0, 0, 1] : [0, 1, 0];
  let side = unit(cross(ways[0]!, up));
  const sides = ways.map((w, i) => { if (i) { const v = ways[i - 1]!, x = cross(v, w), l = len(x); if (l > 1e-9) side = about(side, unit(x), Math.atan2(l, dot(v, w))); side = unit(sub(side, [w[0] * dot(side, w), w[1] * dot(side, w), w[2] * dot(side, w)])); } return side; });
  let left = 0;
  if (closed) { const v = ways[n - 1]!, w = ways[0]!, x = cross(v, w), l = len(x), end = l > 1e-9 ? about(side, unit(x), Math.atan2(l, dot(v, w))) : side; left = Math.atan2(dot(cross(end, sides[0]!), w), dot(end, sides[0]!)); }
  spots.forEach((s, i) => {
    const w = ways[i]!, a = about(sides[i]!, w, (left * i) / n), b = cross(a, w), k = i > 0 && i < n - 1 || closed ? 1 / Math.max(0.35, Math.sqrt((1 + dot(unit(sub(at(i), at(i - 1))), unit(sub(at(i + 1), at(i))))) / 2)) : 1;
    // Round a sharp turn the outline is wider across it, so the pipe keeps its width.
    const turn = k > 1.02 ? unit(sub(unit(sub(at(i + 1), at(i))), unit(sub(at(i), at(i - 1))))) : null;
    for (const [x, y] of outline) { let q = add([a[0] * x * s.wide, a[1] * x * s.wide, a[2] * x * s.wide], b, y * s.wide); if (turn) q = add(q, turn, dot(q, turn) * (k - 1)); positions.push(...add(s.p, q)); }
  });
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + ((j + 1) % m), c = ((i + 1) % n) * m + ((j + 1) % m), d = ((i + 1) % n) * m + j; indices.push(a, c, b, a, d, c); }
  if (!closed) for (const [first, back] of [[0, false], [(n - 1) * m, true]] as const) for (let j = 1; j < m - 1; j++) indices.push(first, first + (back ? j + 1 : j), first + (back ? j : j + 1));
  return { positions, indices };
}

/** The line's distance from the upright, turned all round it, with a wall `thick` inside it. */
function turned(spots: readonly Spot[], thick: number, round: number): MeshData {
  const line = spots.map((s): [number, number] => [Math.max(0, Math.hypot(s.p[0], s.p[1])), s.p[2]]);
  // Up the outside, and down again a wall further in.
  const inner = line.map(([r, z], i): [number, number] => {
    // Square to the pieces before and after it, and further in at a turn, so the wall keeps its width.
    const off = (a: [number, number] | undefined, b: [number, number] | undefined): [number, number] | null => { if (!a || !b) return null; const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); return l > 1e-9 ? [-y / l, x / l] : null; };
    const p = off(line[i - 1], line[i]) ?? off(line[i], line[i + 1]) ?? [0, 1], q = off(line[i], line[i + 1]) ?? p, x = p[0] + q[0], y = p[1] + q[1], k = thick / Math.max(0.3, (x * x + y * y) / 2);
    return [Math.max(0, r + x * k), z + y * k];
  });
  const loop = [...line, ...inner.reverse()], positions: number[] = [], indices: number[] = [], rings = loop.map(([r, z]) => { const first = positions.length / 3; if (r < 1e-6) { positions.push(0, 0, z); return { first, one: true }; } for (let j = 0; j < round; j++) { const t = (j / round) * Math.PI * 2; positions.push(Math.cos(t) * r, Math.sin(t) * r, z); } return { first, one: false }; });
  rings.forEach((a, i) => {
    const b = rings[(i + 1) % rings.length]!;
    for (let j = 0; j < round; j++) { const k = (j + 1) % round, [p, q, r, s] = [a.first + (a.one ? 0 : j), a.first + (a.one ? 0 : k), b.first + (b.one ? 0 : k), b.first + (b.one ? 0 : j)]; if (!a.one) indices.push(p, q, r); if (!b.one) indices.push(p, r, s); }
  });
  return { positions, indices };
}

/** The outline, seen from above, filled and given depth. */
function filled(spots: readonly Spot[], deep: number): MeshData | null {
  const n = spots.length;
  if (n < 3) return null;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = spots[i]!.p, b = spots[(i + 1) % n]!.p; area += a[0] * b[1] - a[1] * b[0]; }
  const l = area < 0 ? [...spots].reverse() : [...spots], positions = [...l.flatMap((s) => [s.p[0], s.p[1], deep]), ...l.flatMap((s) => [s.p[0], s.p[1], 0])], indices: number[] = [];
  const top = triangulateFace((i) => [l[i]!.p[0], l[i]!.p[1], deep], l.map((_, i) => i));
  for (const [a, b, c] of top) indices.push(a, b, c, a + n, c + n, b + n);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; indices.push(i + n, j + n, j, i + n, j, i); }
  return { positions, indices };
}

/** The shape of a line, as a mesh: whole, with an inside. */
export function lineMesh(l: Line, round = 32): MeshData | null {
  const spots = along(l, round / 32), closed = isClosed(l);
  if (spots.length < 2) return null;
  if (l.form === 'flat') return filled(spots, l.thick);
  if (l.form === 'turned') return turned(spots, l.thick, Math.max(24, round * 1.5));
  const r = l.thick / 2;
  if (l.form === 'ribbon') { const w = (l.width ?? l.thick * 10) / 2; return swept(spots, closed, [[w, r], [-w, r], [-w, -r], [w, -r]]); }
  const sides = Math.max(8, round / 2);
  return swept(spots, closed, Array.from({ length: sides }, (_, i) => { const t = (i / sides) * Math.PI * 2; return [Math.cos(t) * r, Math.sin(t) * r]; }));
}

lineShapes.of = (l, round) => { const m = lineMesh(l, round); return m && creased(m, 35); };

export const LINE_FORMS: { value: Line['form']; label: string; title: string }[] = [
  { value: 'pipe', label: 'Pipe', title: 'Round, along the line: a pipe, a cable, a branch' }, { value: 'ribbon', label: 'Ribbon', title: 'Flat, along the line: a strap, a road, a rail' },
  { value: 'turned', label: 'Turned', title: 'The line turned round the upright: a vase, a bowl, a column' }, { value: 'flat', label: 'Filled', title: 'Its outline filled and given depth: a sign, a leaf, a floor' },
];
/** The point put in, between two: where the line runs halfway from one to the next. */
export function pointBetween(l: Line, i: number): LinePoint {
  const n = l.points.length, a = l.points[i]!, b = l.points[(i + 1) % n]!, closed = isClosed(l), h = add(a.at, wayAt(l.points, i, closed, true)), k = add(b.at, wayAt(l.points, (i + 1) % n, closed, false)), wide = ((a.wide ?? 1) + (b.wide ?? 1)) / 2;
  return { at: [0, 1, 2].map((d) => Math.round((a.at[d]! + 3 * h[d]! + 3 * k[d]! + b.at[d]!) * 1250) / 1e4) as Vec3, ...(a.sharp && b.sharp ? { sharp: true as const } : {}), ...(wide !== 1 ? { wide } : {}) };
}
