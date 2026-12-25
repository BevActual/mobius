/**
 * 3D's Bevel (Blender's Ctrl+B, and its Bevel modifier): chosen edges cut off by a strip of `segments` faces, flat
 * with one and rounder with more. Where beveled edges meet, the corner gets a small face of its own,
 * or, between three rounded ones, a piece of a ball; where a beveled
 * edge ends, its strip slides its ends along the edges beside it.
 *
 * The bevel is worked out once at no width: every new corner starts where the old one was and goes a fixed way for each
 * metre of width (`ways`), so the width can follow the pointer without working it out again.
 */
import { facesOf, visibleEdges, type MeshData } from './scene-edit';
import { compact, toPolys } from './scene-modifiers';
import type { Vec3 } from './scene-format';

/** Most segments a bevel may have. */
export const MAX_SEGMENTS = 12;

export interface Bevel {
  /** The mesh at no width: new corners sit on the old ones until moved along their ways. */
  mesh: MeshData;
  /** The corners that move, and for each, which way (in the object's own space) per metre of width. */
  corners: number[];
  ways: Vec3[];
  /** The widest the bevel can be before its new faces run into each other (half the shortest edge it slides along). */
  limit: number;
  /** The corners of the bevel's own faces (to choose afterwards). */
  made: number[];
}

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

/** A face's normal from all its corners (Newell's way), so a face that is not quite flat still gets one. */
function normalOf(pos: (i: number) => Vec3, f: readonly number[]): Vec3 {
  const n: Vec3 = [0, 0, 0];
  for (let k = 0; k < f.length; k++) {
    const a = pos(f[k]!), b = pos(f[(k + 1) % f.length]!);
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return unit(n);
}

/** A face of any shape as triangles (ear clipping in its own plane), keeping its winding. */
export function triangulateFace(pos: (i: number) => Vec3, f: readonly number[]): [number, number, number][] {
  if (f.length < 3) return [];
  if (f.length === 3) return [[f[0]!, f[1]!, f[2]!]];
  const n = normalOf(pos, f);
  const u = unit(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]));
  const v = cross(n, u);
  const flat = new Map(f.map((i) => { const p = pos(i); return [i, [dot(p, u), dot(p, v)] as [number, number]]; }));
  const area2 = (a: number, b: number, c: number) => { const [ax, ay] = flat.get(a)!, [bx, by] = flat.get(b)!, [cx, cy] = flat.get(c)!; return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); };
  const inside = (p: number, a: number, b: number, c: number) => area2(a, b, p) >= -1e-12 && area2(b, c, p) >= -1e-12 && area2(c, a, p) >= -1e-12;
  const ring = [...f];
  const out: [number, number, number][] = [];
  while (ring.length > 3) {
    let cut = -1;
    for (let k = 0; k < ring.length && cut < 0; k++) {
      const a = ring[(k + ring.length - 1) % ring.length]!, b = ring[k]!, c = ring[(k + 1) % ring.length]!;
      if (area2(a, b, c) <= 1e-12) continue;
      if (ring.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      cut = k;
    }
    // Nothing clips cleanly (a face folded over itself): fan what is left so no hole is left.
    if (cut < 0) { for (let k = 1; k + 1 < ring.length; k++) out.push([ring[0]!, ring[k]!, ring[k + 1]!]); return out; }
    out.push([ring[(cut + ring.length - 1) % ring.length]!, ring[cut]!, ring[(cut + 1) % ring.length]!]);
    ring.splice(cut, 1);
  }
  out.push([ring[0]!, ring[1]!, ring[2]!]);
  return out;
}

/** Part of the way from one direction to another, at an even speed. */
function swing(a: Vec3, b: Vec3, t: number): Vec3 {
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), s = Math.sin(angle);
  return s < 1e-6 ? a : add(scale(a, Math.sin((1 - t) * angle) / s), scale(b, Math.sin(t * angle) / s));
}
/** The middle of the ball that comes nearest to going through all of these points; null when they lie in one plane. */
function ballOf(points: readonly Vec3[]): Vec3 | null {
  const m = scale(points.reduce(add, [0, 0, 0] as Vec3), 1 / points.length), q = points.map((p) => sub(p, m)), sq = q.map((p) => dot(p, p)), mean = sq.reduce((a, b) => a + b, 0) / sq.length;
  // Least squares about their own middle: three equations for where the ball's middle is from there.
  const A = [0, 1, 2].map((i) => [0, 1, 2].map((j) => 2 * q.reduce((s, p) => s + p[i]! * p[j]!, 0)) as Vec3) as [Vec3, Vec3, Vec3], b = [0, 1, 2].map((i) => q.reduce((s, p, k) => s + p[i]! * (sq[k]! - mean), 0)) as Vec3;
  const det = dot(A[0], cross(A[1], A[2])), size = (A[0][0] + A[1][1] + A[2][2]) / 3;
  if (Math.abs(det) < 1e-5 * size ** 3) return null;
  return add(m, scale(add(add(scale(cross(A[1], A[2]), b[0]), scale(cross(A[2], A[0]), b[1])), scale(cross(A[0], A[1]), b[2])), 1 / det));
}

/**
 * Bevels edges `edges` (pairs of corners) of `m` with `segments` faces across each. Null when none of them has a face
 * on both sides, or a corner they touch is on an open rim (where there is no way round it).
 */
export function bevel(m: MeshData, edges: readonly (readonly [number, number])[], segments = 1): Bevel | null {
  segments = Math.max(1, Math.min(MAX_SEGMENTS, Math.round(segments)));
  const polys = toPolys(m).faces;
  const pos = (i: number) => P(m.positions, i);
  /** Which face has each edge going its way round (a>b). */
  const owner = new Map<string, number>();
  polys.forEach((f, fi) => f.forEach((a, k) => owner.set(`${a}>${f[(k + 1) % f.length]}`, fi)));
  /** The face (of `facesOf`) each edge going its way round belongs to, so old faces keep their ids. */
  const region = facesOf(m);
  const regionOf = new Map<string, number>();
  region.forEach((r, t) => { for (let k = 0; k < 3; k++) regionOf.set(`${m.indices[t * 3 + k]}>${m.indices[t * 3 + ((k + 1) % 3)]}`, r); });
  let nextId = region.reduce((n, r) => Math.max(n, r + 1), 0);
  const beveled = new Set<string>();
  for (const [a, b] of edges) if (owner.has(`${a}>${b}`) && owner.has(`${b}>${a}`)) beveled.add(edgeKey(a, b));
  if (!beveled.size) return null;
  const isBev = (a: number, b: number) => beveled.has(edgeKey(a, b));
  const touched = new Set<number>();
  for (const k of beveled) for (const c of k.split(',')) touched.add(Number(c));

  /** For each face and corner of it: the corner before and after it. */
  type Corner = { f: number; prev: number; next: number };
  const cornersAt = new Map<number, Corner[]>();
  polys.forEach((f, fi) => f.forEach((c, k) => {
    if (!touched.has(c)) return;
    const at = { f: fi, prev: f[(k + f.length - 1) % f.length]!, next: f[(k + 1) % f.length]! };
    const l = cornersAt.get(c); if (l) l.push(at); else cornersAt.set(c, [at]);
  }));
  /** The faces round each touched corner, in order: each next one comes in by the edge the one before left by. */
  const around = new Map<number, Corner[]>();
  for (const v of touched) {
    const list = cornersAt.get(v) ?? [];
    const byPrev = new Map(list.map((c) => [c.prev, c]));
    const ring: Corner[] = [];
    let at = list[0];
    while (at && ring.length <= list.length) { ring.push(at); at = byPrev.get(at.next); if (at === list[0]) break; }
    if (at !== list[0] || ring.length !== list.length) return null;
    around.set(v, ring);
  }

  const positions = [...m.positions];
  const ways: Vec3[] = [];
  const moving: number[] = [];
  let limit = Infinity;
  /** A new corner starting at old corner `v`, going `way` per metre of width. */
  const fresh = (v: number, way: Vec3) => {
    const i = positions.length / 3;
    positions.push(...pos(v));
    moving.push(i); ways.push(way);
    return i;
  };
  /** Keeps the width under half of each edge at `v` the new corner goes along. */
  const bound = (v: number, way: Vec3, others: number[]) => {
    for (const o of others) {
      const e = sub(pos(o), pos(v));
      const len = Math.hypot(...e);
      const along = dot(way, e) / (len || 1);
      if (along > 1e-9) limit = Math.min(limit, (0.5 * len) / along);
    }
  };
  /** The sine of the angle at `v` between the ways to `a` and `b` (never so small that a way runs off). */
  const sinAt = (v: number, a: number, b: number) => Math.max(0.2, Math.hypot(...cross(unit(sub(pos(a), pos(v))), unit(sub(pos(b), pos(v))))));

  // Where a beveled edge stops at a corner, the strip slides along the plain edges beside it.
  const slideBy = new Map<string, { v: number; x: number; sum: number; n: number }>();
  const slideOn = (v: number, x: number, k: number) => { const key = `${v}>${x}`; const s = slideBy.get(key); if (s) { s.sum += k; s.n++; } else slideBy.set(key, { v, x, sum: k, n: 1 }); };
  for (const [v, ring] of around) for (const c of ring) {
    const a = isBev(c.prev, v), b = isBev(v, c.next);
    if (a && !b) slideOn(v, c.next, 1 / sinAt(v, c.prev, c.next));
    if (b && !a) slideOn(v, c.prev, 1 / sinAt(v, c.prev, c.next));
  }
  const slid = new Map<string, number>();
  for (const [key, s] of slideBy) {
    const way = scale(unit(sub(pos(s.x), pos(s.v))), s.sum / s.n);
    bound(s.v, way, [s.x]);
    slid.set(key, fresh(s.v, way));
  }

  /** What each face's corner becomes, from the side it comes in by to the side it leaves by. */
  const seqOf = new Map<string, number[]>();
  for (const [v, ring] of around) for (const c of ring) {
    const a = isBev(c.prev, v), b = isBev(v, c.next);
    let seq: number[];
    if (a && b) {
      // Between two beveled edges: where the two edges, each moved in by the width, cross (straight on when the two
      // edges run on in one line; inside corners work the same way).
      const n = normalOf(pos, polys[c.f]!);
      const na = unit(cross(n, sub(pos(v), pos(c.prev)))), nb = unit(cross(n, sub(pos(c.next), pos(v))));
      const way = scale(add(na, nb), 1 / Math.max(0.04, 1 + dot(na, nb)));
      bound(v, way, [c.prev, c.next]);
      seq = [fresh(v, way)];
    } else if (a) seq = [slid.get(`${v}>${c.next}`)!];
    else if (b) seq = [slid.get(`${v}>${c.prev}`)!];
    else {
      const sa = slid.get(`${v}>${c.prev}`), sb = slid.get(`${v}>${c.next}`);
      seq = [...(sa !== undefined ? [sa] : []), ...(sa !== undefined && sb !== undefined ? [] : [v]), ...(sb !== undefined ? [sb] : [])];
    }
    seqOf.set(`${c.f}@${v}`, seq);
  }
  const seq = (f: number, v: number) => seqOf.get(`${f}@${v}`)!;

  // Across each beveled edge, at each end: the curve from one face's new corner to the other's.
  const arcs = new Map<string, number[]>();
  const arcByEnds = new Map<string, number[]>();
  const wayOf = (i: number): Vec3 => { const k = moving.indexOf(i); return k < 0 ? [0, 0, 0] : ways[k]!; };
  /** The curve at end `v` of edge a–b, always from the face that has the edge going low to high to the other face. */
  const arcAt = (x: number, y: number, v: number): number[] => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = `${a},${b}@${v}`;
    const got = arcs.get(key);
    if (got) return got;
    const F = owner.get(`${a}>${b}`)!, G = owner.get(`${b}>${a}`)!;
    // F goes a to b; at a that is its leaving side, at b its coming-in side (and the other way round for G).
    const from = v === a ? seq(F, a).at(-1)! : seq(F, b)[0]!;
    const to = v === a ? seq(G, a)[0]! : seq(G, b).at(-1)!;
    const along = unit(sub(pos(v === a ? b : a), pos(v)));
    const uA = wayOf(from), uB = wayOf(to);
    // The profile's corner: on the edge, as far along it as the two ends are on average. A rational curve through it
    // (weighted by the corner's angle) is a true circle's arc, as round as Blender's.
    const mid = scale(along, (dot(uA, along) + dot(uB, along)) / 2);
    const ca = sub(uA, mid), cb = sub(uB, mid);
    const cos = dot(ca, cb) / ((Math.hypot(...ca) * Math.hypot(...cb)) || 1);
    const weight = Math.sin(Math.acos(Math.max(-1, Math.min(1, cos))) / 2);
    // Two beveled edges running on in one line meet in the same curve: they share its corners, so no sliver is left.
    const same = `${v}|${Math.min(from, to)}|${Math.max(from, to)}|${mid.map((x) => x.toFixed(6))}`;
    const twin = arcByEnds.get(same);
    if (twin) { const out = twin[0] === from ? twin : [...twin].reverse(); arcs.set(key, out); return out; }
    const out = [from];
    for (let k = 1; k < segments; k++) {
      const s = k / segments;
      const [p, q, r] = [(1 - s) * (1 - s), 2 * s * (1 - s) * weight, s * s];
      const way = scale(add(add(scale(uA, p), scale(mid, q)), scale(uB, r)), 1 / (p + q + r));
      out.push(fresh(v, way));
    }
    out.push(to);
    arcs.set(key, out);
    arcByEnds.set(same, out);
    return out;
  };

  const faces: { loop: number[]; id: number }[] = [];
  const made = new Set<number>();
  // Every old face, its touched corners swapped for what they became.
  polys.forEach((f, fi) => {
    const loop: number[] = [];
    for (const c of f) { if (touched.has(c)) loop.push(...seq(fi, c)); else loop.push(c); }
    faces.push({ loop: loop.filter((c, k) => c !== loop[(k + 1) % loop.length]), id: regionOf.get(`${f[0]}>${f[1]}`) ?? 0 });
  });
  // The strips: `segments` faces across each beveled edge (edge keys are low,high).
  for (const key of beveled) {
    const [p, q] = key.split(',').map(Number) as [number, number];
    const atP = arcAt(p, q, p), atQ = arcAt(p, q, q);
    for (let k = 0; k < segments; k++) {
      const loop = [atQ[k]!, atP[k]!, atP[k + 1]!, atQ[k + 1]!];
      loop.forEach((c) => made.add(c));
      faces.push({ loop, id: nextId++ });
    }
  }
  // Where the strips meet at a corner, a face closes the gap between them.
  const caps: number[][] = [], domed: number[][] = [];
  for (const [v, ring] of around) {
    const cycle: number[] = [];
    ring.forEach((c) => {
      cycle.push(...seq(c.f, v));
      if (isBev(v, c.next)) {
        const arc = arcAt(v, c.next, v);
        const fromHere = owner.get(`${Math.min(v, c.next)}>${Math.max(v, c.next)}`) === c.f;
        const inner = arc.slice(1, -1);
        cycle.push(...(fromHere ? inner : inner.reverse()));
      }
    });
    let loop = cycle.filter((c, k) => c !== cycle[(k + 1) % cycle.length]);
    // Out along a curve and back along the same one encloses nothing: fold such there-and-backs away.
    for (let folded = true; folded && loop.length >= 3;) {
      folded = false;
      for (let k = 0; k < loop.length; k++) {
        if (loop[(k + loop.length - 1) % loop.length] !== loop[(k + 1) % loop.length]) continue;
        loop = loop.filter((_, j) => j !== k && j !== (k + 1) % loop.length);
        folded = true;
        break;
      }
    }
    if (new Set(loop).size < 3) continue;
    loop.reverse();
    loop.forEach((c) => made.add(c));
    // Three or more rounded edges: the corner between them is a piece of a ball, in rings round its middle.
    const ball = segments > 1 && ring.filter((c) => isBev(v, c.next)).length > 2 && loop.length > ring.length ? ballOf(loop.map(wayOf)) : null;
    const reach = ball ? loop.map((c) => Math.hypot(...sub(wayOf(c), ball))) : [];
    if (!ball || Math.max(...reach) > 1.5 * Math.min(...reach)) { caps.push(loop); continue; }
    const out = loop.map((c) => sub(wayOf(c), ball)), mean = reach.reduce((a, b) => a + b, 0) / reach.length;
    const middle = unit(out.reduce((a, d) => add(a, unit(d)), [0, 0, 0] as Vec3)), rings = Math.max(1, Math.ceil(segments / 2));
    let last = loop;
    for (let r = 1; r < rings; r++) {
      const t = r / rings, next = out.map((d, k) => fresh(v, add(ball, scale(swing(unit(d), middle, t), reach[k]! + (mean - reach[k]!) * t))));
      last.forEach((c, k) => { const j = (k + 1) % last.length; domed.push([c, last[j]!, next[j]!, next[k]!]); });
      last = next;
    }
    const top = fresh(v, add(ball, scale(middle, mean)));
    last.forEach((c, k) => domed.push([c, last[(k + 1) % last.length]!, top]));
    for (const f of domed) for (const c of f) made.add(c);
  }

  // Faces are made at no width, so their shapes (to cut into triangles) are read at half the widest width.
  const t = Number.isFinite(limit) ? limit / 2 : 0.1;
  const sample = [...positions];
  moving.forEach((i, k) => { for (let d = 0; d < 3; d++) sample[i * 3 + d]! += ways[k]![d]! * t; });
  const at = (i: number) => P(sample, i);
  // A cap lying flat with the face beside it (the end of a lone rounded edge) is part of that face.
  const faceOfEdge = new Map<string, number>();
  faces.forEach((f, fi) => f.loop.forEach((c, k) => faceOfEdge.set(`${c}>${f.loop[(k + 1) % f.loop.length]}`, fi)));
  for (const loop of caps) {
    const n = normalOf(at, loop);
    let join: number | null = null;
    for (let k = 0; k < loop.length && join === null; k++) {
      const fi = faceOfEdge.get(`${loop[(k + 1) % loop.length]}>${loop[k]}`);
      if (fi !== undefined && fi < polys.length && dot(normalOf(at, faces[fi]!.loop), n) > 0.9999) join = faces[fi]!.id;
    }
    faces.push({ loop, id: join ?? nextId++ });
  }

  for (const loop of domed) faces.push({ loop, id: nextId++ });
  const indices: number[] = [], faceIds: number[] = [];
  for (const f of faces) for (const tri of triangulateFace(at, f.loop)) { indices.push(...tri); faceIds.push(f.id); }
  // Corners nothing uses any more (the old ones the bevel replaced) are left out.
  const used = compact({ positions, indices });
  const remap = new Map<number, number>();
  indices.forEach((v, k) => remap.set(v, used.indices[k]!));
  const corners: number[] = [], kept: Vec3[] = [];
  moving.forEach((i, k) => { const j = remap.get(i); if (j !== undefined) { corners.push(j); kept.push(ways[k]!); } });
  return {
    mesh: { positions: used.positions, indices: used.indices, faces: faceIds },
    corners, ways: kept,
    limit: Number.isFinite(limit) ? limit : 1,
    made: [...made].map((c) => remap.get(c)).filter((c): c is number => c !== undefined),
  };
}

/** The bevel at `width` (held under its limit): the new corners moved out along their ways. */
export function bevelAt(m: MeshData, edges: readonly (readonly [number, number])[], width: number, segments = 1): MeshData | null {
  const b = bevel(m, edges, segments);
  if (!b) return null;
  const w = Math.max(0, Math.min(width, b.limit * 0.999));
  const positions = [...b.mesh.positions];
  b.corners.forEach((c, k) => { for (let d = 0; d < 3; d++) positions[c * 3 + d]! += b.ways[k]![d]! * w; });
  return { ...b.mesh, positions };
}

/** The edges between faces that meet at more than `angle` degrees: what the Bevel modifier rounds. */
export function sharpEdges(m: MeshData, angle: number): [number, number][] {
  const faces = facesOf(m);
  const normals: Vec3[] = [];
  for (let t = 0; t < faces.length; t++) {
    const a = P(m.positions, m.indices[t * 3]!), b = P(m.positions, m.indices[t * 3 + 1]!), c = P(m.positions, m.indices[t * 3 + 2]!);
    normals.push(unit(cross(sub(b, a), sub(c, a))));
  }
  const byEdge = new Map<string, number[]>();
  for (let t = 0; t < faces.length; t++) for (let k = 0; k < 3; k++) {
    const key = edgeKey(m.indices[t * 3 + k]!, m.indices[t * 3 + ((k + 1) % 3)]!);
    const l = byEdge.get(key); if (l) l.push(t); else byEdge.set(key, [t]);
  }
  const cos = Math.cos((angle * Math.PI) / 180);
  return visibleEdges(m, faces).filter(([a, b]) => {
    const tris = byEdge.get(edgeKey(a, b)) ?? [];
    return tris.length === 2 && dot(normals[tris[0]!]!, normals[tris[1]!]!) < cos;
  });
}

/**
 * A round cut that ends at a side leaves its last flat piece as thin as chance has it, and a bevel can be no wider than
 * half of it. Such a piece, when it is thinner than `width`, is folded into the corner beside it: the round edge's last
 * point goes to where the edge ends, and every other face stays the way it faces.
 */
export function withoutSlivers(m: MeshData, width: number, angle: number): MeshData {
  const ends = new Map<number, number[]>();
  for (const [a, b] of sharpEdges(m, angle)) for (const [x, y] of [[a, b], [b, a]] as const) { const l = ends.get(x); if (l) l.push(y); else ends.set(x, [y]); }
  const pos = (i: number) => P(m.positions, i), trisAt = new Map<number, number[]>();
  m.indices.forEach((v, i) => { const l = trisAt.get(v), t = Math.floor(i / 3); if (l) l.push(t); else trisAt.set(v, [t]); });
  const to = new Map<number, number>(), kept = new Set<number>();
  const normal = (t: number, swap?: readonly [number, number]) => { const [a, b, c] = [0, 1, 2].map((k) => { const v = m.indices[t * 3 + k]!; return pos(swap && v === swap[0] ? swap[1] : v); }) as [Vec3, Vec3, Vec3]; return cross(sub(b, a), sub(c, a)); };
  for (const [s, near] of ends) {
    if (near.length !== 2 || kept.has(s)) continue;
    const [p, q] = near as [number, number];
    // It goes nearly straight on there: a point of a round edge, not a corner of its own.
    if (dot(unit(sub(pos(p), pos(s))), unit(sub(pos(s), pos(q)))) < 0.8) continue;
    const corner = near.filter((c) => (ends.get(c)?.length ?? 0) > 2 && !to.has(c) && Math.hypot(...sub(pos(c), pos(s))) < width).sort((a, b) => Math.hypot(...sub(pos(a), pos(s))) - Math.hypot(...sub(pos(b), pos(s))))[0];
    if (corner === undefined) continue;
    const safe = trisAt.get(s)!.every((t) => {
      if ([0, 1, 2].some((k) => m.indices[t * 3 + k] === corner)) return true;
      const a = normal(t), b = normal(t, [s, corner]);
      return Math.hypot(...b) > 1e-12 && dot(unit(a), unit(b)) > 0.7;
    });
    if (!safe) continue;
    to.set(s, corner);
    kept.add(corner);
  }
  if (!to.size) return m;
  const indices: number[] = [], faces: number[] = [];
  for (let t = 0; t < m.indices.length / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => { const v = m.indices[t * 3 + k]!; return to.get(v) ?? v; }) as [number, number, number];
    if (a === b || b === c || c === a) continue;
    indices.push(a, b, c);
    if (m.faces) faces.push(m.faces[t]!);
  }
  return compact({ positions: m.positions, indices, ...(m.faces ? { faces } : {}) });
}
