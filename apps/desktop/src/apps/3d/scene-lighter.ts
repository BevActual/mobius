/**
 * A lighter copy of a shape, for when it is far away. Edges are drawn in one after another, the one that changes the
 * shape least first, each corner onto a corner next to it (Garland and Heckbert's quadrics), so what is left are
 * corners the shape had, with their shading, their place on a picture and the bones that hold them.
 */
import type { Geometry } from './scene-format';

/** Shapes with fewer triangles than this are light enough. */
const FEW = 200;
/** How far the surface may be out, as a share of the shape's size: better a little heavier than in pieces. */
const OUT = 0.03;
/** An open edge, or one where a picture is cut, is held this much more than the surface. */
const EDGE = 10;

/** Ten numbers for a sum of planes: how far off all of them a point is, squared. */
function addPlane(Q: Float64Array, v: number, a: number, b: number, c: number, d: number, w: number) {
  const n = [a, b, c, d];
  for (let i = 0, k = v * 10; i < 4; i++) for (let j = i; j < 4; j++) Q[k++]! += w * n[i]! * n[j]!;
}
function off(Q: Float64Array, v: number, x: number, y: number, z: number): number {
  const k = v * 10;
  return Q[k]! * x * x + 2 * Q[k + 1]! * x * y + 2 * Q[k + 2]! * x * z + 2 * Q[k + 3]! * x + Q[k + 4]! * y * y + 2 * Q[k + 5]! * y * z + 2 * Q[k + 6]! * y + Q[k + 7]! * z * z + 2 * Q[k + 8]! * z + Q[k + 9]!;
}

/** The least first. */
class Heap {
  cost: number[] = []; what: [number, number, number][] = [];
  push(cost: number, what: [number, number, number]) {
    let i = this.cost.length;
    while (i > 0) { const up = (i - 1) >> 1; if (this.cost[up]! <= cost) break; this.cost[i] = this.cost[up]!; this.what[i] = this.what[up]!; i = up; }
    this.cost[i] = cost; this.what[i] = what;
  }
  pop(): { cost: number; what: [number, number, number] } | null {
    if (!this.cost.length) return null;
    const out = { cost: this.cost[0]!, what: this.what[0]! }, cost = this.cost.pop()!, what = this.what.pop()!, n = this.cost.length;
    if (!n) return out;
    let i = 0;
    for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && this.cost[k + 1]! < this.cost[k]!) k++; if (this.cost[k]! >= cost) break; this.cost[i] = this.cost[k]!; this.what[i] = this.what[k]!; i = k; }
    this.cost[i] = cost; this.what[i] = what;
    return out;
  }
}

/** About `keep` of its triangles, or null when it is light already or can't be much lighter. `pictured`: where its picture is cut is kept. */
export function lighterShape(g: Geometry, keep: number, pictured = false): Geometry | null {
  const P = g.positions, N = g.normals, U = pictured ? g.uvs : undefined, all = g.indices.length / 3;
  if (all < FEW || keep >= 1) return null;
  let size = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { min[i % 3] = Math.min(min[i % 3]!, P[i]!); max[i % 3] = Math.max(max[i % 3]!, P[i]!); }
  size = Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) || 1;
  // Corners in one place are one point; `T` keeps which corner each triangle has there.
  const at = new Map<string, number>(), point = new Uint32Array(P.length / 3), first: number[] = [];
  for (let i = 0; i < point.length; i++) {
    const key = [0, 1, 2].map((k) => Math.round((P[i * 3 + k]! / size) * 1e5)).join();
    let p = at.get(key);
    if (p === undefined) { p = first.length; at.set(key, p); first.push(i); }
    point[i] = p;
  }
  const T: number[] = [], of: number[][] = first.map(() => []);
  for (let t = 0; t < all; t++) {
    const [a, b, c] = [g.indices[t * 3]!, g.indices[t * 3 + 1]!, g.indices[t * 3 + 2]!], [x, y, z] = [point[a]!, point[b]!, point[c]!];
    if (x === y || y === z || z === x) continue;
    for (const p of [x, y, z]) of[p]!.push(T.length / 3);
    T.push(a, b, c);
  }
  const gone = new Uint8Array(T.length / 3), stamp = new Uint32Array(first.length), Q = new Float64Array(first.length * 10), weight = new Float64Array(first.length);
  const X = (p: number, k: number) => P[first[p]! * 3 + k]!;
  /** Its normal, as long as twice its area. */
  const face = (a: number, b: number, c: number) => {
    const u = [0, 1, 2].map((k) => X(b, k) - X(a, k)), v = [0, 1, 2].map((k) => X(c, k) - X(a, k));
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  };
  const sameOn = (a: number, b: number) => a === b || !U || (Math.abs(U[a * 2]! - U[b * 2]!) < 1e-5 && Math.abs(U[a * 2 + 1]! - U[b * 2 + 1]!) < 1e-5);
  const sides = new Map<number, { t: number; a: number; b: number; cut: boolean; n: number }>();
  for (let t = 0; t < gone.length; t++) {
    const c = [T[t * 3]!, T[t * 3 + 1]!, T[t * 3 + 2]!], p = c.map((v) => point[v]!), n = face(p[0]!, p[1]!, p[2]!), long = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (long > 0) { const [a, b, d] = n.map((v) => v / long) as [number, number, number], e = -(a * X(p[0]!, 0) + b * X(p[0]!, 1) + d * X(p[0]!, 2)); for (const v of p) { addPlane(Q, v, a, b, d, e, long); weight[v]! += long; } }
    for (let k = 0; k < 3; k++) {
      const a = c[k]!, b = c[(k + 1) % 3]!, lo = Math.min(point[a]!, point[b]!), hi = Math.max(point[a]!, point[b]!), key = lo * first.length + hi, had = sides.get(key);
      if (!had) { sides.set(key, { t, a, b, cut: false, n: 1 }); continue; }
      had.n++;
      const [ha, hb] = point[had.a] === point[a] ? [had.a, had.b] : [had.b, had.a];
      if (!sameOn(ha, a) || !sameOn(hb, b)) had.cut = true;
    }
  }
  const edged = new Uint8Array(first.length);
  for (const s of sides.values()) if (s.cut || s.n !== 2) {
    // A plane standing on the edge, so that the edge stays where it is.
    const a = point[s.a]!, b = point[s.b]!, n = face(point[T[s.t * 3]!]!, point[T[s.t * 3 + 1]!]!, point[T[s.t * 3 + 2]!]!), e = [0, 1, 2].map((k) => X(b, k) - X(a, k));
    const m = [n[1]! * e[2]! - n[2]! * e[1]!, n[2]! * e[0]! - n[0]! * e[2]!, n[0]! * e[1]! - n[1]! * e[0]!], l = Math.hypot(...m), w = EDGE * (e[0]! ** 2 + e[1]! ** 2 + e[2]! ** 2);
    if (s.n !== 2) edged[a] = edged[b] = 1;
    if (l > 0) for (const v of [a, b]) addPlane(Q, v, m[0]! / l, m[1]! / l, m[2]! / l, -(m[0]! * X(a, 0) + m[1]! * X(a, 1) + m[2]! * X(a, 2)) / l, w);
  }
  const heap = new Heap(), ask = (u: number, v: number) => {
    if (edged[u] && !edged[v]) return;
    const x = X(v, 0), y = X(v, 1), z = X(v, 2), long = (X(u, 0) - x) ** 2 + (X(u, 1) - y) ** 2 + (X(u, 2) - z) ** 2;
    // On a flat part every edge costs nothing: the shortest goes first.
    heap.push(Math.max(0, off(Q, u, x, y, z) + off(Q, v, x, y, z)) / (weight[u]! + weight[v]! || 1) + long * 1e-6, [u, v, stamp[u]! + stamp[v]!]);
  };
  for (const key of sides.keys()) { const a = Math.floor(key / first.length), b = key % first.length; ask(a, b); ask(b, a); }
  const alive = (p: number) => (of[p] = of[p]!.filter((t) => !gone[t])), corner = (t: number, p: number) => [0, 1, 2].find((k) => point[T[t * 3 + k]!] === p)!;
  const near = (p: number) => { const out = new Set<number>(); for (const t of of[p]!) for (let k = 0; k < 3; k++) out.add(point[T[t * 3 + k]!]!); out.delete(p); return out; };
  const limit = (OUT * size) ** 2, dead = new Uint8Array(first.length);
  let left = gone.length;
  for (let next = heap.pop(); next && left > all * keep && next.cost < limit; next = heap.pop()) {
    const [u, v, when] = next.what;
    if (dead[u] || dead[v] || when !== stamp[u]! + stamp[v]!) continue;
    const mine = alive(u), shared = mine.filter((t) => corner(t, v) !== undefined), beside = near(v);
    // Where more meets than the triangles between them, the surface would fold onto itself.
    alive(v);
    if (!shared.length || [...near(u)].filter((p) => beside.has(p)).length > shared.length) continue;
    const goesTo = new Map<number, number>();
    for (const t of shared) goesTo.set(T[t * 3 + corner(t, u)]!, T[t * 3 + corner(t, v)]!);
    const moves: [number, number][] = [];
    let fits = true;
    for (const t of mine) {
      if (shared.includes(t)) continue;
      const k = corner(t, u), had = T[t * 3 + k]!, p = [0, 1, 2].map((i) => point[T[t * 3 + i]!]!), was = face(p[0]!, p[1]!, p[2]!);
      p[k] = v;
      const is = face(p[0]!, p[1]!, p[2]!), dot = was[0]! * is[0]! + was[1]! * is[1]! + was[2]! * is[2]!;
      if (dot <= 0.25 * Math.hypot(...was) * Math.hypot(...is)) { fits = false; break; }
      let to = goesTo.get(had) ?? [...goesTo].find(([from]) => sameOn(from, had) && U)?.[1];
      if (to === undefined) {
        // Off the edge a picture is cut along, it would be torn; where only the shading breaks, the corner that faces the same way does.
        if (U) { fits = false; break; }
        let best = -Infinity;
        for (const s of of[v]!) { const c = T[s * 3 + corner(s, v)]!, like = N[c * 3]! * is[0]! + N[c * 3 + 1]! * is[1]! + N[c * 3 + 2]! * is[2]!; if (like > best) { best = like; to = c; } }
      }
      moves.push([t * 3 + k, to!]);
    }
    if (!fits) continue;
    for (const t of shared) { gone[t] = 1; left--; }
    for (const [i, to] of moves) { T[i] = to; of[v]!.push(Math.floor(i / 3)); }
    for (let k = 0; k < 10; k++) Q[v * 10 + k]! += Q[u * 10 + k]!;
    weight[v]! += weight[u]!;
    dead[u] = 1; stamp[v]!++;
    alive(v);
    for (const p of near(v)) { ask(v, p); ask(p, v); }
  }
  if (left > all * 0.7) return null;
  // Only the corners that are left.
  const now = new Map<number, number>(), from: number[] = [], indices: number[] = [];
  for (let t = 0; t < gone.length; t++) if (!gone[t]) for (let k = 0; k < 3; k++) { const c = T[t * 3 + k]!; let i = now.get(c); if (i === undefined) { i = from.length; now.set(c, i); from.push(c); } indices.push(i); }
  const take = (list: Float32Array, wide: number) => { const out = new Float32Array(from.length * wide); from.forEach((c, i) => out.set(list.subarray(c * wide, (c + 1) * wide), i * wide)); return out; };
  return { positions: take(P, 3), normals: take(N, 3), indices: Uint32Array.from(indices), ...(g.uvs ? { uvs: take(g.uvs, 2) } : {}) };
}
