/**
 * Scene's Edit Mode (Tab, as Blender's): the corners and faces of one mesh, changed one by one. A shape made from a few
 * numbers (a cube, a sphere) becomes a mesh when it is first edited. Faces are the flat pieces a person sees: the
 * triangles that meet edge to edge in one plane count as one face, so a cube has six.
 */
import { geometryOf, matrixOf, type Geometry, type SceneObject, type Vec3 } from './scene-format';

/**
 * `faces`, when there, says which face each triangle belongs to (an inset's ring is flat with the face it came from but
 * is faces of its own); without it, triangles meeting edge to edge in one plane are one face.
 */
export interface MeshData { positions: number[]; indices: number[]; faces?: number[] }

/** Corners at the same place made one, so faces share them and move together. */
export function weld(positions: ArrayLike<number>, indices: ArrayLike<number>, tolerance = 1e-5, faces?: readonly number[]): MeshData {
  const key = (i: number) => `${Math.round(positions[i * 3]! / tolerance)},${Math.round(positions[i * 3 + 1]! / tolerance)},${Math.round(positions[i * 3 + 2]! / tolerance)}`;
  const seen = new Map<string, number>();
  const remap: number[] = [];
  const out: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const k = key(i);
    let j = seen.get(k);
    if (j === undefined) { j = out.length / 3; seen.set(k, j); out.push(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!); }
    remap.push(j);
  }
  const tris: number[] = [], kept: number[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = remap[indices[t]!]!, b = remap[indices[t + 1]!]!, c = remap[indices[t + 2]!]!;
    if (a !== b && b !== c && a !== c) { tris.push(a, b, c); if (faces) kept.push(faces[t / 3] ?? 0); }
  }
  return faces && faces.length * 3 === indices.length ? { positions: out, indices: tris, faces: kept } : { positions: out, indices: tris };
}

/** The object as a mesh to edit: a shape's corners welded, keeping its place, turn, scale and material. */
export function toEditable(o: SceneObject, geometry: (o: SceneObject) => Geometry | null = geometryOf): SceneObject | null {
  if (o.kind === 'light' || o.kind === 'camera') return null;
  if (o.kind === 'mesh' && o.mesh) return o;
  const g = geometry(o);
  if (!g) return null;
  const mesh = weld(g.positions, g.indices);
  return { ...o, kind: 'mesh', mesh: { positions: mesh.positions.map((v) => Math.round(v * 1e6) / 1e6), indices: mesh.indices } };
}

const P = (m: MeshData, i: number): Vec3 => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Each triangle's normal, from its winding. */
export function triangleNormals(m: MeshData): Vec3[] {
  const out: Vec3[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const a = P(m, m.indices[t]!), b = P(m, m.indices[t + 1]!), c = P(m, m.indices[t + 2]!);
    out.push(unit(cross(sub(b, a), sub(c, a))));
  }
  return out;
}

const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

/** Which face each triangle belongs to: triangles sharing an edge and lying in one plane make one face. */
export function facesOf(m: MeshData): number[] {
  if (m.faces && m.faces.length * 3 === m.indices.length) {
    const ids = new Map<number, number>();
    return m.faces.map((f) => { if (!ids.has(f)) ids.set(f, ids.size); return ids.get(f)!; });
  }
  const normals = triangleNormals(m);
  const count = normals.length;
  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const byEdge = new Map<string, number[]>();
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!];
    for (const [x, y] of [[a, b], [b, c], [c, a]] as const) { const k = edgeKey(x, y); const l = byEdge.get(k); if (l) l.push(t); else byEdge.set(k, [t]); }
  }
  for (const tris of byEdge.values()) {
    if (tris.length !== 2) continue;
    const [s, u] = tris as [number, number];
    const ns = normals[s]!, nu = normals[u]!;
    if (ns[0] * nu[0] + ns[1] * nu[1] + ns[2] * nu[2] > 0.9999) parent[find(s)] = find(u);
  }
  const ids = new Map<number, number>();
  return Array.from({ length: count }, (_, t) => { const r = find(t); if (!ids.has(r)) ids.set(r, ids.size); return ids.get(r)!; });
}

/** The edges a person sees: between faces, and round holes (not the lines that split a face into triangles). */
export function visibleEdges(m: MeshData, faces: readonly number[] = facesOf(m)): [number, number][] {
  const byEdge = new Map<string, { a: number; b: number; faces: number[] }>();
  for (let t = 0; t < faces.length; t++) {
    const [a, b, c] = [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!];
    for (const [x, y] of [[a, b], [b, c], [c, a]] as const) {
      const k = edgeKey(x, y);
      const e = byEdge.get(k);
      if (e) e.faces.push(faces[t]!); else byEdge.set(k, { a: x, b: y, faces: [faces[t]!] });
    }
  }
  return [...byEdge.values()].filter((e) => e.faces.length !== 2 || e.faces[0] !== e.faces[1]).map((e) => [e.a, e.b]);
}

/** The corners of the chosen faces. */
export function cornersOfFaces(m: MeshData, faces: readonly number[], chosen: ReadonlySet<number>): Set<number> {
  const out = new Set<number>();
  faces.forEach((f, t) => { if (chosen.has(f)) for (let k = 0; k < 3; k++) out.add(m.indices[t * 3 + k]!); });
  return out;
}

/**
 * Extrude: the chosen triangles lifted away on new corners, with walls joining them to where they were. Returns the
 * new mesh, the new corners (to move) and the way the region faces on average (to move them along).
 */
export function extrude(m: MeshData, tris: ReadonlySet<number>): { mesh: MeshData; moved: Set<number>; normal: Vec3 } {
  const positions = [...m.positions], indices = [...m.indices];
  const normals = triangleNormals(m);
  // With faces of its own, each new wall is a face too.
  const faces = m.faces && m.faces.length * 3 === m.indices.length ? [...m.faces] : null;
  let nextFace = faces ? Math.max(-1, ...faces) + 1 : 0;
  // Edges used once inside the chosen region are its border, kept in the winding of their triangle.
  const count = new Map<string, number>();
  for (const t of tris) for (let k = 0; k < 3; k++) { const key = edgeKey(m.indices[t * 3 + k]!, m.indices[t * 3 + ((k + 1) % 3)]!); count.set(key, (count.get(key) ?? 0) + 1); }
  const copy = new Map<number, number>();
  const fresh = (v: number) => { let n = copy.get(v); if (n === undefined) { n = positions.length / 3; positions.push(...P(m, v)); copy.set(v, n); } return n; };
  const normal: Vec3 = [0, 0, 0];
  for (const t of tris) {
    const n = normals[t]!;
    normal[0] += n[0]; normal[1] += n[1]; normal[2] += n[2];
    for (let k = 0; k < 3; k++) {
      const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!;
      if (count.get(edgeKey(a, b)) === 1) {
        // A wall from the old edge to the new one, facing out as the triangle's edge runs a → b.
        const a2 = fresh(a), b2 = fresh(b);
        indices.push(a, b, b2, a, b2, a2);
        if (faces) { faces.push(nextFace, nextFace); nextFace += 1; }
      }
    }
    for (let k = 0; k < 3; k++) indices[t * 3 + k] = fresh(m.indices[t * 3 + k]!);
  }
  return { mesh: faces ? { positions, indices, faces } : { positions, indices }, moved: new Set(copy.values()), normal: unit(normal) };
}

/**
 * Inset (Blender's I): the chosen faces' border copied, the faces drawn in onto the copy and a flat ring of new faces
 * joining it to where they were. The new border corners start where the old ones are; `ways` says, for each, which
 * way and how far it goes for each metre of the ring's width (further at sharp corners, so the ring keeps its width).
 */
export function inset(m: MeshData, tris: ReadonlySet<number>): { mesh: MeshData; inner: number[]; ways: Vec3[] } {
  const positions = [...m.positions], indices = [...m.indices];
  // The ring is flat with the faces it comes from, so the faces are kept with the mesh from now on.
  const faces = [...facesOf(m)];
  let nextFace = Math.max(-1, ...faces) + 1;
  const normals = triangleNormals(m);
  const count = new Map<string, number>();
  for (const t of tris) for (let k = 0; k < 3; k++) { const key = edgeKey(m.indices[t * 3 + k]!, m.indices[t * 3 + ((k + 1) % 3)]!); count.set(key, (count.get(key) ?? 0) + 1); }
  const next = new Map<number, number>(), prev = new Map<number, number>();
  const around = new Map<number, Vec3>();
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!;
    const n = normals[t]!, s0 = around.get(a) ?? [0, 0, 0];
    around.set(a, [s0[0] + n[0], s0[1] + n[1], s0[2] + n[2]]);
    if (count.get(edgeKey(a, b)) === 1) { if (!next.has(a)) next.set(a, b); if (!prev.has(b)) prev.set(b, a); }
  }
  const copy = new Map<number, number>();
  const fresh = (v: number) => { let n = copy.get(v); if (n === undefined) { n = positions.length / 3; positions.push(...P(m, v)); copy.set(v, n); } return n; };
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!;
      if (count.get(edgeKey(a, b)) === 1) { indices.push(a, b, fresh(b), a, fresh(b), fresh(a)); faces.push(nextFace, nextFace); nextFace += 1; }
    }
    for (let k = 0; k < 3; k++) { const v = m.indices[t * 3 + k]!; if (next.has(v)) indices[t * 3 + k] = fresh(v); }
  }
  const inner: number[] = [], ways: Vec3[] = [];
  for (const [v, c] of copy) {
    const p = prev.get(v), n = next.get(v);
    const N = unit(around.get(v) ?? [0, 0, 1]);
    if (p === undefined || n === undefined) { inner.push(c); ways.push([0, 0, 0]); continue; }
    const in1 = cross(N, unit(sub(P(m, v), P(m, p)))), in2 = cross(N, unit(sub(P(m, n), P(m, v))));
    const k = 1 / Math.max(0.1, 1 + in1[0] * in2[0] + in1[1] * in2[1] + in1[2] * in2[2]);
    inner.push(c);
    ways.push([(in1[0] + in2[0]) * k, (in1[1] + in2[1]) * k, (in1[2] + in2[2]) * k]);
  }
  return { mesh: { positions, indices, faces }, inner, ways };
}

/** The mesh without the chosen triangles, and without corners nothing uses any more. */
export function deleteTriangles(m: MeshData, tris: ReadonlySet<number>): MeshData {
  const keep: number[] = [], keptFaces: number[] = [];
  const faces = m.faces && m.faces.length * 3 === m.indices.length ? m.faces : null;
  for (let t = 0; t + 2 < m.indices.length; t += 3) if (!tris.has(t / 3)) { keep.push(m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!); if (faces) keptFaces.push(faces[t / 3]!); }
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const indices = keep.map((i) => { let j = remap.get(i); if (j === undefined) { j = positions.length / 3; remap.set(i, j); positions.push(...P(m, i)); } return j; });
  return faces ? { positions, indices, faces: keptFaces } : { positions, indices };
}

/** A 4 × 4 column-major matrix's inverse, for a place, turn and scale (no shear). */
export function invertAffine(m: Float32Array | number[]): number[] {
  // The 3 × 3 part, row by row (the matrix is stored a column at a time).
  const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[4]!, m[8]!, m[1]!, m[5]!, m[9]!, m[2]!, m[6]!, m[10]!];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-12;
  // The inverse, row by row: the cofactors, transposed, over the determinant.
  const r = [
    A / det, (c * h - b * i) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, (c * d - a * f) / det,
    C / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ];
  const t = [m[12]!, m[13]!, m[14]!];
  const tx = -(r[0]! * t[0]! + r[1]! * t[1]! + r[2]! * t[2]!), ty = -(r[3]! * t[0]! + r[4]! * t[1]! + r[5]! * t[2]!), tz = -(r[6]! * t[0]! + r[7]! * t[1]! + r[8]! * t[2]!);
  return [r[0]!, r[3]!, r[6]!, 0, r[1]!, r[4]!, r[7]!, 0, r[2]!, r[5]!, r[8]!, 0, tx, ty, tz, 1];
}

/** The mesh's corners in the world. */
export function worldCorners(o: SceneObject): Vec3[] {
  if (!o.mesh) return [];
  const m = matrixOf(o);
  const out: Vec3[] = [];
  for (let i = 0; i < o.mesh.positions.length; i += 3) {
    const [x, y, z] = [o.mesh.positions[i]!, o.mesh.positions[i + 1]!, o.mesh.positions[i + 2]!];
    out.push([m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!]);
  }
  return out;
}

/** Corners moved in the world by `move`, written back into the mesh's own space. */
export function moveCorners(o: SceneObject, corners: ReadonlySet<number>, move: (p: Vec3, corner: number) => Vec3): SceneObject {
  if (!o.mesh) return o;
  const world = worldCorners(o);
  const inv = invertAffine(matrixOf(o));
  const positions = [...o.mesh.positions];
  for (const i of corners) {
    const p = move(world[i]!, i);
    positions[i * 3] = Math.round((inv[0]! * p[0] + inv[4]! * p[1] + inv[8]! * p[2] + inv[12]!) * 1e6) / 1e6;
    positions[i * 3 + 1] = Math.round((inv[1]! * p[0] + inv[5]! * p[1] + inv[9]! * p[2] + inv[13]!) * 1e6) / 1e6;
    positions[i * 3 + 2] = Math.round((inv[2]! * p[0] + inv[6]! * p[1] + inv[10]! * p[2] + inv[14]!) * 1e6) / 1e6;
  }
  return { ...o, mesh: { ...o.mesh, positions } };
}

// ---- Choosing: corners, edges and faces. What is chosen is kept as corners, as Blender keeps it. ----

export type EditMode = 'corner' | 'edge' | 'face';
export const EDIT_MODES: { id: EditMode; label: string; key: string }[] = [
  { id: 'corner', label: 'Corners', key: '1' }, { id: 'edge', label: 'Edges', key: '2' }, { id: 'face', label: 'Faces', key: '3' },
];

/** What Edit Mode needs to know of a mesh's shape: its faces, their corners and the edges between them. */
export interface Topology { faces: number[]; faceCorners: number[][]; edges: [number, number][] }

export function topologyOf(m: MeshData): Topology {
  const faces = facesOf(m);
  const count = faces.reduce((n, f) => Math.max(n, f + 1), 0);
  const sets = Array.from({ length: count }, () => new Set<number>());
  faces.forEach((f, t) => { for (let k = 0; k < 3; k++) sets[f]!.add(m.indices[t * 3 + k]!); });
  return { faces, faceCorners: sets.map((s) => [...s]), edges: visibleEdges(m, faces) };
}

/** Faces whose corners are all chosen. */
export function chosenFaces(topo: Topology, picked: ReadonlySet<number>): number[] {
  const out: number[] = [];
  topo.faceCorners.forEach((cs, f) => { if (cs.length && cs.every((c) => picked.has(c))) out.push(f); });
  return out;
}

/** Edges whose two ends are both chosen. */
export function chosenEdges(topo: Topology, picked: ReadonlySet<number>): [number, number][] {
  return topo.edges.filter(([a, b]) => picked.has(a) && picked.has(b));
}

/** The triangles of some faces. */
export function trianglesOfFaces(topo: Topology, faces: Iterable<number>): Set<number> {
  const want = new Set(faces);
  const out = new Set<number>();
  topo.faces.forEach((f, t) => { if (want.has(f)) out.add(t); });
  return out;
}

/**
 * The corners chosen after a click on corner, edge or face `hit` (or on nothing, `null`). Without `add` the click
 * chooses only what it hit; with it, it adds what it hit, or takes it away if it was already chosen.
 */
export function pickAfter(topo: Topology, picked: ReadonlySet<number>, mode: EditMode, hit: number | null, add: boolean): Set<number> {
  if (hit === null) return add ? new Set(picked) : new Set();
  const own = mode === 'corner' ? [hit] : mode === 'edge' ? [...(topo.edges[hit] ?? [])] : [...(topo.faceCorners[hit] ?? [])];
  if (!add) return new Set(own);
  if (mode === 'corner') { const out = new Set(picked); if (out.has(hit)) out.delete(hit); else out.add(hit); return out; }
  const isChosen = own.every((c) => picked.has(c));
  if (!isChosen) return new Set([...picked, ...own]);
  // Taken away: what stays is what the other chosen edges or faces still hold.
  if (mode === 'edge') return new Set(chosenEdges(topo, picked).filter((_, i, all) => all[i] !== topo.edges[hit]).flat());
  return new Set(chosenFaces(topo, picked).filter((f) => f !== hit).flatMap((f) => topo.faceCorners[f]!));
}

/** The triangles Delete takes away: whole faces in Faces, any triangle on a chosen edge or corner otherwise. */
export function trianglesToDelete(m: MeshData, topo: Topology, picked: ReadonlySet<number>, mode: EditMode): Set<number> {
  if (mode === 'face') return trianglesOfFaces(topo, chosenFaces(topo, picked));
  const out = new Set<number>();
  for (let t = 0; t * 3 + 2 < m.indices.length; t++) {
    const c = [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!];
    const hit = mode === 'corner' ? c.some((x) => picked.has(x)) : [[0, 1], [1, 2], [2, 0]].some(([i, j]) => picked.has(c[i!]!) && picked.has(c[j!]!));
    if (hit) out.add(t);
  }
  return out;
}

/** The chosen corners made one, at their middle (M, Merge at centre). */
export function mergeCorners(o: SceneObject, picked: ReadonlySet<number>): SceneObject {
  if (!o.mesh || picked.size < 2) return o;
  const world = worldCorners(o);
  const mid = middleOf([...picked].map((i) => world[i]!));
  const moved = moveCorners(o, picked, () => mid);
  return { ...moved, mesh: weld(moved.mesh!.positions, moved.mesh!.indices, 1e-5, moved.mesh!.faces) };
}

export function middleOf(points: readonly Vec3[]): Vec3 {
  const s: Vec3 = [0, 0, 0];
  for (const p of points) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
  const n = points.length || 1;
  return [s[0] / n, s[1] / n, s[2] / n];
}

/** A way in the object's own space, turned into the world's (by the inverse transpose, so scale keeps it square). */
export function wayToWorld(o: SceneObject, n: Vec3): Vec3 {
  const inv = invertAffine(matrixOf(o));
  // The transpose of the inverse's 3 × 3 part, applied to n.
  return unit([inv[0]! * n[0] + inv[1]! * n[1] + inv[2]! * n[2], inv[4]! * n[0] + inv[5]! * n[1] + inv[6]! * n[2], inv[8]! * n[0] + inv[9]! * n[1] + inv[10]! * n[2]]);
}

/** The nearest triangle a ray meets (either side), and how far along it. */
export function hitTriangles(world: readonly Vec3[], indices: ArrayLike<number>, ray: { o: Vec3; d: Vec3 }): { t: number; tri: number } | null {
  let best: { t: number; tri: number } | null = null;
  for (let k = 0; k + 2 < indices.length; k += 3) {
    const a = world[indices[k]!]!, b = world[indices[k + 1]!]!, c = world[indices[k + 2]!]!;
    const e1 = sub(b, a), e2 = sub(c, a);
    const p = cross(ray.d, e2);
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(ray.o, a);
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = (ray.d[0] * q[0] + ray.d[1] * q[1] + ray.d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (t > 1e-6 && (!best || t < best.t)) best = { t, tri: k / 3 };
  }
  return best;
}

/** Whether a point on the mesh can be seen from `eye`: nothing of the mesh lies between them. */
export function seenFrom(world: readonly Vec3[], indices: ArrayLike<number>, eye: Vec3, p: Vec3): boolean {
  const d = sub(p, eye);
  const dist = Math.hypot(...d);
  if (dist < 1e-9) return true;
  const hit = hitTriangles(world, indices, { o: eye, d: [d[0] / dist, d[1] / dist, d[2] / dist] });
  return !hit || hit.t >= dist - Math.max(1e-5, dist * 1e-4);
}

/** Distance on the screen from a point to a segment. */
export function toSegment(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** A face's edge round it, in order along its triangles' winding; null when it is not one simple loop. */
function boundaryOf(m: MeshData, tris: readonly number[]): number[] | null {
  const directed: [number, number][] = [];
  for (const t of tris) { const [a, b, c] = [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!]; directed.push([a, b], [b, c], [c, a]); }
  const has = new Set(directed.map(([a, b]) => `${a}>${b}`));
  const next = new Map<number, number>();
  for (const [a, b] of directed) {
    if (has.has(`${b}>${a}`)) continue;
    if (next.has(a)) return null;
    next.set(a, b);
  }
  const start = next.keys().next().value;
  if (start === undefined) return null;
  const loop = [start];
  for (let at = next.get(start)!; at !== start; at = next.get(at)!) {
    if (at === undefined || loop.length > next.size) return null;
    loop.push(at);
  }
  return loop.length === next.size ? loop : null;
}

/**
 * Loop Cut (Blender's Ctrl+R): from edge a–b, the ring of four-sided faces across it, each cut in two through the
 * middle of the edges the ring crosses. The ring runs on until it comes round to where it started, or meets a face
 * that is not four-sided (that face gets the new corner on its edge, so nothing is left open). Returns the mesh, with
 * a face id for every triangle (the two halves of a face are faces of their own), and the new corners in ring order;
 * null when there is no four-sided face beside the edge.
 */
export function loopCut(m: MeshData & { uvs?: number[] }, a: number, b: number): { mesh: MeshData & { uvs?: number[] }; loop: number[] } | null {
  const faces = facesOf(m);
  const count = faces.length;
  const trisOf = new Map<number, number[]>();
  faces.forEach((f, t) => { const l = trisOf.get(f); if (l) l.push(t); else trisOf.set(f, [t]); });
  const byEdge = new Map<string, Set<number>>();
  for (let t = 0; t < count; t++) {
    const [x, y, z] = [m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!];
    for (const [p, q] of [[x, y], [y, z], [z, x]] as const) { const k = edgeKey(p, q); const s = byEdge.get(k); if (s) s.add(faces[t]!); else byEdge.set(k, new Set([faces[t]!])); }
  }
  const quads = new Map<number, number[] | null>();
  const quadOf = (f: number) => { if (!quads.has(f)) { const l = boundaryOf(m, trisOf.get(f) ?? []); quads.set(f, l && l.length === 4 ? l : null); } return quads.get(f)!; };
  /** The face across edge p–q from `from` (null: an open edge, or more than one face there). */
  const across = (p: number, q: number, from: number | null): number | null => {
    const others = [...(byEdge.get(edgeKey(p, q)) ?? [])].filter((f) => f !== from);
    return others.length === 1 ? others[0]! : null;
  };
  type Step = { face: number; quad: number[] };
  /** Walks from edge p–q into the face across it from `from`, quad by quad; `closed` when it comes back to the start. */
  const walk = (p: number, q: number, from: number | null, seen: Set<number>): { steps: Step[]; closed: boolean } => {
    const steps: Step[] = [];
    let [u, v] = [p, q];
    let prev = from;
    for (;;) {
      const f = across(u, v, prev);
      if (f === null || seen.has(f)) return { steps, closed: f !== null && seen.has(f) && edgeKey(u, v) === edgeKey(a, b) };
      const loop = quadOf(f);
      if (!loop) return { steps, closed: false };
      const i = loop.findIndex((c, k) => edgeKey(c, loop[(k + 1) % 4]!) === edgeKey(u, v));
      if (i < 0) return { steps, closed: false };
      // Turned so corners 0–1 are the edge it came in by and 2–3 the one it leaves by.
      const quad = [0, 1, 2, 3].map((k) => loop[(i + k) % 4]!);
      seen.add(f);
      steps.push({ face: f, quad });
      [u, v, prev] = [quad[2]!, quad[3]!, f];
    }
  };
  const sides = [...(byEdge.get(edgeKey(a, b)) ?? [])];
  if (!sides.some((f) => quadOf(f))) return null;
  const seen = new Set<number>();
  const first = walk(a, b, sides.length === 2 ? sides[1]! : null, seen);
  let ring = first.steps;
  if (!first.closed && sides.length === 2) {
    // Open: walk the other way too, and put that half first, turned round, so the ring runs end to end.
    const back = walk(a, b, sides[0]!, seen).steps;
    ring = [...back.reverse().map((s) => ({ face: s.face, quad: [s.quad[2]!, s.quad[3]!, s.quad[0]!, s.quad[1]!] })), ...ring];
  }
  if (!ring.length) return null;

  // A new corner in the middle of each edge the ring crosses.
  const positions = [...m.positions];
  const uvs = m.uvs && m.uvs.length * 3 === m.positions.length * 2 ? [...m.uvs] : undefined;
  const middles = new Map<string, number>();
  const loopOrder: number[] = [];
  const middle = (p: number, q: number) => {
    const k = edgeKey(p, q);
    let at = middles.get(k);
    if (at === undefined) {
      at = positions.length / 3;
      for (let d = 0; d < 3; d++) positions.push((m.positions[p * 3 + d]! + m.positions[q * 3 + d]!) / 2);
      if (uvs) for (let d = 0; d < 2; d++) uvs.push((m.uvs![p * 2 + d]! + m.uvs![q * 2 + d]!) / 2);
      middles.set(k, at);
      loopOrder.push(at);
    }
    return at;
  };
  for (const s of ring) { middle(s.quad[0]!, s.quad[1]!); middle(s.quad[2]!, s.quad[3]!); }

  const ids = [...faces];
  let fresh = faces.reduce((n, f) => Math.max(n, f + 1), 0);
  const inRing = new Set(ring.map((s) => s.face));
  const indices: number[] = [], faceOut: number[] = [];
  const tri = (x: number, y: number, z: number, f: number) => { indices.push(x, y, z); faceOut.push(f); };
  // A triangle beside the ring with a crossed edge is split at that edge's new corner, so no corner sits on an edge.
  const split = (x: number, y: number, z: number, f: number) => {
    const c = [x, y, z];
    for (let k = 0; k < 3; k++) {
      const p = c[k]!, q = c[(k + 1) % 3]!, r = c[(k + 2) % 3]!;
      const mid = middles.get(edgeKey(p, q));
      if (mid !== undefined) { split(p, mid, r, f); split(mid, q, r, f); return; }
    }
    tri(x, y, z, f);
  };
  for (let t = 0; t < count; t++) {
    if (inRing.has(faces[t]!)) continue;
    split(m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!, ids[t]!);
  }
  for (const s of ring) {
    const [p0, p1, p2, p3] = s.quad as [number, number, number, number];
    const m01 = middles.get(edgeKey(p0, p1))!, m23 = middles.get(edgeKey(p2, p3))!;
    const other = fresh++;
    // Each half keeps the face's winding: corners in the order its edge ran.
    tri(p0, m01, m23, s.face); tri(p0, m23, p3, s.face);
    tri(m01, p1, p2, other); tri(m01, p2, m23, other);
  }
  return { mesh: { positions, indices, faces: faceOut, ...(uvs ? { uvs } : {}) }, loop: loopOrder };
}
