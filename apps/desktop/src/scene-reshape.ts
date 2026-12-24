/**
 * The modifiers that bend a shape out of the one it has (scene-modifiers.ts runs them): bend, twist, taper, bumps,
 * smooth, towards a ball, fewer faces, an even new skin and wire. All work in metres round the object's middle, so
 * a stretched shape bends as a round one would. What needs more corners than the shape has gets them here first.
 */
import type { MeshData } from './scene-edit';
import type { Vec3, Way } from './scene-format';

const AXIS = { x: 0, y: 1, z: 2 } as const;
/** Most triangles made only to have corners to move. */
const MOST = 200_000;

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const key = (a: number, b: number) => (a < b ? a * 0x4000000 + b : b * 0x4000000 + a);

function bounds(m: MeshData): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { const k = i % 3, v = m.positions[i]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
  return { min, max };
}
/** Every corner's way out: its triangles' ways, the larger counting more. */
function waysOut(m: MeshData): Vec3[] {
  const out = Array.from({ length: m.positions.length / 3 }, (): Vec3 => [0, 0, 0]);
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!], n = cross(sub(P(m.positions, b), P(m.positions, a)), sub(P(m.positions, c), P(m.positions, a)));
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) out[i]![k]! += n[k]!;
  }
  return out.map(unit);
}

/** The mesh cut by planes square to an axis, at each of `at` (in order), so it has corners there to bend by. */
export function sliced(m: MeshData, axis: number, at: readonly number[]): MeshData {
  const positions = [...m.positions], indices: number[] = [], made = new Map<number, number>(), h = (i: number) => positions[i * 3 + axis]!;
  const between = (a: number, b: number, v: number) => {
    const k = key(a, b); let i = made.get(k);
    if (i === undefined) {
      const p = P(positions, a), q = P(positions, b), f = (v - p[axis]!) / (q[axis]! - p[axis]!);
      i = positions.length / 3; positions.push(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f); positions[i * 3 + axis] = v; made.set(k, i);
    }
    return i;
  };
  // Each triangle at the lowest plane through it, then what is above that at the next: two that share an edge cut it alike.
  const cut = (a: number, b: number, c: number, n: number) => {
    const t = [a, b, c] as const, z = t.map(h), top = Math.max(...z), low = Math.min(...z);
    while (n < at.length && at[n]! <= low + 1e-7) n++;
    const v = at[n];
    if (v === undefined || v >= top - 1e-7) { indices.push(a, b, c); return; }
    const s = z.map((d) => (Math.abs(d - v) < 1e-7 ? 0 : Math.sign(d - v))), on = s.indexOf(0);
    if (on >= 0) { const [p, q, r] = [t[on]!, t[(on + 1) % 3]!, t[(on + 2) % 3]!], x = between(q, r, v); cut(p, q, x, n); cut(p, x, r, n); return; }
    // One corner alone on its side: a triangle there, and four sides on the other.
    const one = s.findIndex((x, i) => x !== s[(i + 1) % 3] && x !== s[(i + 2) % 3]), [p, q, r] = [t[one]!, t[(one + 1) % 3]!, t[(one + 2) % 3]!], x = between(p, q, v), y = between(p, r, v);
    cut(p, x, y, n); cut(x, q, r, n); cut(x, r, y, n);
  };
  for (let t = 0; t + 2 < m.indices.length; t += 3) cut(m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!, 0);
  return { positions, indices };
}

/** The mesh with every edge longer than `longest` halved, again and again, its shape kept. */
export function finer(m: MeshData, longest: number, most = MOST): MeshData {
  let cur = m;
  for (let round = 0; round < 12; round++) {
    const positions = [...cur.positions], indices: number[] = [], made = new Map<number, number>();
    const half = (a: number, b: number): number | null => {
      const k = key(a, b), had = made.get(k);
      if (had !== undefined) return had;
      const p = P(positions, a), q = P(positions, b);
      if (Math.hypot(...sub(p, q)) <= longest) return null;
      positions.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2); made.set(k, positions.length / 3 - 1);
      return positions.length / 3 - 1;
    };
    for (let t = 0; t + 2 < cur.indices.length; t += 3) {
      const c = [cur.indices[t]!, cur.indices[t + 1]!, cur.indices[t + 2]!] as const, h = [half(c[0], c[1]), half(c[1], c[2]), half(c[2], c[0])] as const, n = h.filter((x) => x !== null).length;
      if (n === 0) indices.push(...c);
      else if (n === 3) indices.push(c[0], h[0]!, h[2]!, h[0]!, c[1], h[1]!, h[2]!, h[1]!, c[2], h[0]!, h[1]!, h[2]!);
      else if (n === 1) { const i = h.findIndex((x) => x !== null), [a, b, d] = [c[i]!, c[(i + 1) % 3]!, c[(i + 2) % 3]!]; indices.push(a, h[i]!, d, h[i]!, b, d); }
      else { const i = h.indexOf(null), [a, b, d] = [c[i]!, c[(i + 1) % 3]!, c[(i + 2) % 3]!], x = h[(i + 1) % 3]!, y = h[(i + 2) % 3]!; indices.push(d, y, x, a, b, x, a, x, y); }
    }
    if (!made.size || indices.length / 3 > most) return cur;
    cur = { positions, indices };
  }
  return cur;
}

/** Slices along an axis, one for every `step` degrees it is turned through. */
function readied(m: MeshData, axis: number, angle: number, step: number): { mesh: MeshData; from: number; long: number } {
  const { min, max } = bounds(m), from = min[axis]!, long = max[axis]! - from;
  if (!(long > 1e-9)) return { mesh: m, from: 0, long: 0 };
  const n = Math.min(96, Math.ceil(Math.abs(angle) / step));
  return { mesh: m.indices.length / 3 > MOST ? m : sliced(m, axis, Array.from({ length: Math.max(0, n - 1) }, (_, i) => from + (long * (i + 1)) / n)), from, long };
}
const moved = (m: MeshData, fn: (p: Vec3, i: number) => Vec3): MeshData => {
  const positions = new Array<number>(m.positions.length);
  for (let i = 0; i < positions.length / 3; i++) { const q = fn(P(m.positions, i), i); positions[i * 3] = q[0]; positions[i * 3 + 1] = q[1]; positions[i * 3 + 2] = q[2]; }
  return { positions, indices: m.indices };
};
/** The two axes across one, so that along, first and second are right-handed. */
const across = (axis: number): [number, number] => [(axis + 1) % 3, (axis + 2) % 3];

/** Bent like a rod held at its low end: its length goes round `angle` degrees of a circle, the way `toward` says. */
export function bend(m: MeshData, along: Way, angle: number, toward: number): MeshData {
  const A = AXIS[along], [B, C] = across(A), { mesh, from, long } = readied(m, A, angle, 5), whole = (angle * Math.PI) / 180;
  if (!long || Math.abs(whole) < 1e-6) return m;
  const c = Math.cos((toward * Math.PI) / 180), s = Math.sin((toward * Math.PI) / 180), R = long / whole;
  return moved(mesh, (p) => {
    const d = p[B]! * c + p[C]! * s, e = -p[B]! * s + p[C]! * c, f = ((p[A]! - from) / long) * whole, q: Vec3 = [0, 0, 0], D = R - (R - d) * Math.cos(f);
    q[A] = from + (R - d) * Math.sin(f); q[B] = D * c - e * s; q[C] = D * s + e * c;
    return q;
  });
}
/** Turned round its own length, more the further along. */
export function twist(m: MeshData, along: Way, angle: number): MeshData {
  const A = AXIS[along], [B, C] = across(A), size = bounds(m), deep = size.max[A] - size.min[A];
  // A flat side turned along its length is no longer flat across it either, so it gets corners there too.
  const wide = [B, C].reduce((n, k) => { const w = size.max[k]! - size.min[k]!, parts = deep ? Math.min(24, Math.ceil((w / deep) * Math.abs(angle) / 10)) : 1; return parts < 2 ? n : sliced(n, k, Array.from({ length: parts - 1 }, (_, i) => size.min[k]! + (w * (i + 1)) / parts)); }, m);
  const { mesh, from, long } = readied(wide, A, angle, 5);
  if (!long || !angle) return m;
  return moved(mesh, (p) => {
    const f = (((p[A]! - from) / long) * angle * Math.PI) / 180, c = Math.cos(f), s = Math.sin(f), q: Vec3 = [0, 0, 0];
    q[A] = p[A]!; q[B] = p[B]! * c - p[C]! * s; q[C] = p[B]! * s + p[C]! * c;
    return q;
  });
}
/** Its far end `end` times as wide as it was (0: a point), swelling `bulge` times its width on the way. */
export function taper(m: MeshData, along: Way, end: number, bulge: number): MeshData {
  const A = AXIS[along], [B, C] = across(A), { mesh, from, long } = readied(m, A, bulge ? 160 : 0, 8);
  if (!long) return m;
  return moved(mesh, (p) => { const u = (p[A]! - from) / long, k = Math.max(0, 1 + (end - 1) * u + bulge * 4 * u * (1 - u)), q: Vec3 = [0, 0, 0]; q[A] = p[A]!; q[B] = p[B]! * k; q[C] = p[C]! * k; return q; });
}

const mix32 = (x: number, y: number, z: number, seed: number) => { let h = Math.imul(x, 0x1b873593) ^ Math.imul(y, 0xcc9e2d51 | 0) ^ Math.imul(z, 0x85ebca6b | 0) ^ Math.imul(seed + 1, 0x9e3779b9 | 0); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** Smooth noise, 0 to 1. */
function noise(x: number, y: number, z: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), ease = (f: number) => f * f * f * (f * (f * 6 - 15) + 10), u = ease(x - i), v = ease(y - j), w = ease(z - k), at = (a: number, b: number, c: number) => mix32(i + a, j + b, k + c, seed), l = (a: number, b: number, f: number) => a + (b - a) * f;
  return l(l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v), l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
/** Hills and hollows, `height` from the highest to the lowest and `size` apart, with smaller ones on them. */
export function bumps(m: MeshData, height: number, size: number, seed: number): MeshData {
  if (!height || size <= 0) return m;
  const mesh = finer(m, size / 3), out = waysOut(mesh);
  return moved(mesh, (p, i) => {
    let v = 0, a = 0.5, f = 1 / size;
    for (let o = 0; o < 4; o++) { v += a * (noise(p[0] * f + 31.7 * o, p[1] * f + 11.3 * o, p[2] * f + 5.9 * o, seed) - 0.5); a *= 0.5; f *= 2.1; }
    const n = out[i]!, h = v * height * 1.6;
    return [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h];
  });
}

function neighbours(m: MeshData): { near: number[][]; rim: Set<number> } {
  const near = Array.from({ length: m.positions.length / 3 }, () => new Set<number>()), used = new Map<number, number>();
  for (let t = 0; t + 2 < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!; near[a]!.add(b); near[b]!.add(a); used.set(key(a, b), (used.get(key(a, b)) ?? 0) + 1); }
  const rim = new Set<number>();
  near.forEach((s, a) => s.forEach((b) => { if (used.get(key(a, b)) === 1) rim.add(a); }));
  return { near: near.map((s) => [...s]), rim };
}
/** Evened out `times` over, without shrinking away; an open rim stays where it is. */
export function smoothed(m: MeshData, amount: number, times: number): MeshData {
  if (!amount || !times) return m;
  const { near, rim } = neighbours(m);
  let cur = m;
  const step = (by: number) => { cur = moved(cur, (p, i) => {
    const l = near[i]!;
    if (!l.length || rim.has(i)) return p;
    let x = 0, y = 0, z = 0;
    for (const j of l) { x += cur.positions[j * 3]!; y += cur.positions[j * 3 + 1]!; z += cur.positions[j * 3 + 2]!; }
    return [p[0] + (x / l.length - p[0]) * by, p[1] + (y / l.length - p[1]) * by, p[2] + (z / l.length - p[2]) * by];
  }); };
  for (let i = 0; i < times; i++) { step(amount * 0.6); step(-amount * 0.6 * 0.95); }
  return cur;
}
/** Drawn towards a ball as large as the shape is on the whole (or, below 0, away from it). */
export function rounded(m: MeshData, amount: number): MeshData {
  if (!amount) return m;
  const { min, max } = bounds(m), mid: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], span = Math.max(...sub(max, min)), mesh = finer(m, span / 12);
  let far = 0;
  const n = mesh.positions.length / 3;
  for (let i = 0; i < n; i++) far += Math.hypot(...sub(P(mesh.positions, i), mid)) / n;
  return moved(mesh, (p) => { const d = sub(p, mid), l = Math.hypot(...d) || 1, k = 1 + (far / l - 1) * amount; return [mid[0] + d[0] * k, mid[1] + d[1] * k, mid[2] + d[2] * k]; });
}

/** About `keep` (0 to 1) of its triangles, those that say least about its shape gone first. */
export function fewer(m: MeshData, keep: number): MeshData {
  const count = m.indices.length / 3, want = Math.max(4, Math.round(count * keep));
  if (want >= count) return m;
  const n = m.positions.length / 3, pos = Float64Array.from(m.positions), tri = Int32Array.from(m.indices), Q = new Float64Array(n * 10), of = Array.from({ length: n }, () => new Set<number>());
  // How far a corner may stray: from the planes it lies in, and from an open rim's edge.
  const plane = (i: number, x: Vec3, d: number, w: number) => { const q = [x[0] * x[0], x[0] * x[1], x[0] * x[2], x[0] * d, x[1] * x[1], x[1] * x[2], x[1] * d, x[2] * x[2], x[2] * d, d * d]; for (let k = 0; k < 10; k++) Q[i * 10 + k]! += q[k]! * w; };
  const at = (i: number): Vec3 => [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!], used = new Map<number, number>();
  for (let t = 0; t < count; t++) {
    const c = [tri[t * 3]!, tri[t * 3 + 1]!, tri[t * 3 + 2]!] as const, x = cross(sub(at(c[1]), at(c[0])), sub(at(c[2]), at(c[0]))), area = Math.hypot(...x), u = unit(x), d = -dot(u, at(c[0]));
    for (let k = 0; k < 3; k++) { of[c[k]!]!.add(t); plane(c[k]!, u, d, area); const e = key(c[k]!, c[(k + 1) % 3]!); used.set(e, (used.get(e) ?? 0) + 1); }
  }
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
    const a = tri[t * 3 + k]!, b = tri[t * 3 + ((k + 1) % 3)]!;
    if (used.get(key(a, b)) !== 1) continue;
    const face = cross(sub(at(tri[t * 3 + 1]!), at(tri[t * 3]!)), sub(at(tri[t * 3 + 2]!), at(tri[t * 3]!))), e = sub(at(b), at(a)), u = unit(cross(e, face)), w = dot(e, e) * 40;
    plane(a, u, -dot(u, at(a)), w); plane(b, u, -dot(u, at(a)), w);
  }
  const cost = (a: number, b: number, p: Vec3) => { const q = (k: number) => Q[a * 10 + k]! + Q[b * 10 + k]!, [x, y, z] = p; return q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9); };
  /** Where the two corners do best as one. */
  const best = (a: number, b: number): { p: Vec3; c: number } => {
    const q = (k: number) => Q[a * 10 + k]! + Q[b * 10 + k]!, r0: Vec3 = [q(0), q(1), q(2)], r1: Vec3 = [q(1), q(4), q(5)], r2: Vec3 = [q(2), q(5), q(7)], x = cross(r1, r2), det = dot(r0, x), A = at(a), B = at(b), size = (q(0) + q(4) + q(7)) / 3;
    const tries: Vec3[] = [A, B, [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2]];
    if (Math.abs(det) > 1e-3 * size ** 3) { const h: Vec3 = [-q(3), -q(6), -q(8)], y = cross(r2, r0), z = cross(r0, r1); tries.push([(x[0] * h[0] + y[0] * h[1] + z[0] * h[2]) / det, (x[1] * h[0] + y[1] * h[1] + z[1] * h[2]) / det, (x[2] * h[0] + y[2] * h[1] + z[2] * h[2]) / det]); }
    let out = { p: tries[2]!, c: Infinity };
    // Among places as good, the middle: a flat side stays even. A short edge goes before a long one.
    for (const p of [tries[2]!, ...tries]) { const c = cost(a, b, p); if (c < out.c - 1e-15) out = { p, c }; }
    const e = sub(A, B);
    return { p: out.p, c: Math.max(0, out.c) + 1e-9 * dot(e, e) * size };
  };
  // A heap of edges, the cheapest first; one made out of date by a change is dropped when it comes up.
  type Edge = { a: number; b: number; c: number; p: Vec3; when: number };
  const heap: Edge[] = [], when = new Int32Array(n);
  const push = (e: Edge) => { let i = heap.push(e) - 1; while (i > 0) { const up = (i - 1) >> 1; if (heap[up]!.c <= e.c) break; heap[i] = heap[up]!; i = up; } heap[i] = e; };
  const pop = (): Edge | undefined => { const top = heap[0], last = heap.pop(); if (!top || !heap.length) return top; let i = 0; for (;;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1]!.c < heap[k]!.c) k++; if (heap[k]!.c >= last!.c) break; heap[i] = heap[k]!; i = k; } heap[i] = last!; return top; };
  const offer = (a: number, b: number) => { const { p, c } = best(a, b); push({ a, b, c, p, when: when[a]! + when[b]! }); };
  for (const e of used.keys()) offer(Math.floor(e / 0x4000000), e % 0x4000000);
  const gone = new Uint8Array(count), dead = new Uint8Array(n);
  let left = count;
  const around = (v: number) => { const s = new Set<number>(); for (const t of of[v]!) for (let k = 0; k < 3; k++) if (tri[t * 3 + k] !== v) s.add(tri[t * 3 + k]!); return s; };
  while (left > want) {
    const e = pop();
    if (!e) break;
    const { a, b, p } = e;
    if (dead[a] || dead[b] || when[a]! + when[b]! !== e.when) continue;
    const na = around(a), both = [...around(b)].filter((v) => na.has(v)), shared = [...of[a]!].filter((t) => of[b]!.has(t));
    // Two sheets must not grow together, and no triangle may turn over.
    if (both.length !== shared.length) continue;
    const turns = (v: number) => [...of[v]!].some((t) => {
      if (shared.includes(t)) return false;
      const c = [0, 1, 2].map((k) => tri[t * 3 + k]!), was = c.map(at), now = c.map((x) => (x === v ? p : at(x))), x = cross(sub(was[1]!, was[0]!), sub(was[2]!, was[0]!)), y = cross(sub(now[1]!, now[0]!), sub(now[2]!, now[0]!));
      return dot(x, y) <= 0.2 * Math.hypot(...x) * Math.hypot(...y);
    });
    if (turns(a) || turns(b)) continue;
    pos.set(p, a * 3);
    for (let k = 0; k < 10; k++) Q[a * 10 + k]! += Q[b * 10 + k]!;
    for (const t of shared) { gone[t] = 1; left--; for (let k = 0; k < 3; k++) of[tri[t * 3 + k]!]!.delete(t); }
    for (const t of of[b]!) { for (let k = 0; k < 3; k++) if (tri[t * 3 + k] === b) tri[t * 3 + k] = a; of[a]!.add(t); }
    of[b]!.clear(); dead[b] = 1; when[a]!++;
    for (const v of around(a)) offer(a, v);
  }
  const map = new Map<number, number>(), positions: number[] = [], indices: number[] = [];
  for (let t = 0; t < count; t++) if (!gone[t]) for (let k = 0; k < 3; k++) { const v = tri[t * 3 + k]!; let i = map.get(v); if (i === undefined) { i = positions.length / 3; map.set(v, i); positions.push(...at(v)); } indices.push(i); }
  return { positions, indices };
}

/** Most little boxes an even skin is worked out in. */
const BOXES = 2_500_000;
/**
 * A new skin of even pieces about `size` across, over everything the shape is made of: parts that overlap become one,
 * and what is messy or torn inside is gone. The shape is asked, along lines through it both ways across and up, where
 * it begins and ends; each little box its surface passes through gets one corner, in the middle of what it was told.
 */
export function even(m: MeshData, size: number): MeshData {
  const { min, max } = bounds(m), span = sub(max, min), long = Math.max(...span);
  if (!(long > 0) || !m.indices.length) return m;
  let s = Math.max(size, long / 400);
  while ((span[0] / s + 4) * (span[1] / s + 4) * (span[2] / s + 4) > BOXES) s *= 1.1;
  // Off the round numbers shapes are made of, so no line runs along a side.
  const from = [min[0] - s * 1.5137, min[1] - s * 1.4871, min[2] - s * 1.5291] as Vec3, N = [0, 1, 2].map((k) => Math.ceil((max[k]! - from[k]!) / s) + 2) as [number, number, number];
  const id = (x: number, y: number, z: number) => x + N[0] * (y + N[1] * z), total = N[0] * N[1] * N[2];
  /** For lines along each axis: where the skin is met, by the grid place before it. */
  const met = [0, 1, 2].map(() => new Map<number, [number, number][]>());
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const A = P(m.positions, m.indices[t]!), B = P(m.positions, m.indices[t + 1]!), C = P(m.positions, m.indices[t + 2]!);
    for (let k = 0; k < 3; k++) {
      const [u, v] = across(k), area = (B[u]! - A[u]!) * (C[v]! - A[v]!) - (B[v]! - A[v]!) * (C[u]! - A[u]!);
      if (!area) continue;
      const u0 = Math.ceil((Math.min(A[u]!, B[u]!, C[u]!) - from[u]!) / s), u1 = Math.floor((Math.max(A[u]!, B[u]!, C[u]!) - from[u]!) / s), v0 = Math.ceil((Math.min(A[v]!, B[v]!, C[v]!) - from[v]!) / s), v1 = Math.floor((Math.max(A[v]!, B[v]!, C[v]!) - from[v]!) / s);
      for (let j = v0; j <= v1; j++) for (let i = u0; i <= u1; i++) {
        const x = from[u]! + i * s, y = from[v]! + j * s, side = (p: Vec3, q: Vec3) => (q[u]! - p[u]!) * (y - p[v]!) - (q[v]! - p[v]!) * (x - p[u]!), a = side(B, C) / area, b = side(C, A) / area, c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const line = i + j * N[u]!, l = met[k]!.get(line), hit: [number, number] = [(a * A[k]! + b * B[k]! + c * C[k]! - from[k]!) / s, -Math.sign(area)];
        if (l) l.push(hit); else met[k]!.set(line, [hit]);
      }
    }
  }
  for (const lines of met) for (const l of lines.values()) l.sort((a, b) => a[0] - b[0]);
  // What two of the three ways through say is inside, is.
  const votes = new Uint8Array(total);
  for (let k = 0; k < 3; k++) {
    const [u, v] = across(k), g = [0, 0, 0];
    for (const [line, l] of met[k]!) {
      g[u] = line % N[u]!; g[v] = Math.floor(line / N[u]!);
      let deep = 0, h = 0;
      for (let i = 0; i < N[k]!; i++) { while (h < l.length && l[h]![0] <= i) deep += l[h++]![1]; if (deep > 0) { g[k] = i; votes[id(g[0]!, g[1]!, g[2]!)]!++; } }
    }
  }
  for (let i = 0; i < total; i++) votes[i] = votes[i]! >= 2 ? 1 : 0;
  // Four places in a square with only two across from each other inside would join the skin to itself along a line: a third is put inside.
  const step = [1, N[0], N[0] * N[1]];
  for (let round = 0, changed = true; changed && round < 8; round++) {
    changed = false;
    for (let z = 0; z < N[2] - 1; z++) for (let y = 0; y < N[1] - 1; y++) for (let x = 0, i = id(0, y, z); x < N[0] - 1; x++, i++) for (let k = 0; k < 3; k++) {
      const u = step[(k + 1) % 3]!, v = step[(k + 2) % 3]!, a = votes[i]!, b = votes[i + u]!, c = votes[i + v]!, d = votes[i + u + v]!;
      if (a === d && b === c && a !== b) { votes[a ? i + u : i] = 1; changed = true; }
    }
  }
  const inside = (i: number) => votes[i] === 1, where = new Map<number, number>(), sum: number[] = [], n: number[] = [], quads: [number, number, number, number][] = [];
  const corner = (x: number, y: number, z: number, p: Vec3) => { const k = id(x, y, z); let i = where.get(k); if (i === undefined) { i = n.length; where.set(k, i); n.push(0); sum.push(0, 0, 0); } n[i]!++; for (let d = 0; d < 3; d++) sum[i * 3 + d]! += p[d]!; return i; };
  const g: Vec3 = [0, 0, 0];
  for (g[2] = 1; g[2] < N[2] - 1; g[2]++) for (g[1] = 1; g[1] < N[1] - 1; g[1]++) for (g[0] = 1; g[0] < N[0] - 1; g[0]++) {
    const here = inside(id(g[0], g[1], g[2]));
    for (let k = 0; k < 3; k++) {
      const [u, v] = across(k), next: Vec3 = [...g]; next[k]!++;
      if (inside(id(...next)) === here) continue;
      const l = met[k]!.get(g[u]! + g[v]! * N[u]!), hit = l?.find(([d]) => d > g[k]! && d <= g[k]! + 1), p: Vec3 = [...g]; p[k] = hit ? hit[0] : g[k]! + 0.5;
      const box = (du: number, dv: number) => { const b: Vec3 = [...g]; b[u]! -= du; b[v]! -= dv; return corner(b[0], b[1], b[2], p); }, q: [number, number, number, number] = [box(1, 1), box(0, 1), box(0, 0), box(1, 0)];
      quads.push(here ? q : [q[3], q[2], q[1], q[0]]);
    }
  }
  if (!quads.length) return m;
  const positions = n.flatMap((c, i) => [0, 1, 2].map((d) => from[d]! + (sum[i * 3 + d]! / c) * s)), indices: number[] = [];
  for (const [a, b, c, d] of quads) {
    const e = Math.hypot(...sub(P(positions, a), P(positions, c))), f = Math.hypot(...sub(P(positions, b), P(positions, d)));
    if (e <= f) indices.push(a, b, c, a, c, d); else indices.push(a, b, d, b, c, d);
  }
  return { positions, indices };
}

/** Its edges as rods `thick` across, meeting in balls. */
export function wire(m: MeshData, edges: readonly (readonly [number, number])[], thick: number): MeshData {
  const r = thick / 2, positions: number[] = [], indices: number[] = [], sides = edges.length > 6000 ? 4 : 8, rings = sides / 2, joined = new Set<number>();
  if (r <= 0) return m;
  const add = (p: Vec3) => positions.push(...p) / 3 - 1;
  for (const [a, b] of edges) {
    const A = P(m.positions, a), B = P(m.positions, b), w = unit(sub(B, A)), u = unit(cross(w, Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v = cross(w, u), first = positions.length / 3;
    joined.add(a); joined.add(b);
    for (const p of [A, B]) for (let i = 0; i < sides; i++) { const f = (i / sides) * 2 * Math.PI, c = Math.cos(f) * r, s = Math.sin(f) * r; add([p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]); }
    for (let i = 0; i < sides; i++) { const j = (i + 1) % sides, [p, q] = [first + i, first + j]; indices.push(p, q, q + sides, p, q + sides, p + sides); }
  }
  for (const c of joined) {
    const o = P(m.positions, c), top = add([o[0], o[1], o[2] + r]), first = top + 1;
    for (let j = 1; j < rings; j++) for (let i = 0; i < sides; i++) { const f = (i / sides) * 2 * Math.PI, g = (j / rings) * Math.PI; add([o[0] + Math.cos(f) * Math.sin(g) * r, o[1] + Math.sin(f) * Math.sin(g) * r, o[2] + Math.cos(g) * r]); }
    const end = add([o[0], o[1], o[2] - r]), at = (j: number, i: number) => first + (j - 1) * sides + (i % sides);
    for (let i = 0; i < sides; i++) { indices.push(top, at(1, i), at(1, i + 1), end, at(rings - 1, i + 1), at(rings - 1, i)); for (let j = 1; j < rings - 1; j++) indices.push(at(j, i), at(j + 1, i), at(j + 1, i + 1), at(j, i), at(j + 1, i + 1), at(j, i + 1)); }
  }
  return { positions, indices };
}
