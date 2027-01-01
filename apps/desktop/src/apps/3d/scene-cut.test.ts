import { describe, expect, it } from 'vitest';
import { geometryOf, type SceneObject, type Vec3 } from './scene-format';
import { deleteTriangles, topologyOf, trianglesOfFaces, weld, type MeshData } from './scene-edit';
import { dissolve, edgeLoop, fill, grown, knife, linked, parted, quarter, softly } from './scene-cut';
import { array } from './scene-modifiers';

const mesh = (kind: SceneObject['kind']): MeshData => { const g = geometryOf({ id: 'o', name: 'O', kind, at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] })!; return weld(g.positions, g.indices); };
const world = (m: MeshData) => Array.from({ length: m.positions.length / 3 }, (_, i): Vec3 => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!]);
const volume = (m: MeshData) => { let v = 0; const p = m.positions; for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [m.indices[t]! * 3, m.indices[t + 1]! * 3, m.indices[t + 2]! * 3]; v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!); } return v / 6; };
const torn = (m: MeshData) => { const seen = new Map<string, number>(); for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const e = `${m.indices[t + k]}>${m.indices[t + ((k + 1) % 3)]}`; seen.set(e, (seen.get(e) ?? 0) + 1); } let bad = 0; for (const [k, n] of seen) { const [a, b] = k.split('>'); if (n !== 1 || seen.get(`${b}>${a}`) !== 1) bad++; } return bad; };
const count = (m: MeshData) => topologyOf(m).faceCorners.length;
const faceAt = (m: MeshData, axis: number, v: number) => topologyOf(m).faceCorners.findIndex((f) => f.every((c) => Math.abs(m.positions[c * 3 + axis]! - v) < 1e-6));

describe('Edit mode', () => {
  const box = mesh('cube');
  it('cuts with a knife right through, or only the faces seen', () => {
    const all = knife(box, world(box), { way: [1, 0, 0], at: 0.2 }, () => true)!;
    expect(count(all.mesh)).toBe(10); expect(torn(all.mesh)).toBe(0); expect(volume(all.mesh)).toBeCloseTo(8, 6); expect(all.made.length).toBeGreaterThanOrEqual(4);
    const top = knife(box, world(box), { way: [1, 0, 0], at: 0.2 }, (p) => p[2] > 0.99)!;
    expect(count(top.mesh)).toBe(7); expect(torn(top.mesh)).toBe(0);
    // From corner to corner; and a line that stops inside a face cuts nothing.
    const across = knife(box, world(box), { way: [Math.SQRT1_2, -Math.SQRT1_2, 0], at: 0 }, (p) => p[2] > 0.99)!;
    expect(count(across.mesh)).toBe(7); expect(torn(across.mesh)).toBe(0); expect(across.mesh.positions.length).toBeLessThanOrEqual(box.positions.length + 3);
    expect(knife(box, world(box), { way: [1, 0, 0], at: 0.2 }, (p) => p[2] > 0.99 && p[1] > 0)).toBeNull();
  });
  it('chooses a whole loop, more, less and what hangs together', () => {
    const cut = knife(box, world(box), { way: [0, 0, 1], at: 0 }, () => true)!.mesh, topo = topologyOf(cut), edge = topo.edges.findIndex(([a, b]) => cut.positions[a * 3 + 2] === 0 && cut.positions[b * 3 + 2] === 0);
    expect(edgeLoop(cut, topo, edge).map((c) => cut.positions[c * 3 + 2])).toEqual([0, 0, 0, 0]);
    const loop = new Set(edgeLoop(cut, topo, edge)); expect(grown(topo, loop, true)).toHaveLength(12); expect(grown(topo, new Set(grown(topo, loop, true)), false)).toHaveLength(12);
    const two = array(box, 2, [2, 0, 0]); expect(linked(two, [0])).toHaveLength(8);
    const sheet = quarter(mesh('plane'), [0]).mesh, st = topologyOf(sheet), rim = st.edges.findIndex(([a, b]) => sheet.positions[a * 3] === 1 && sheet.positions[b * 3] === 1);
    expect(edgeLoop(sheet, st, rim)).toHaveLength(8);
  });
  it('cuts faces in four and takes the cuts away again', () => {
    const q = quarter(box, [0]); expect(count(q.mesh)).toBe(9); expect(torn(q.mesh)).toBe(0); expect(volume(q.mesh)).toBeCloseTo(8, 6); expect(q.made).toHaveLength(9);
    const middle = q.mesh.positions.length / 3 - 1, gone = dissolve(q.mesh, topologyOf(q.mesh), new Set([middle]), true)!;
    expect(count(gone)).toBe(6); expect(torn(gone)).toBe(0); expect(volume(gone)).toBeCloseTo(8, 6);
    const topo = topologyOf(box), [a, b] = topo.edges[0]!; expect(count(dissolve(box, topo, new Set([a, b]), false)!)).toBe(5);
  });
  it('closes a hole, and joins two faces by a tunnel', () => {
    const topo = topologyOf(box), top = faceAt(box, 2, 1), open = deleteTriangles(box, trianglesOfFaces(topo, [top]));
    expect(torn(open)).toBeGreaterThan(0);
    const shut = fill(open, topologyOf(open), new Set(open.positions.flatMap((v, i) => (i % 3 === 2 && v === 1 ? [(i - 2) / 3] : []))))!;
    expect(shut.did).toBe('filled'); expect(torn(shut.mesh)).toBe(0); expect(volume(shut.mesh)).toBeCloseTo(8, 6);
    // Two boxes joined by a neck between the sides that face each other.
    const two = array(box, 2, [2, 0, 0]), t2 = topologyOf(two), sides = [faceAt(two, 0, 1), faceAt(two, 0, 3)], neck = fill(two, t2, new Set(sides.flatMap((f) => t2.faceCorners[f]!)))!;
    expect(neck.did).toBe('joined'); expect(torn(neck.mesh)).toBe(0); expect(volume(neck.mesh)).toBeCloseTo(8 + 8 + 8, 6); expect(count(neck.mesh)).toBe(14);
    // Loops of 4 and 32.
    const pipe = mesh('cylinder'), pt = topologyOf(pipe), n = box.positions.length / 3, both: MeshData = { positions: [...box.positions, ...pipe.positions.map((v, i) => (i % 3 === 2 ? v + 4 : v * 0.5))], indices: [...box.indices, ...pipe.indices.map((i) => i + n)], faces: [...topo.faces, ...pt.faces.map((f) => f + 6)] }, bt = topologyOf(both);
    const j = fill(both, bt, new Set([faceAt(both, 2, 1), faceAt(both, 2, 3)].flatMap((f) => bt.faceCorners[f]!)))!; expect(torn(j.mesh)).toBe(0); expect(volume(j.mesh)).toBeGreaterThan(volume(both) + 2);
    expect(fill(box, topo, new Set([0]))).toBeNull();
  });
  it('moves a soft area, less the further off, and only what hangs on it', () => {
    let sheet = mesh('plane'); for (let i = 0; i < 3; i++) sheet = quarter(sheet, topologyOf(sheet).faceCorners.keys()).mesh;
    const two = array(sheet, 2, [0, 0, 0]), w = world(two), mid = w.findIndex((p) => Math.hypot(...p) < 1e-6), s = softly(w, two, [mid], 0.6);
    expect(s.get(mid)).toBe(1);
    for (const [i, k] of s) { expect(i).toBeLessThan(two.positions.length / 6); const u = 1 - Math.hypot(...w[i]!) / 0.6; expect(k).toBeCloseTo(u * u * (3 - 2 * u), 6); }
    expect(s.size).toBe(w.slice(0, w.length / 2).filter((p) => Math.hypot(...p) < 0.6).length);
  });
  it('takes faces out into a mesh of their own', () => { const { out, rest } = parted(box, topologyOf(box), [0]); expect(out.indices).toHaveLength(6); expect(rest.indices).toHaveLength(30); expect(out.positions).toHaveLength(12); });
});
