/**
 * Thin walls, for Check for printing: from points on each face, a short ray straight into the part; where it comes out
 * of the far side of the wall sooner than `least` mm, the wall there is thinner than a printer can make (two lines of a
 * 0.4 mm nozzle, 0.8 mm). Triangles are put in a grid first, so each ray only meets the few near it.
 */
import type { PartMesh } from './cad-format';

/** Thinner than this (mm) is too thin for a usual 0.4 mm nozzle: it lays two lines for the thinnest wall. */
export const LEAST_WALL = 0.8;

export interface Walls {
  /** How much of the surface (mm²) sits on a wall thinner than `least`. */
  thinArea: number;
  /** The thinnest wall found (mm), null when every ray went further than `least` before leaving the part. */
  thinnest: number | null;
}

/** Where a ray from `o` along `d` meets triangle a b c (Möller–Trumbore), or null. */
function hit(o: number[], d: number[], a: number[], b: number[], c: number[]): number | null {
  const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  const p = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!];
  const det = e1[0]! * p[0]! + e1[1]! * p[1]! + e1[2]! * p[2]!;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const s = [o[0]! - a[0]!, o[1]! - a[1]!, o[2]! - a[2]!];
  const u = (s[0]! * p[0]! + s[1]! * p[1]! + s[2]! * p[2]!) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!];
  const v = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  return (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) * inv;
}

export function thinWalls(mesh: Pick<PartMesh, 'positions' | 'triangles' | 'min' | 'max'>, least = LEAST_WALL): Walls {
  const P = mesh.positions, T = mesh.triangles;
  const n = Math.floor(T.length / 3);
  if (!n) return { thinArea: 0, thinnest: null };
  const corner = (i: number) => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
  // A grid of cells about `least` across (no more than 64 a side), each listing the triangles whose box touches it.
  const span = [0, 1, 2].map((k) => Math.max(1e-6, mesh.max[k]! - mesh.min[k]!));
  const cell = Math.max(least, ...span.map((s) => s / 64));
  const dims = span.map((s) => Math.max(1, Math.ceil(s / cell) + 1));
  const at = (v: number, k: number) => Math.min(dims[k]! - 1, Math.max(0, Math.floor((v - mesh.min[k]!) / cell)));
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (z * dims[1]! + y) * dims[0]! + x;
  const tris: { a: number[]; b: number[]; c: number[]; normal: number[]; area: number }[] = [];
  for (let t = 0; t < n; t++) {
    const a = corner(T[t * 3]!), b = corner(T[t * 3 + 1]!), c = corner(T[t * 3 + 2]!);
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const cr = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const len = Math.hypot(cr[0]!, cr[1]!, cr[2]!);
    tris.push({ a, b, c, normal: len ? cr.map((x) => x / len) : [0, 0, 0], area: len / 2 });
    const lo = [0, 1, 2].map((k) => at(Math.min(a[k]!, b[k]!, c[k]!), k)), hi = [0, 1, 2].map((k) => at(Math.max(a[k]!, b[k]!, c[k]!), k));
    for (let x = lo[0]!; x <= hi[0]!; x++) for (let y = lo[1]!; y <= hi[1]!; y++) for (let z = lo[2]!; z <= hi[2]!; z++) {
      const k = key(x, y, z);
      const list = grid.get(k);
      if (list) list.push(t); else grid.set(k, [t]);
    }
  }
  // Four points on each face, each standing for a quarter of it.
  const SAMPLES = [[1 / 3, 1 / 3, 1 / 3], [2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3]];
  let thinArea = 0;
  let thinnest: number | null = null;
  for (let t = 0; t < n; t++) {
    const { a, b, c, normal, area } = tris[t]!;
    if (!area) continue;
    const d = normal.map((x) => -x);
    for (const [wa, wb, wc] of SAMPLES) {
      const o = [0, 1, 2].map((k) => wa! * a[k]! + wb! * b[k]! + wc! * c[k]!);
      const end = o.map((v, k) => v + d[k]! * least);
      const lo = [0, 1, 2].map((k) => at(Math.min(o[k]!, end[k]!), k)), hi = [0, 1, 2].map((k) => at(Math.max(o[k]!, end[k]!), k));
      let near = Infinity;
      const seen = new Set<number>();
      for (let x = lo[0]!; x <= hi[0]!; x++) for (let y = lo[1]!; y <= hi[1]!; y++) for (let z = lo[2]!; z <= hi[2]!; z++) {
        for (const u of grid.get(key(x, y, z)) ?? []) {
          if (u === t || seen.has(u)) continue;
          seen.add(u);
          const other = tris[u]!;
          // Only the far side of the wall counts: a face turned away from where the ray came in.
          if (other.normal[0]! * d[0]! + other.normal[1]! * d[1]! + other.normal[2]! * d[2]! < 0.5) continue;
          const s = hit(o, d, other.a, other.b, other.c);
          if (s !== null && s > 1e-4 && s < near) near = s;
        }
      }
      if (near < least) {
        thinArea += area / SAMPLES.length;
        thinnest = thinnest === null ? near : Math.min(thinnest, near);
      }
    }
  }
  return { thinArea, thinnest };
}
