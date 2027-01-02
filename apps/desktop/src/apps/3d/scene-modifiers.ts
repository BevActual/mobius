/**
 * 3D's modifiers (scene-format.ts `Modifier`): an object's shape worked out from its own corners and its list of
 * modifiers, top first, as Blender's modifier stack. Everything happens in the object's own space, before its place,
 * turn and scale, so a mirror goes through the object's middle along its own axes.
 */
import './scene-letters';
import './scene-line';
import { IN_METRES, MAX_MESH_CORNERS, comesLater, flatten, geometryOf, smoothNormals, type Geometry, type Modifier, type SceneObject, type Vec3 } from './scene-format';
import { facesOf, visibleEdges, weld, type MeshData } from './scene-edit';
import { bevelAt, sharpEdges, withoutSlivers } from './scene-bevel';
import { bend, bumps, even, fewer, rounded, smoothed, taper, twist, wire } from './scene-reshape';
import { combine, whileMaking } from './scene-solids';
import { laid } from './scene-lay';

/** Faces of any number of corners, counter-clockwise from outside: what subdivision works on. */
export interface PolyMesh { positions: number[]; faces: number[][] }

/** Most triangles a modifier may make; past it, subdivision stops at the level it reached. */
export const MAX_TRIANGLES = 600_000;
/** Corners closer than this to a mirror's plane are put on it, so the halves join. */
const MERGE_DISTANCE = 0.001;

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];

/** The modifiers that are on. */
export function activeModifiers(o: Pick<SceneObject, 'modifiers'>): Modifier[] {
  return (o.modifiers ?? []).filter((m) => m.on !== false);
}

/** The edges used by one triangle only (the rim of an open surface), each as its triangle goes round. */
function openEdges(m: MeshData): [number, number][] {
  const seen = new Map<string, number>();
  for (let t = 0; t + 2 < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const out: [number, number][] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!;
    if (seen.get(a < b ? `${a},${b}` : `${b},${a}`) === 1) out.push([a, b]);
  }
  return out;
}

/** The mesh and a copy of it across each chosen axis; with `merge`, corners on the plane are shared by both halves. */
export function mirror(m: MeshData, axes: readonly boolean[], merge: boolean): MeshData {
  let cur = m;
  for (let axis = 0; axis < 3; axis++) {
    if (!axes[axis]) continue;
    const positions = [...cur.positions];
    if (merge) for (let i = axis; i < positions.length; i += 3) if (Math.abs(positions[i]!) < MERGE_DISTANCE) positions[i] = 0;
    const n = positions.length / 3;
    const copy = [...positions];
    for (let i = axis; i < copy.length; i += 3) copy[i] = -copy[i]! + 0;
    const indices = [...cur.indices];
    // Turned inside out by the mirror, so each copied triangle goes round the other way.
    for (let t = 0; t + 2 < cur.indices.length; t += 3) indices.push(cur.indices[t]! + n, cur.indices[t + 2]! + n, cur.indices[t + 1]! + n);
    cur = { positions: [...positions, ...copy], indices };
    if (merge) cur = weld(cur.positions, cur.indices, 1e-6);
  }
  return cur;
}

/** How big the mesh is along x, y and z. */
export function sizeOf(m: MeshData): Vec3 {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k]!, m.positions[i]!); hi[k] = Math.max(hi[k]!, m.positions[i]!); }
  return lo[0] === Infinity ? [0, 0, 0] : [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}

/** `count` copies in a row, each `offset` of the mesh's own size on from the one before (Blender's relative offset). */
export function array(m: MeshData, count: number, offset: Vec3, ring = 0): MeshData {
  const size = sizeOf(m);
  const step: Vec3 = [offset[0] * size[0], offset[1] * size[1], offset[2] * size[2]];
  const n = m.positions.length / 3;
  const copies = Math.max(1, Math.min(Math.floor(count), Math.floor(MAX_TRIANGLES / Math.max(1, m.indices.length / 3))));
  const positions: number[] = [], indices: number[] = [];
  for (let c = 0; c < copies; c++) {
    if (ring > 0) {
      // Round the middle, `ring` ahead of the first one, each copy facing it as the first does.
      const a = (2 * Math.PI * c) / copies, cos = Math.cos(a), sin = Math.sin(a);
      for (let i = 0; i < m.positions.length; i += 3) { const x = m.positions[i]!, y = m.positions[i + 1]! - ring; positions.push(x * cos - y * sin, x * sin + y * cos + ring, m.positions[i + 2]!); }
    } else for (let i = 0; i < m.positions.length; i++) positions.push(m.positions[i]! + step[i % 3]! * c);
    for (const v of m.indices) indices.push(v + n * c);
  }
  return { positions, indices };
}

/**
 * Thickness, as Blender's Solidify with its offset of -1: a second skin `thickness` inside the first (along the corners'
 * normals), facing the other way, joined to it round any open rim.
 */
export function solidify(m: MeshData, thickness: number): MeshData {
  const n = m.positions.length / 3;
  const normals = smoothNormals(m.positions, m.indices);
  const positions = [...m.positions];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions.push(m.positions[i * 3 + k]! - normals[i * 3 + k]! * thickness);
  const indices = [...m.indices];
  for (let t = 0; t + 2 < m.indices.length; t += 3) indices.push(m.indices[t]! + n, m.indices[t + 2]! + n, m.indices[t + 1]! + n);
  // The rim: each open edge a→b of the outside becomes a wall b, a, a′, b′.
  for (const [a, b] of openEdges(m)) indices.push(b, a, a + n, b, a + n, b + n);
  return thickness < 0 ? { positions, indices: flipAll(indices) } : { positions, indices };
}

function flipAll(indices: number[]): number[] {
  const out = [...indices];
  for (let t = 0; t + 2 < out.length; t += 3) [out[t + 1], out[t + 2]] = [out[t + 2]!, out[t + 1]!];
  return out;
}

/**
 * Triangles back into the faces a person made: a flat piece with no corner inside it (or only the middle of a fan)
 * becomes one face (a cube's square sides, a cylinder's round ends); any other flat piece pairs its triangles into four-sided faces across their
 * longest edges, as a grid of squares was cut.
 */
export function toPolys(m: MeshData): PolyMesh {
  const region = facesOf(m);
  const groups = new Map<number, number[]>();
  region.forEach((r, t) => { const g = groups.get(r); if (g) g.push(t); else groups.set(r, [t]); });
  const faces: number[][] = [];
  const tri = (t: number) => [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!];
  for (const tris of groups.values()) {
    if (tris.length === 1) { faces.push(tri(tris[0]!)); continue; }
    const loop = outline(tris.map(tri));
    if (loop) { faces.push(loop); continue; }
    faces.push(...pairUp(m, tris.map(tri)));
  }
  return { positions: [...m.positions], faces };
}

/** The one loop round these triangles, when every corner of theirs is on it; else null. */
function outline(tris: number[][]): number[] | null {
  const directed = new Set<string>();
  for (const [a, b, c] of tris) for (const [x, y] of [[a, b], [b, c], [c, a]]) directed.add(`${x},${y}`);
  const next = new Map<number, number>();
  let rim = 0;
  for (const [a, b, c] of tris) for (const [x, y] of [[a, b], [b, c], [c, a]] as [number, number][]) {
    if (directed.has(`${y},${x}`)) continue;
    if (next.has(x)) return null;
    next.set(x, y); rim++;
  }
  if (rim < 3) return null;
  const start = next.keys().next().value as number;
  const loop = [start];
  for (let v = next.get(start)!; v !== start; v = next.get(v)!) { if (v === undefined || loop.length > rim) return null; loop.push(v); }
  if (loop.length !== rim) return null;
  const corners = new Set(tris.flat());
  if (corners.size === loop.length) return loop;
  // A fan round one middle corner (a cylinder's ends): one round face, as Blender's.
  const onLoop = new Set(loop);
  const middle = [...corners].filter((c) => !onLoop.has(c));
  return middle.length === 1 && tris.every((t) => t.includes(middle[0]!)) ? loop : null;
}

/** Triangles of one flat piece joined two by two across the longest edge of both. */
function pairUp(m: MeshData, tris: number[][]): number[][] {
  const len = (a: number, b: number) => { const p = P(m.positions, a), q = P(m.positions, b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  const longest = (t: number[]) => { let best = 0; for (let k = 1; k < 3; k++) if (len(t[k]!, t[(k + 1) % 3]!) > len(t[best]!, t[(best + 1) % 3]!)) best = k; return best; };
  const byEdge = new Map<string, number>();
  const longestOf = tris.map(longest);
  tris.forEach((t, i) => { const k = longestOf[i]!; byEdge.set(`${t[k]},${t[(k + 1) % 3]}`, i); });
  const used = new Set<number>();
  const out: number[][] = [];
  tris.forEach((t, i) => {
    if (used.has(i)) return;
    const k = longestOf[i]!;
    const a = t[k]!, b = t[(k + 1) % 3]!, c = t[(k + 2) % 3]!;
    const j = byEdge.get(`${b},${a}`);
    if (j !== undefined && j !== i && !used.has(j)) {
      const u = tris[j]!;
      const d = u.find((v) => v !== a && v !== b)!;
      used.add(i); used.add(j);
      out.push([b, c, a, d]);
    } else { used.add(i); out.push([a, b, c]); }
  });
  return out;
}

/** One level of Catmull-Clark subdivision: every face cut into four-sided faces, every corner drawn in to round it. */
export function catmullClark(p: PolyMesh): PolyMesh {
  const V = p.positions.length / 3;
  const pos = (i: number) => P(p.positions, i);
  const facePts: Vec3[] = p.faces.map((f) => { const s: Vec3 = [0, 0, 0]; for (const v of f) { const q = pos(v); s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; } return [s[0] / f.length, s[1] / f.length, s[2] / f.length]; });
  const edges = new Map<string, { a: number; b: number; faces: number[]; id: number }>();
  const edgeOf = (a: number, b: number) => edges.get(a < b ? `${a},${b}` : `${b},${a}`)!;
  p.faces.forEach((f, fi) => f.forEach((a, k) => {
    const b = f[(k + 1) % f.length]!;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const e = edges.get(key);
    if (e) e.faces.push(fi); else edges.set(key, { a, b, faces: [fi], id: edges.size });
  }));
  const F = p.faces.length;
  const out = new Array<number>((V + F + edges.size) * 3).fill(0);
  const put = (i: number, q: Vec3) => { out[i * 3] = q[0]; out[i * 3 + 1] = q[1]; out[i * 3 + 2] = q[2]; };
  // Edge points: between the two ends and the two faces' middles; on a rim, the edge's middle.
  for (const e of edges.values()) {
    const a = pos(e.a), b = pos(e.b);
    let q: Vec3;
    if (e.faces.length === 2) { const f = facePts[e.faces[0]!]!, g = facePts[e.faces[1]!]!; q = [(a[0] + b[0] + f[0] + g[0]) / 4, (a[1] + b[1] + f[1] + g[1]) / 4, (a[2] + b[2] + f[2] + g[2]) / 4]; }
    else q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    put(V + F + e.id, q);
  }
  facePts.forEach((q, fi) => put(V + fi, q));
  // Corner points.
  const around = Array.from({ length: V }, () => ({ faces: [] as number[], edges: [] as { a: number; b: number; faces: number[] }[] }));
  p.faces.forEach((f, fi) => { for (const v of f) around[v]!.faces.push(fi); });
  for (const e of edges.values()) { around[e.a]!.edges.push(e); around[e.b]!.edges.push(e); }
  for (let v = 0; v < V; v++) {
    const q = pos(v), { faces, edges: es } = around[v]!;
    const rim = es.filter((e) => e.faces.length !== 2);
    let r: Vec3 = q;
    if (rim.length === 0 && es.length >= 3 && faces.length === es.length) {
      const n = faces.length;
      const fa: Vec3 = [0, 0, 0], ra: Vec3 = [0, 0, 0];
      for (const fi of faces) { const f = facePts[fi]!; fa[0] += f[0] / n; fa[1] += f[1] / n; fa[2] += f[2] / n; }
      for (const e of es) { const a = pos(e.a), b = pos(e.b); for (let k = 0; k < 3; k++) ra[k] = ra[k]! + (a[k]! + b[k]!) / 2 / n; }
      r = [(fa[0] + 2 * ra[0] + (n - 3) * q[0]) / n, (fa[1] + 2 * ra[1] + (n - 3) * q[1]) / n, (fa[2] + 2 * ra[2] + (n - 3) * q[2]) / n];
    } else if (rim.length === 2) {
      const ends = rim.map((e) => pos(e.a === v ? e.b : e.a));
      r = [0.75 * q[0] + 0.125 * (ends[0]![0] + ends[1]![0]), 0.75 * q[1] + 0.125 * (ends[0]![1] + ends[1]![1]), 0.75 * q[2] + 0.125 * (ends[0]![2] + ends[1]![2])];
    }
    put(v, r);
  }
  const faces: number[][] = [];
  p.faces.forEach((f, fi) => f.forEach((v, k) => {
    const next = f[(k + 1) % f.length]!, prev = f[(k + f.length - 1) % f.length]!;
    faces.push([v, V + F + edgeOf(v, next).id, V + fi, V + F + edgeOf(prev, v).id]);
  }));
  return { positions: out, faces };
}

/** Faces as triangles, each fanned from its first corner. */
export function triangulate(p: PolyMesh): MeshData {
  const indices: number[] = [];
  for (const f of p.faces) for (let k = 1; k + 1 < f.length; k++) indices.push(f[0]!, f[k]!, f[k + 1]!);
  return { positions: p.positions, indices };
}

/** Subdivision surface, `levels` times (stopping early rather than make more than MAX_TRIANGLES). */
export function subdivide(m: MeshData, levels: number): MeshData {
  if (levels <= 0) return m;
  let p = toPolys(m);
  for (let l = 0; l < levels; l++) {
    const quads = p.faces.reduce((s, f) => s + f.length, 0);
    if (quads * 2 > MAX_TRIANGLES) break;
    p = catmullClark(p);
  }
  return compact(triangulate(p));
}

/** Corners no triangle uses (a fan's middle, once its face is round) left out. */
export function compact(m: MeshData): MeshData {
  const map = new Map<number, number>();
  const positions: number[] = [];
  const indices = m.indices.map((v) => {
    let n = map.get(v);
    if (n === undefined) { n = positions.length / 3; map.set(v, n); positions.push(m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!); }
    return n;
  });
  return { positions, indices };
}

const stretched = (m: MeshData, by: Vec3): MeshData => ({ positions: m.positions.map((v, i) => v * by[i % 3]!), indices: m.indices });
/** The mesh after one modifier; `scale` is the object's, for those that work in metres. */
export function applyModifier(m: MeshData, mod: Modifier, scale: Vec3 = [1, 1, 1]): MeshData {
  if (IN_METRES.has(mod.type)) {
    const s = scale.map((v) => Math.abs(v) || 1e-6) as Vec3, plain = s.every((v) => v === 1), out = inMetres(plain ? m : stretched(m, s), mod);
    return plain ? out : stretched(out, s.map((v) => 1 / v) as Vec3);
  }
  switch (mod.type) {
    case 'mirror': return mirror(m, mod.axes, mod.merge);
    case 'array': return array(m, mod.count, mod.offset, mod.ring);
    case 'subdivide': return subdivide(m, mod.levels);
    case 'solidify': return mod.thickness === 0 ? m : solidify(m, mod.thickness);
    case 'combine': return combine(m, mod);
    case 'bevel': {
      if (mod.width <= 0) return m;
      const clean = withoutSlivers(m, mod.width, mod.angle);
      return bevelAt(clean, sharpEdges(clean, mod.angle), mod.width, mod.segments) ?? m;
    }
    default: return m;
  }
}
function inMetres(m: MeshData, mod: Modifier): MeshData {
  switch (mod.type) {
    case 'bend': return bend(m, mod.along, mod.angle, mod.toward);
    case 'twist': return twist(m, mod.along, mod.angle);
    case 'taper': return taper(m, mod.along, mod.end, mod.bulge);
    case 'bumps': return bumps(m, mod.height, mod.size, mod.seed);
    case 'smooth': return smoothed(m, mod.amount, mod.times);
    case 'ball': return rounded(m, mod.amount);
    case 'fewer': return fewer(m, mod.keep);
    case 'even': return even(m, mod.size);
    case 'wire': return wire(m, visibleEdges(m), mod.thick);
    default: return m;
  }
}

/** The object's own corners, welded, and then the given modifiers one after another. */
export function modifiedMesh(o: SceneObject, mods: readonly Modifier[] = activeModifiers(o)): MeshData | null {
  const g = geometryOf({ ...o, modifiers: undefined });
  if (!g) return null;
  let m = weld(g.positions, g.indices);
  for (const mod of mods) m = applyModifier(m, mod, o.scale);
  return m;
}

/** Whether a shape joined to it or cut out of it is shaded smooth. */
const hasRound = (o: Pick<SceneObject, 'modifiers'>): boolean => activeModifiers(o).some((m) => m.type === 'combine' && m.with.some((p) => p.smooth || p.kind === 'text' || p.kind === 'line' || hasRound(p)));

/** The mesh shaded smooth over edges flatter than `angle` degrees, sharp over the rest. */
export function creased(m: MeshData, angle: number): Geometry {
  const flat = flatten({ positions: new Float32Array(m.positions), normals: new Float32Array(m.positions.length), indices: new Uint32Array(m.indices) });
  if (angle <= 0) return flat;
  const least = Math.cos((angle * Math.PI) / 180), at = new Map<number, number[]>(), n = flat.normals;
  m.indices.forEach((corner, i) => { const l = at.get(corner); if (l) l.push(i); else at.set(corner, [i]); });
  // Each triangle counts by its size, so slivers a cut leaves do not bend the light.
  const size = (i: number) => { const t = Math.floor(i / 3) * 9, p = flat.positions; const u = [p[t + 3]! - p[t]!, p[t + 4]! - p[t + 1]!, p[t + 5]! - p[t + 2]!], v = [p[t + 6]! - p[t]!, p[t + 7]! - p[t + 1]!, p[t + 8]! - p[t + 2]!]; return Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!); };
  const sizes = Float32Array.from({ length: m.indices.length }, (_, i) => size(i)), normals = new Float32Array(n.length);
  for (const round of at.values()) for (const i of round) {
    let x = 0, y = 0, z = 0;
    for (const j of round) if (n[i * 3]! * n[j * 3]! + n[i * 3 + 1]! * n[j * 3 + 1]! + n[i * 3 + 2]! * n[j * 3 + 2]! >= least) { const k = sizes[j]!; x += n[j * 3]! * k; y += n[j * 3 + 1]! * k; z += n[j * 3 + 2]! * k; }
    const l = Math.hypot(x, y, z) || 1;
    normals.set([x / l, y / l, z / l], i * 3);
  }
  return { ...flat, normals };
}

/** What the window draws and glTF takes: the object's shape with its modifiers. */
export function shapeOf(o: SceneObject): Geometry | null {
  const g = bareShapeOf(o);
  return g && o.material?.made ? laid(g, o, o.material.made.metres) : g;
}
function bareShapeOf(o: SceneObject): Geometry | null {
  if (!activeModifiers(o).length && o.kind !== 'text') return geometryOf(o);
  const { made: g, waiting } = whileMaking(() => (activeModifiers(o).length ? drawn(o, modifiedMesh(o)) : geometryOf(o)));
  // While a join, a cut or letters are worked out, the shape stays as it was last seen.
  const before = lastShape.get(o.id);
  if (waiting && before) return before;
  if (comesLater(o)) { if (!waiting && g) lastShape.set(o.id, g); } else lastShape.delete(o.id);
  return g;
}
const lastShape = new Map<string, Geometry>();
function drawn(o: SceneObject, m: MeshData | null): Geometry | null {
  if (!m || !m.indices.length) return null;
  const positions = new Float32Array(m.positions);
  // Joined and cut shapes have sharp edges between round sides: those stay sharp when the rest is shaded smooth.
  if (comesLater(o)) return creased(m, o.smooth || o.kind === 'text' || hasRound(o) ? 30 : 0);
  if (o.kind === 'line' || (o.smooth && activeModifiers(o).some((x) => IN_METRES.has(x.type)))) return creased(m, 40);
  const g: Geometry = { positions, normals: smoothNormals(positions, m.indices), indices: new Uint32Array(m.indices) };
  return o.smooth ? g : flatten(g);
}

/**
 * Apply (Blender's Ctrl+A on a modifier): the modifiers down to and including number `upto` made part of the mesh, the
 * ones below it kept. Null when the result would be bigger than a mesh may be.
 */
export function applyModifiers(o: SceneObject, upto: number): SceneObject | null {
  const all = o.modifiers ?? [];
  const m = modifiedMesh(o, all.slice(0, upto + 1).filter((x) => x.on !== false));
  if (!m || m.positions.length / 3 > MAX_MESH_CORNERS || !m.indices.length) return null;
  const rest = all.slice(upto + 1);
  const out: SceneObject = { ...o, kind: 'mesh', mesh: { positions: m.positions.map((v) => Math.round(v * 1e6) / 1e6), indices: [...m.indices], ...(m.faces ? { faces: [...m.faces] } : {}) } };
  if (rest.length) out.modifiers = rest; else delete out.modifiers;
  delete out.letters;
  delete out.line;
  return out;
}
