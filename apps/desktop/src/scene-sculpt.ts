/**
 * Scene's Sculpt Mode, as Blender's: brushes that push, smooth, pull and flatten a mesh's surface like clay. A brush
 * works on every corner within its radius of where it touches, most at the middle and fading to nothing at its edge.
 * Everything here is in the mesh's own space; the view turns the pointer into a place on the mesh.
 */
import type { MeshData } from './scene-edit';
import type { Vec3 } from './scene-format';

export type Brush = 'draw' | 'smooth' | 'grab' | 'inflate' | 'flatten';
export const BRUSHES: { id: Brush; label: string; key: string; about: string }[] = [
  { id: 'draw', label: 'Draw', key: 'X', about: 'Builds the surface up (Ctrl digs in)' },
  { id: 'smooth', label: 'Smooth', key: 'S', about: 'Evens out bumps' },
  { id: 'grab', label: 'Grab', key: 'G', about: 'Pulls a piece along with the pointer' },
  { id: 'inflate', label: 'Inflate', key: 'I', about: 'Swells it out each way (Ctrl shrinks)' },
  { id: 'flatten', label: 'Flatten', key: 'T', about: 'Presses it towards a flat plane' },
];
/** Fewest corners a mesh is given for sculpting, and most. */
export const SCULPT_DETAIL = 6000;
export const MAX_SCULPT_CORNERS = 250_000;

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];

/**
 * Every triangle cut into four at its edges' middles, the shape kept exactly as it was (no rounding), until the mesh
 * has at least `least` corners: detail for brushes to move. Pictures' places (uvs) and faces come along.
 */
export function densify<M extends MeshData & { uvs?: number[] }>(m: M, least = SCULPT_DETAIL): M {
  let cur: MeshData & { uvs?: number[] } = { positions: [...m.positions], indices: [...m.indices], ...(m.uvs ? { uvs: [...m.uvs] } : {}), ...(m.faces ? { faces: [...m.faces] } : {}) };
  for (let level = 0; level < 8 && cur.positions.length / 3 < least; level++) {
    const positions = [...cur.positions];
    const uvs = cur.uvs ? [...cur.uvs] : undefined;
    if ((positions.length / 3) * 4 > MAX_SCULPT_CORNERS) break;
    const mids = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let at = mids.get(key);
      if (at === undefined) {
        at = positions.length / 3;
        const p = P(cur.positions, a), q = P(cur.positions, b);
        positions.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
        if (uvs && cur.uvs) uvs.push((cur.uvs[a * 2]! + cur.uvs[b * 2]!) / 2, (cur.uvs[a * 2 + 1]! + cur.uvs[b * 2 + 1]!) / 2);
        mids.set(key, at);
      }
      return at;
    };
    const indices: number[] = [];
    const faces: number[] | undefined = cur.faces ? [] : undefined;
    for (let t = 0; t + 2 < cur.indices.length; t += 3) {
      const a = cur.indices[t]!, b = cur.indices[t + 1]!, c = cur.indices[t + 2]!;
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      // The four pieces stay on the face their triangle was on.
      if (faces) { const f = cur.faces![t / 3]!; faces.push(f, f, f, f); }
    }
    cur = { positions, indices, ...(uvs ? { uvs } : {}), ...(faces ? { faces } : {}) };
  }
  return { ...m, ...cur };
}

/** Each corner's neighbours along the mesh's edges. */
export function neighboursOf(m: MeshData): number[][] {
  const out = Array.from({ length: m.positions.length / 3 }, () => new Set<number>());
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = m.indices[t]!, b = m.indices[t + 1]!, c = m.indices[t + 2]!;
    out[a]!.add(b).add(c); out[b]!.add(a).add(c); out[c]!.add(a).add(b);
  }
  return out.map((s) => [...s]);
}

/** Each corner's normal: the triangles round it, weighted by their size. */
export function cornerNormals(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const n = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    const pa = P(positions, a), pb = P(positions, b), pc = P(positions, c);
    const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
    const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    for (const i of [a, b, c]) { n[i * 3] = n[i * 3]! + f[0]!; n[i * 3 + 1] = n[i * 3 + 1]! + f[1]!; n[i * 3 + 2] = n[i * 3 + 2]! + f[2]!; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i] = n[i]! / l; n[i + 1] = n[i + 1]! / l; n[i + 2] = n[i + 2]! / l; }
  return n;
}

/** How much a brush moves a corner `d` from its middle: all at the middle, smoothly none at `radius`. */
export function falloff(d: number, radius: number): number {
  if (d >= radius) return 0;
  const x = d / radius;
  return (1 - x * x) ** 2;
}

/** The corners within `radius` of `at`, with how much the brush moves each. */
export function within(positions: ArrayLike<number>, at: Vec3, radius: number): { corner: number; weight: number }[] {
  const out: { corner: number; weight: number }[] = [];
  const r2 = radius * radius;
  for (let i = 0; i < positions.length / 3; i++) {
    const dx = positions[i * 3]! - at[0], dy = positions[i * 3 + 1]! - at[1], dz = positions[i * 3 + 2]! - at[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < r2) out.push({ corner: i, weight: falloff(Math.sqrt(d2), radius) });
  }
  return out;
}

export interface Dab {
  brush: Exclude<Brush, 'grab'>;
  /** Where the brush touches, in the mesh's own space. */
  at: Vec3;
  radius: number;
  /** 0 to 1. */
  strength: number;
  /** Ctrl held: Draw digs in, Inflate shrinks. */
  invert?: boolean;
}

/**
 * One touch of a brush: `positions` changed in place. `neighbours` is needed for Smooth. Each touch moves the surface
 * a tenth of the radius at full strength, so a stroke of many touches builds up as clay does.
 */
export function dab(positions: number[], indices: ArrayLike<number>, d: Dab, neighbours?: readonly number[][]): void {
  const hit = within(positions, d.at, d.radius);
  if (!hit.length) return;
  const sign = d.invert ? -1 : 1;
  const step = d.radius * 0.1 * d.strength;
  const normals = cornerNormals(positions, indices);
  // The way the touched piece faces on the whole, and its middle: what Draw pushes along and Flatten presses towards.
  const area: Vec3 = [0, 0, 0], middle: Vec3 = [0, 0, 0];
  let total = 0;
  for (const { corner, weight } of hit) {
    for (let k = 0; k < 3; k++) { area[k] = area[k]! + normals[corner * 3 + k]! * weight; middle[k] = middle[k]! + positions[corner * 3 + k]! * weight; }
    total += weight;
  }
  const l = Math.hypot(...area) || 1;
  const way: Vec3 = [area[0] / l, area[1] / l, area[2] / l];
  const mid: Vec3 = total ? [middle[0] / total, middle[1] / total, middle[2] / total] : d.at;
  const before = d.brush === 'smooth' ? positions.slice() : positions;
  for (const { corner: i, weight: w } of hit) {
    const o = i * 3;
    if (d.brush === 'draw') for (let k = 0; k < 3; k++) positions[o + k] = positions[o + k]! + way[k]! * step * w * sign;
    else if (d.brush === 'inflate') for (let k = 0; k < 3; k++) positions[o + k] = positions[o + k]! + normals[o + k]! * step * w * sign;
    else if (d.brush === 'flatten') {
      const off = (positions[o]! - mid[0]) * way[0] + (positions[o + 1]! - mid[1]) * way[1] + (positions[o + 2]! - mid[2]) * way[2];
      const k = Math.min(1, d.strength * w * 0.5);
      for (let c = 0; c < 3; c++) positions[o + c] = positions[o + c]! - way[c]! * off * k;
    } else if (d.brush === 'smooth' && neighbours) {
      const near = neighbours[i]!;
      if (!near.length) continue;
      const avg = [0, 0, 0];
      for (const j of near) for (let c = 0; c < 3; c++) avg[c] = avg[c]! + before[j * 3 + c]!;
      const k = Math.min(1, d.strength * w);
      for (let c = 0; c < 3; c++) positions[o + c] = before[o + c]! + (avg[c]! / near.length - before[o + c]!) * k;
    }
  }
}

/** Grab: the corners caught when the stroke began, each moved by `by` as much as its weight. */
export function grab(start: readonly number[], positions: number[], caught: readonly { corner: number; weight: number }[], by: Vec3, strength = 1): void {
  for (const { corner: i, weight: w } of caught) for (let k = 0; k < 3; k++) positions[i * 3 + k] = start[i * 3 + k]! + by[k]! * w * strength;
}
