/**
 * Rooms' walls as lines on a plan (rooms-format.ts): where they meet, the rooms they close round and their floors, and
 * the sums with points and outlines that the plan, the roof, the stairs and the home in 3D share. Metres, x right, y up.
 */
import { wallLength, type Home, type RoomLabel, type Vec2, type Wall } from './rooms-format';

/** Walls closer than this (a millimetre) meet. */
export const EPS = 1e-3;
/** The smallest floor counted as a room, square metres. */
export const LEAST_ROOM = 0.1;

export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
export const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
export const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A wall's own frame: its start, the way along it, the way to its left, and its length. */
export function frameOf(w: Pick<Wall, 'a' | 'b'>): { o: Vec2; d: Vec2; n: Vec2; len: number } {
  const len = wallLength(w) || 1;
  const d: Vec2 = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
  return { o: w.a, d, n: [-d[1], d[0]], len };
}
/** The point `s` along a wall and `t` to its left. */
export const along = (f: ReturnType<typeof frameOf>, s: number, t = 0): Vec2 => [f.o[0] + f.d[0] * s + f.n[0] * t, f.o[1] + f.d[1] * s + f.n[1] * t];

/** How far `p` is from the segment a-b, and where along it (0 to 1) the nearest point is. */
export function nearOnSegment(p: Vec2, a: Vec2, b: Vec2): { d: number; t: number } {
  const ab = sub(b, a), l2 = dot(ab, ab);
  const t = l2 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return { d: dist(p, add(a, mul(ab, t))), t };
}

/** Signed area: more than 0 when the corners go round anticlockwise. */
export function signedArea(poly: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += cross(poly[i]!, poly[(i + 1) % poly.length]!);
  return s / 2;
}

export function inside(p: Vec2, poly: readonly Vec2[]): boolean {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}

/** Triangles (corner numbers) covering an anticlockwise polygon without holes, by cutting off ears. */
export function earClip(poly: readonly Vec2[]): number[] {
  const left = poly.map((_, i) => i);
  const out: number[] = [];
  const isEar = (k: number) => {
    const n = left.length;
    const ia = left[(k + n - 1) % n]!, ib = left[k]!, ic = left[(k + 1) % n]!;
    const a = poly[ia]!, b = poly[ib]!, c = poly[ic]!;
    if (cross(sub(b, a), sub(c, b)) <= 1e-12) return false;
    for (const j of left) {
      if (j === ia || j === ib || j === ic) continue;
      const p = poly[j]!;
      if (cross(sub(b, a), sub(p, a)) >= 0 && cross(sub(c, b), sub(p, b)) >= 0 && cross(sub(a, c), sub(p, c)) >= 0) return false;
    }
    return true;
  };
  let guard = poly.length * poly.length + 10;
  while (left.length > 3 && guard-- > 0) {
    let cut = -1;
    for (let k = 0; k < left.length; k++) if (isEar(k)) { cut = k; break; }
    if (cut < 0) cut = 0; // not quite simple: cut anyway rather than stop
    const n = left.length;
    out.push(left[(cut + n - 1) % n]!, left[cut]!, left[(cut + 1) % n]!);
    left.splice(cut, 1);
  }
  if (left.length === 3) out.push(left[0]!, left[1]!, left[2]!);
  return out;
}

// ---- Where walls meet ----

export interface Segment { a: number; b: number; wall: string }
/** Walls' middle lines cut wherever they meet or cross: points (`nodes`) and the pieces between them. */
export interface Graph { nodes: Vec2[]; segments: Segment[] }

export function graphOf(walls: readonly Wall[]): Graph {
  const cuts = walls.map(() => [0, 1]);
  for (let i = 0; i < walls.length; i++) {
    const wi = walls[i]!, di = sub(wi.b, wi.a), li = wallLength(wi);
    for (let j = i + 1; j < walls.length; j++) {
      const wj = walls[j]!, dj = sub(wj.b, wj.a), lj = wallLength(wj);
      const den = cross(di, dj);
      if (Math.abs(den) < 1e-9 * li * lj) {
        // Side by side: where one's ends lie on the other.
        for (const [p, onto, list] of [[wj.a, wi, cuts[i]!], [wj.b, wi, cuts[i]!], [wi.a, wj, cuts[j]!], [wi.b, wj, cuts[j]!]] as const) {
          const near = nearOnSegment(p, onto.a, onto.b);
          if (near.d < EPS) list.push(near.t);
        }
        continue;
      }
      const w = sub(wj.a, wi.a);
      const t = cross(w, dj) / den, u = cross(w, di) / den;
      const ei = EPS / li, ej = EPS / lj;
      if (t >= -ei && t <= 1 + ei && u >= -ej && u <= 1 + ej) {
        cuts[i]!.push(Math.min(1, Math.max(0, t)));
        cuts[j]!.push(Math.min(1, Math.max(0, u)));
      }
    }
  }
  const nodes: Vec2[] = [];
  const grid = new Map<string, number[]>();
  const nodeAt = (p: Vec2): number => {
    const gx = Math.round(p[0] / EPS), gy = Math.round(p[1] / EPS);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) {
      for (const k of grid.get(`${x},${y}`) ?? []) if (dist(nodes[k]!, p) < EPS) return k;
    }
    nodes.push(p);
    const key = `${gx},${gy}`;
    grid.set(key, [...(grid.get(key) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  const segments: Segment[] = [];
  const seen = new Set<string>();
  walls.forEach((w, i) => {
    const ts = [...new Set(cuts[i]!.map((t) => Math.round(t * 1e9) / 1e9))].sort((x, y) => x - y);
    const ids = ts.map((t) => nodeAt(add(w.a, mul(sub(w.b, w.a), t))));
    for (let k = 0; k + 1 < ids.length; k++) {
      const a = ids[k]!, b = ids[k + 1]!;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      segments.push({ a, b, wall: w.id });
    }
  });
  return { nodes, segments };
}

// ---- Rooms ----

export interface Room {
  /** Round the walls' middle lines, anticlockwise. */
  outline: Vec2[];
  /** Round the walls' inner faces: the floor. */
  floor: Vec2[];
  /** The floor's area, square metres. */
  area: number;
  /** The walls round it. */
  walls: string[];
  /** Its name and floor, when it has been named. */
  label?: RoomLabel;
  /** Where its name is written. */
  at: Vec2;
}

/** The rooms the walls of a level close round, largest first; each named by the label that falls inside it. */
export function roomsOf(home: Home, level: string): Room[] {
  const walls = home.walls.filter((w) => w.level === level);
  const thick = new Map(walls.map((w) => [w.id, w.thickness]));
  const g = graphOf(walls);
  // Walls that end in the open close nothing: take them away, again and again.
  let segs = g.segments.slice();
  for (;;) {
    const degree = new Map<number, number>();
    for (const s of segs) { degree.set(s.a, (degree.get(s.a) ?? 0) + 1); degree.set(s.b, (degree.get(s.b) ?? 0) + 1); }
    const kept = segs.filter((s) => degree.get(s.a)! > 1 && degree.get(s.b)! > 1);
    if (kept.length === segs.length) break;
    segs = kept;
  }
  // Half-edges 2s (a to b) and 2s+1 (b to a); each node's going-out half-edges by angle.
  const from = (h: number) => (h % 2 ? segs[h >> 1]!.b : segs[h >> 1]!.a);
  const to = (h: number) => (h % 2 ? segs[h >> 1]!.a : segs[h >> 1]!.b);
  const out = new Map<number, number[]>();
  for (let h = 0; h < segs.length * 2; h++) out.set(from(h), [...(out.get(from(h)) ?? []), h]);
  const angle = (h: number) => { const d = sub(g.nodes[to(h)]!, g.nodes[from(h)]!); return Math.atan2(d[1], d[0]); };
  for (const list of out.values()) list.sort((x, y) => angle(x) - angle(y));
  // The next half-edge round a face keeps the face on its left: the one just clockwise of the way back.
  const next = (h: number) => {
    const list = out.get(to(h))!;
    const back = list.indexOf(h ^ 1);
    return list[(back - 1 + list.length) % list.length]!;
  };
  const used = new Set<number>();
  const rooms: Room[] = [];
  for (let start = 0; start < segs.length * 2; start++) {
    if (used.has(start)) continue;
    const loop: number[] = [];
    for (let h = start, guard = 0; !used.has(h) && guard < segs.length * 2 + 1; h = next(h), guard++) { used.add(h); loop.push(h); }
    const outline = loop.map((h) => g.nodes[from(h)]!);
    if (outline.length < 3 || signedArea(outline) <= 1e-6) continue;
    const half = loop.map((h) => (thick.get(segs[h >> 1]!.wall) ?? 0) / 2);
    const floor = offsetInward(outline, half);
    const area = signedArea(floor);
    if (area < LEAST_ROOM) continue;
    rooms.push({ outline, floor, area, walls: [...new Set(loop.map((h) => segs[h >> 1]!.wall))], at: pointInside(floor) });
  }
  rooms.sort((x, y) => y.area - x.area);
  // A label names the smallest room it falls in.
  for (const label of home.rooms.filter((r) => r.level === level)) {
    const hit = rooms.filter((r) => !r.label && inside(label.at, r.outline)).sort((x, y) => x.area - y.area)[0];
    if (hit) { hit.label = label; hit.at = label.at; }
  }
  return rooms;
}

/** Each side of an anticlockwise polygon moved in (to its left) by its own distance, corners where the moved sides meet. */
export function offsetInward(poly: readonly Vec2[], by: readonly number[]): Vec2[] {
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n]!;
    const len = dist(p, q) || 1;
    const d: Vec2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const left: Vec2 = [-d[1], d[0]];
    return { p: add(p, mul(left, by[i]!)), d };
  });
  return poly.map((p, i) => {
    const l0 = lines[(i - 1 + n) % n]!, l1 = lines[i]!;
    const den = cross(l0.d, l1.d);
    if (Math.abs(den) < 1e-9) return l1.p; // straight on: the side's own start, moved in
    const t = cross(sub(l1.p, l0.p), l1.d) / den;
    return add(l0.p, mul(l0.d, t));
  });
}

/** A point well inside a polygon, for its name: its middle when that is inside, else the middle of its biggest triangle. */
export function pointInside(poly: readonly Vec2[]): Vec2 {
  const a = signedArea(poly);
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, c = cross(p, q);
    cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  const mid: Vec2 = a ? [cx / (6 * a), cy / (6 * a)] : poly[0] ?? [0, 0];
  if (inside(mid, poly)) return mid;
  const tris = earClip(poly);
  let best: Vec2 = mid, most = -1;
  for (let k = 0; k < tris.length; k += 3) {
    const p = poly[tris[k]!]!, q = poly[tris[k + 1]!]!, r = poly[tris[k + 2]!]!;
    const area = Math.abs(cross(sub(q, p), sub(r, p)));
    if (area > most) { most = area; best = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]; }
  }
  return best;
}

/** What is left of an outline on the side of a line where `f` is not below zero. */
export function clipped<P extends readonly number[]>(poly: readonly P[], f: (p: P) => number): P[] {
  const out: P[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!, fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp > 0 && fq < 0) || (fp < 0 && fq > 0)) { const t = fp / (fp - fq); out.push(p.map((v, k) => v + (q[k]! - v) * t) as unknown as P); }
  });
  return out;
}

/** Outlines with straight, never inward corners (such as triangles), less the part of them under a `hole` of the same kind. */
export function without(polys: readonly Vec2[][], hole: readonly Vec2[]): Vec2[][] {
  return polys.flatMap((poly) => {
    const kept: Vec2[][] = [];
    let rest = poly;
    hole.forEach((a, i) => {
      const d = sub(hole[(i + 1) % hole.length]!, a), left = (p: Vec2) => cross(d, sub(p, a));
      kept.push(clipped(rest, (p) => -left(p)));
      rest = clipped(rest, left);
    });
    // Where the hole misses it, it stays one piece.
    return rest.length < 3 || signedArea(rest) < 1e-7 ? [poly] : kept.filter((k) => k.length > 2 && signedArea(k) > 1e-7);
  });
}
