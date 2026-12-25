/**
 * 3D's Sculpt Mode, as Blender's: brushes that push, smooth, pull and flatten a mesh's surface like clay. A brush
 * works on every corner within its radius of where it touches, most at the middle and fading to nothing at its edge.
 * Everything here is in the mesh's own space; the view turns the pointer into a place on the mesh.
 */
import type { MeshData } from './scene-edit';
import type { Vec3 } from './scene-format';

export type Brush = 'draw' | 'clay' | 'crease' | 'smooth' | 'flatten' | 'inflate' | 'pinch' | 'grab' | 'pull' | 'mask';
export const BRUSHES: { id: Brush; label: string; key: string; about: string }[] = [
  { id: 'draw', label: 'Draw', key: 'X', about: 'Builds the surface up (Ctrl digs in)' },
  { id: 'clay', label: 'Clay', key: 'L', about: 'Lays clay on in flat strips and fills hollows (Ctrl takes it off)' },
  { id: 'crease', label: 'Crease', key: 'V', about: 'Cuts a sharp fold (Ctrl raises a ridge)' },
  { id: 'smooth', label: 'Smooth', key: 'S', about: 'Evens out bumps' },
  { id: 'flatten', label: 'Flatten', key: 'T', about: 'Presses it towards a flat plane' },
  { id: 'inflate', label: 'Inflate', key: 'I', about: 'Swells it out each way (Ctrl shrinks)' },
  { id: 'pinch', label: 'Pinch', key: 'P', about: 'Draws the surface together, for sharper edges (Ctrl spreads it)' },
  { id: 'grab', label: 'Grab', key: 'G', about: 'Moves a piece along with the pointer' },
  { id: 'pull', label: 'Pull out', key: 'K', about: 'Draws out a horn, a finger or a tail behind the pointer' },
  { id: 'mask', label: 'Mask', key: 'M', about: 'Darkens what no brush may move (Ctrl rubs it out)' },
];
/* C is not a brush: it opens comments everywhere in Mobius. */
/** Fewest corners a mesh is given for sculpting, and most. */
export const SCULPT_DETAIL = 6000;
export const MAX_SCULPT_CORNERS = 250_000;

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];

/**
 * Every triangle cut into four at its edges' middles, the shape kept exactly as it was (no rounding), until the mesh
 * has at least `least` corners: detail for brushes to move. Pictures' places (uvs) and faces come along.
 */
export function densify<M extends Clay>(m: M, least = SCULPT_DETAIL): M {
  let cur: Clay = { positions: [...m.positions], indices: [...m.indices], ...(m.uvs ? { uvs: [...m.uvs] } : {}), ...(m.faces ? { faces: [...m.faces] } : {}), ...(m.masked?.length === m.positions.length / 3 ? { masked: [...m.masked] } : {}) };
  for (let level = 0; level < 8 && cur.positions.length / 3 < least; level++) {
    const positions = [...cur.positions];
    const uvs = cur.uvs ? [...cur.uvs] : undefined, masked = cur.masked ? [...cur.masked] : undefined;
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
        if (masked) masked.push((masked[a]! + masked[b]!) / 2);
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
    cur = { positions, indices, ...(uvs ? { uvs } : {}), ...(faces ? { faces } : {}), ...(masked ? { masked } : {}) };
  }
  return { ...m, ...cur };
}

/** Each corner's normal: the triangles round it, weighted by their size. With `only`, right for the corners it marks alone. */
export function cornerNormals(positions: ArrayLike<number>, indices: ArrayLike<number>, only?: Uint8Array): Float32Array {
  const n = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    if (only && !only[a] && !only[b] && !only[c]) continue;
    const A = a * 3, B = b * 3, C = c * 3, ax = positions[A]!, ay = positions[A + 1]!, az = positions[A + 2]!;
    const ux = positions[B]! - ax, uy = positions[B + 1]! - ay, uz = positions[B + 2]! - az, vx = positions[C]! - ax, vy = positions[C + 1]! - ay, vz = positions[C + 2]! - az;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    n[A]! += x; n[A + 1]! += y; n[A + 2]! += z; n[B]! += x; n[B + 1]! += y; n[B + 2]! += z; n[C]! += x; n[C + 1]! += y; n[C + 2]! += z;
  }
  for (let i = 0; i < n.length; i += 3) { if (only && !only[i / 3]) continue; const l = Math.sqrt(n[i]! * n[i]! + n[i + 1]! * n[i + 1]! + n[i + 2]! * n[i + 2]!) || 1; n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l; }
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

/** How far along a ray (in the mesh's own space) the surface is, or null where the ray passes it by: asked at every move of the pointer. */
export function meets(m: MeshData, o: Vec3, d: Vec3): number | null {
  const { positions: p, indices: I } = m;
  let best = Infinity;
  for (let k = 0; k + 2 < I.length; k += 3) {
    const a = I[k]! * 3, b = I[k + 1]! * 3, c = I[k + 2]! * 3, ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const ux = p[b]! - ax, uy = p[b + 1]! - ay, uz = p[b + 2]! - az, vx = p[c]! - ax, vy = p[c + 1]! - ay, vz = p[c + 2]! - az;
    const hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz;
    if (det === 0) continue;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t > 1e-9 && t < best) best = t;
  }
  return best === Infinity ? null : best;
}

/** A mesh being sculpted: `masked` says, corner by corner, how far no brush may move it (0 to 1). */
export interface Clay extends MeshData { uvs?: number[]; masked?: number[] }

export interface Dab {
  brush: Exclude<Brush, 'grab'>;
  /** Where the brush touches, in the mesh's own space. */
  at: Vec3;
  radius: number;
  /** 0 to 1. */
  strength: number;
  /** Ctrl held: Draw digs in, Inflate shrinks. */
  invert?: boolean;
  /** How far the pointer went since the last touch: what Pull out drags along, and the way a Crease runs. */
  by?: Vec3;
  /** The other side does the same, across the mesh's own x. */
  both?: boolean;
}
type Caught = { corner: number; weight: number }[];

const acrossX = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
/** The dab, and with `both` the same on the other side. */
const sides = (d: Dab): Dab[] => (d.both ? [d, { ...d, at: acrossX(d.at), ...(d.by ? { by: acrossX(d.by) } : {}) }] : [d]);

/**
 * What a brush catches on each side: what it catches on both, near the middle, is shared between them, so the middle
 * does not move twice. A masked corner is caught as much less as it is masked.
 */
export function caughtBy(m: { positions: ArrayLike<number>; masked?: readonly number[] }, at: Vec3, radius: number, both = false): Caught[] {
  const held = m.masked?.length === m.positions.length / 3 ? m.masked : null;
  const free = (list: Caught) => (held ? list.filter((c) => { c.weight *= 1 - held[c.corner]!; return c.weight > 0; }) : list);
  const one = free(within(m.positions, at, radius));
  if (!both) return [one];
  const two = free(within(m.positions, acrossX(at), radius));
  if (Math.abs(at[0]) < radius) {
    const first = new Map(one.map((c) => [c.corner, c]));
    for (const c of two) { const o = first.get(c.corner); if (!o) continue; const share = Math.max(o.weight, c.weight) / (o.weight + c.weight); o.weight *= share; c.weight *= share; }
  }
  return [one, two];
}

/**
 * One touch of a brush: `m` changed in place. Each touch moves the surface a tenth of the radius at full strength, so
 * a stroke of many touches builds up as clay does.
 */
export function dab(m: Clay, d: Dab): void {
  if (d.brush === 'mask') {
    const n = m.positions.length / 3, masked = m.masked?.length === n ? m.masked : (m.masked = new Array<number>(n).fill(0));
    for (const { at, radius } of sides(d)) for (const { corner, weight } of within(m.positions, at, radius)) masked[corner] = Math.min(1, Math.max(0, masked[corner]! + weight * d.strength * (d.invert ? -1 : 1)));
    return;
  }
  const caught = caughtBy(m, d.at, d.radius, d.both);
  sides(d).forEach((one, i) => pressed(m, one, caught[i]!));
}

function pressed({ positions, indices }: Clay, d: Dab, hit: Caught): void {
  if (!hit.length) return;
  const sign = d.invert ? -1 : 1, step = d.radius * 0.1 * d.strength;
  if (d.brush === 'pull') { for (const { corner: i, weight: w } of hit) for (let k = 0; k < 3; k++) positions[i * 3 + k] = positions[i * 3 + k]! + (d.by?.[k] ?? 0) * w; return; }
  const near = new Uint8Array(positions.length / 3);
  for (const { corner } of hit) near[corner] = 1;
  if (d.brush === 'smooth') {
    // Towards the middle of its neighbours, all from where they were before; again and again where the corners are close
    // together, so a wide brush smooths a fine mesh as well as a coarse one.
    const sides3: number[] = [], sum = new Float64Array(near.length * 4);
    let long = 0;
    for (let t = 0; t + 2 < indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = indices[t + k]!, b = indices[t + ((k + 1) % 3)]!;
      if (!near[a] && !near[b]) continue;
      sides3.push(a, b);
      long += Math.hypot(positions[a * 3]! - positions[b * 3]!, positions[a * 3 + 1]! - positions[b * 3 + 1]!, positions[a * 3 + 2]! - positions[b * 3 + 2]!);
    }
    const times = Math.min(8, Math.max(1, Math.round(d.radius / ((long / (sides3.length / 2)) * 4))));
    for (let n = 0; n < times; n++) {
      for (const { corner } of hit) sum.fill(0, corner * 4, corner * 4 + 4);
      for (let e = 0; e < sides3.length; e += 2) for (const [a, b] of [[sides3[e]!, sides3[e + 1]!], [sides3[e + 1]!, sides3[e]!]] as const) if (near[a]) { sum[a * 4]! += positions[b * 3]!; sum[a * 4 + 1]! += positions[b * 3 + 1]!; sum[a * 4 + 2]! += positions[b * 3 + 2]!; sum[a * 4 + 3]!++; }
      for (const { corner: i, weight: w } of hit) { const k = Math.min(1, d.strength * w), all = sum[i * 4 + 3]!; if (all) for (let c = 0; c < 3; c++) positions[i * 3 + c] = positions[i * 3 + c]! + (sum[i * 4 + c]! / all - positions[i * 3 + c]!) * k; }
    }
    return;
  }
  const normals = cornerNormals(positions, indices, near);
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
  // The way the stroke runs, along the surface: a fold is drawn together across it, not along it.
  const up = d.by ? d.by[0] * way[0] + d.by[1] * way[1] + d.by[2] * way[2] : 0, run = d.by ? d.by.map((v, k) => v - way[k]! * up) : [0, 0, 0], far = Math.hypot(...run);
  if (far > 1e-9) for (let k = 0; k < 3; k++) run[k] = run[k]! / far;
  /** Towards the middle of the brush (or of the stroke), along the surface. */
  const inwards = (o: number, amount: number) => {
    const to = [0, 1, 2].map((k) => d.at[k]! - positions[o + k]!), out = to[0]! * way[0] + to[1]! * way[1] + to[2]! * way[2], on = d.brush === 'crease' ? to[0]! * run[0]! + to[1]! * run[1]! + to[2]! * run[2]! : 0;
    for (let k = 0; k < 3; k++) positions[o + k] = positions[o + k]! + (to[k]! - way[k]! * out - run[k]! * on) * amount;
  };
  for (const { corner: i, weight: w } of hit) {
    const o = i * 3, off = (positions[o]! - mid[0]) * way[0] + (positions[o + 1]! - mid[1]) * way[1] + (positions[o + 2]! - mid[2]) * way[2];
    if (d.brush === 'draw') for (let k = 0; k < 3; k++) positions[o + k] = positions[o + k]! + way[k]! * step * w * sign;
    else if (d.brush === 'inflate') for (let k = 0; k < 3; k++) positions[o + k] = positions[o + k]! + normals[o + k]! * step * w * sign;
    else if (d.brush === 'flatten') { const k = Math.min(1, d.strength * w * 0.5); for (let c = 0; c < 3; c++) positions[o + c] = positions[o + c]! - way[c]! * off * k; }
    else if (d.brush === 'clay') {
      // Up to a flat top a little above the middle, and nothing above it moved: hollows fill first.
      const under = step * 1.6 - off * sign;
      if (under > 0) for (let c = 0; c < 3; c++) positions[o + c] = positions[o + c]! + way[c]! * sign * Math.min(under, step * 2.5) * w * 0.7;
    } else if (d.brush === 'crease') {
      for (let c = 0; c < 3; c++) positions[o + c] = positions[o + c]! - way[c]! * step * w * w * 1.5 * sign;
      inwards(o, 0.12 * d.strength * w);
    } else inwards(o, 0.15 * d.strength * w * sign);
  }
}

/** Grab: the corners caught when the stroke began, each moved by `by` as much as its weight. */
export function grab(start: readonly number[], positions: number[], caught: readonly { corner: number; weight: number }[], by: Vec3, strength = 1): void {
  for (const { corner: i, weight: w } of caught) for (let k = 0; k < 3; k++) positions[i * 3 + k] = start[i * 3 + k]! + by[k]! * w * strength;
}
/** Grab on both sides at once: each side from `start`, what both caught moved by the two together. */
export function grabBoth(start: readonly number[], positions: number[], caught: readonly Caught[], by: Vec3, strength = 1): void {
  for (const list of caught) for (const { corner: i } of list) for (let k = 0; k < 3; k++) positions[i * 3 + k] = start[i * 3 + k]!;
  caught.forEach((list, n) => { const way = n ? acrossX(by) : by; for (const { corner: i, weight: w } of list) for (let k = 0; k < 3; k++) positions[i * 3 + k] = positions[i * 3 + k]! + way[k]! * w * strength; });
}

/** Which brushes get more corners where they work. */
export const NEEDS_DETAIL: ReadonlySet<Brush> = new Set(['draw', 'clay', 'crease', 'inflate', 'pinch', 'pull']);
/** How long an edge may be under a brush, as a part of its radius, before it is cut in two. */
export const FINE = 0.22;

/**
 * More corners only where the brush is: every edge there longer than `longest` cut in two, the shape kept and no gap
 * opened. A triangle is always cut across its longest edge (Rivara's way), so none ends up a sliver. `m` is changed in
 * place; true if anything was cut. It runs at every touch of a brush, so it looks closely only at what is near.
 */
export function detailed(m: Clay, at: Vec3, radius: number, longest: number, both = false, most = MAX_SCULPT_CORNERS): boolean {
  const { positions: P3, indices: I } = m, spots = both ? [at, acrossX(at)] : [at], key = (a: number, b: number) => (a < b ? a * 0x4000000 + b : b * 0x4000000 + a);
  const long2 = (a: number, b: number) => { const x = P3[a * 3]! - P3[b * 3]!, y = P3[a * 3 + 1]! - P3[b * 3 + 1]!, z = P3[a * 3 + 2]! - P3[b * 3 + 2]!; return x * x + y * y + z * z; };
  /** The longest side of a triangle, 0 to 2; of two the same, the one both its triangles would pick. */
  const top = (t: number) => { let best = 0, l0 = -1, e0 = 0; for (let k = 0; k < 3; k++) { const a = I[t + k]!, b = I[t + ((k + 1) % 3)]!, l = long2(a, b), e = key(a, b); if (l > l0 * (1 + 1e-9) || (l >= l0 * (1 - 1e-9) && e > e0)) { best = k; l0 = l; e0 = e; } } return best; };
  // The triangles whose middle the brush covers.
  const r9 = radius * radius * 9;
  let near: number[] = [], any = false;
  for (let t = 0; t + 2 < I.length; t += 3) {
    const a = I[t]! * 3, b = I[t + 1]! * 3, c = I[t + 2]! * 3, x = P3[a]! + P3[b]! + P3[c]!, y = P3[a + 1]! + P3[b + 1]! + P3[c + 1]!, z = P3[a + 2]! + P3[b + 2]! + P3[c + 2]!;
    for (const s of spots) { const dx = x - 3 * s[0], dy = y - 3 * s[1], dz = z - 3 * s[2]; if (dx * dx + dy * dy + dz * dz < r9) { near.push(t); break; } }
  }
  for (let round = 0; round < 6 && P3.length / 3 < most; round++) {
    const cut = new Map<number, number>(), ends: [number, number][] = [], on = new Uint8Array(P3.length / 3);
    const mark = (a: number, b: number) => { const e = key(a, b); if (cut.has(e)) return; cut.set(e, -1); ends.push([a, b]); on[a] = 1; on[b] = 1; };
    for (const t of near) { const k = top(t), p = I[t + k]!, q = I[t + ((k + 1) % 3)]!; if (long2(p, q) > longest * longest) mark(p, q); }
    if (!cut.size) return any;
    // A triangle cut anywhere is cut across its longest side too, and so on outwards until all agree.
    const parted = new Set<number>();
    for (let more = true; more;) {
      more = false;
      for (let t = 0; t + 2 < I.length; t += 3) {
        const a = I[t]!, b = I[t + 1]!, c = I[t + 2]!;
        if (on[a]! + on[b]! + on[c]! < 2 || parted.has(t) || (!cut.has(key(a, b)) && !cut.has(key(b, c)) && !cut.has(key(c, a)))) continue;
        parted.add(t);
        const k = top(t), p = I[t + k]!, q = I[t + ((k + 1) % 3)]!;
        if (!cut.has(key(p, q))) { mark(p, q); more = true; }
      }
    }
    for (const [a, b] of ends) {
      cut.set(key(a, b), P3.length / 3);
      P3.push((P3[a * 3]! + P3[b * 3]!) / 2, (P3[a * 3 + 1]! + P3[b * 3 + 1]!) / 2, (P3[a * 3 + 2]! + P3[b * 3 + 2]!) / 2);
      if (m.uvs) m.uvs.push((m.uvs[a * 2]! + m.uvs[b * 2]!) / 2, (m.uvs[a * 2 + 1]! + m.uvs[b * 2 + 1]!) / 2);
      if (m.masked) m.masked.push((m.masked[a]! + m.masked[b]!) / 2);
    }
    const looked = new Set(near), next = [...near];
    // The first piece takes the triangle's place; the others go to the end of the list.
    for (const t of parted) {
      const k = top(t), a = I[t + k]!, b = I[t + ((k + 1) % 3)]!, c = I[t + ((k + 2) % 3)]!, x = cut.get(key(a, b))!, y = cut.get(key(b, c)), z = cut.get(key(c, a)), f = m.faces?.[t / 3], here = looked.has(t);
      const more = (p: number, q: number, r: number) => { if (here) next.push(I.length); I.push(p, q, r); if (m.faces) m.faces.push(f!); };
      if (y === undefined) { I[t] = x; I[t + 1] = b; I[t + 2] = c; } else { I[t] = x; I[t + 1] = b; I[t + 2] = y; more(x, y, c); }
      if (z === undefined) more(a, x, c); else { more(a, x, z); more(z, x, c); }
    }
    near = next;
    any = true;
  }
  return any;
}
