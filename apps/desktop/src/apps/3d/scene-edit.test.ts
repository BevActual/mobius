import { describe, expect, it } from 'vitest';
import { newObject } from './scene-format';
import {
  chosenEdges, chosenFaces, deleteTriangles, extrude, hitTriangles, inset, loopCut, mergeCorners, moveCorners, pickAfter, seenFrom, toEditable, topologyOf,
  trianglesOfFaces, trianglesToDelete, wayToWorld, worldCorners,
} from './scene-edit';

const cube = () => toEditable(newObject([], 'cube'))!;

describe('Scene edit mode', () => {
  it('turns a cube into a mesh of 8 corners and 6 faces with 12 edges', () => {
    const o = cube();
    expect(o.kind).toBe('mesh');
    expect(o.mesh!.positions.length / 3).toBe(8);
    const topo = topologyOf(o.mesh!);
    expect(topo.faceCorners.length).toBe(6);
    expect(topo.faceCorners.every((c) => c.length === 4)).toBe(true);
    expect(topo.edges.length).toBe(12);
  });

  it('chooses a face, adds another, and takes the first away without losing the shared edge', () => {
    const o = cube();
    const topo = topologyOf(o.mesh!);
    const one = pickAfter(topo, new Set(), 'face', 0, false);
    expect(chosenFaces(topo, one)).toEqual([0]);
    const neighbour = topo.faceCorners.findIndex((c, f) => f !== 0 && c.filter((x) => one.has(x)).length === 2);
    const two = pickAfter(topo, one, 'face', neighbour, true);
    expect(chosenFaces(topo, two).sort()).toEqual([0, neighbour].sort());
    const back = pickAfter(topo, two, 'face', 0, true);
    expect(chosenFaces(topo, back)).toEqual([neighbour]);
    expect(chosenEdges(topo, back).length).toBe(4);
  });

  it('insets the top face: a ring of four faces round a smaller square, kept as faces of their own, then extruded', () => {
    const o = cube();
    const topo = topologyOf(o.mesh!);
    const top = topo.faceCorners.findIndex((cs) => cs.every((c) => o.mesh!.positions[c * 3 + 2] === 1));
    const { mesh, inner, ways } = inset(o.mesh!, trianglesOfFaces(topo, [top]));
    expect(inner).toHaveLength(4);
    // A square's corner goes in along its diagonal, √2 for each metre, so the ring is as wide all round.
    for (const w of ways) expect(Math.hypot(...w)).toBeCloseTo(Math.SQRT2);
    const way = new Map(inner.map((c, k) => [c, ways[k]!]));
    const drawn = moveCorners({ ...o, mesh }, new Set(inner), (p, c) => [p[0] + way.get(c)![0] * 0.25, p[1] + way.get(c)![1] * 0.25, p[2] + way.get(c)![2] * 0.25]);
    const xs = inner.map((c) => drawn.mesh!.positions[c * 3]!);
    expect(Math.max(...xs)).toBeCloseTo(0.75);
    expect(Math.min(...xs)).toBeCloseTo(-0.75);
    // Six sides become ten faces: the ring is flat with the inner square but its own four faces.
    const after = topologyOf(drawn.mesh!);
    expect(after.faceCorners.length).toBe(10);
    expect(drawn.mesh!.positions.length / 3).toBe(12);
    // The inner square, extruded, stands up on four walls of its own.
    const innerFace = after.faceCorners.findIndex((cs) => cs.length === 4 && cs.every((c) => inner.includes(c)));
    const up = extrude(drawn.mesh!, trianglesOfFaces(after, [innerFace]));
    const raised = moveCorners({ ...o, mesh: up.mesh }, up.moved, (p) => [p[0], p[1], p[2] + 0.5]);
    expect(topologyOf(raised.mesh!).faceCorners.length).toBe(14);
  });

  it('extrudes the top face up into a taller box with walls', () => {
    const o = cube();
    const topo = topologyOf(o.mesh!);
    const top = topo.faceCorners.findIndex((cs) => cs.every((c) => o.mesh!.positions[c * 3 + 2] === 1));
    const tris = trianglesOfFaces(topo, [top]);
    const { mesh, moved, normal } = extrude(o.mesh!, tris);
    expect(normal.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 1]);
    expect(moved.size).toBe(4);
    const lifted = moveCorners({ ...o, mesh }, moved, (p) => [p[0], p[1], p[2] + 1]);
    const zs = worldCorners(lifted).map((p) => p[2]);
    expect(Math.max(...zs)).toBe(2);
    // Faces are the flat pieces a person sees: the new walls lie in the old sides' planes, so it is still a box of six.
    expect(lifted.mesh!.positions.length / 3).toBe(12);
    expect(topologyOf(lifted.mesh!).faceCorners.length).toBe(6);
    // Pushed out at a slant, the walls are faces of their own.
    const slanted = moveCorners({ ...o, mesh }, moved, (p) => [p[0] * 0.5, p[1] * 0.5, p[2] + 1]);
    expect(topologyOf(slanted.mesh!).faceCorners.length).toBe(10);
  });

  it('deletes by faces, edges or corners', () => {
    const o = cube();
    const topo = topologyOf(o.mesh!);
    const face = pickAfter(topo, new Set(), 'face', 0, false);
    expect(trianglesToDelete(o.mesh!, topo, face, 'face').size).toBe(2);
    const corner = new Set([0]);
    // A cube's corner touches three faces: 3 to 6 triangles, as the faces were cut.
    const byCorner = trianglesToDelete(o.mesh!, topo, corner, 'corner').size;
    expect(byCorner).toBeGreaterThanOrEqual(3);
    const left = deleteTriangles(o.mesh!, trianglesToDelete(o.mesh!, topo, corner, 'corner'));
    expect(left.positions.length / 3).toBe(7);
  });

  it('merges chosen corners at their middle', () => {
    const o = cube();
    const topo = topologyOf(o.mesh!);
    const merged = mergeCorners(o, new Set(topo.faceCorners[0]!));
    expect(merged.mesh!.positions.length / 3).toBe(5);
  });

  it('moves corners in the world, through the object’s place, turn and scale', () => {
    const o = { ...cube(), at: [5, 0, 0] as [number, number, number], scale: [2, 2, 2] as [number, number, number], turn: [0, 0, 90] as [number, number, number] };
    const moved = moveCorners(o, new Set([0]), (p) => [p[0], p[1], p[2] + 2]);
    const before = worldCorners(o)[0]!, after = worldCorners(moved)[0]!;
    expect(after.map((v, i) => Math.round((v - before[i]!) * 1e5) / 1e5)).toEqual([0, 0, 2]);
    expect(wayToWorld({ ...o, scale: [1, 1, 4] }, [0, 0, 1]).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 1]);
  });

  it('finds the triangle a ray meets and which corners can be seen', () => {
    const o = cube();
    const world = worldCorners(o);
    const hit = hitTriangles(world, o.mesh!.indices, { o: [0, 0, 5], d: [0, 0, -1] });
    expect(hit?.t).toBeCloseTo(4);
    const top = world.findIndex((p) => p[0] === 1 && p[1] === 1 && p[2] === 1);
    const bottom = world.findIndex((p) => p[0] === -1 && p[1] === -1 && p[2] === -1);
    expect(seenFrom(world, o.mesh!.indices, [4, 4, 4], world[top]!)).toBe(true);
    expect(seenFrom(world, o.mesh!.indices, [4, 4, 4], world[bottom]!)).toBe(false);
  });
});

/** The mesh's volume (closed, wound outward): the sum of each triangle's signed tetrahedron from the origin. */
function volume(m: { positions: number[]; indices: number[] }): number {
  let v = 0;
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k]! * 3).map((i) => [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!]) as [number[], number[], number[]];
    v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  return v;
}

describe('loop cut', () => {
  it('cuts a ring round a cube through the middle of the edges it crosses: 4 new corners, 10 faces, still closed', () => {
    const o = cube();
    const m = o.mesh!;
    const before = volume(m);
    const topo = topologyOf(m);
    // An upright edge: the ring runs round the four sides, so the cut goes round level, halfway up.
    const upright = topo.edges.find(([p, q]) => m.positions[p * 3]! === m.positions[q * 3]! && m.positions[p * 3 + 1]! === m.positions[q * 3 + 1]!)!;
    const cut = loopCut(m, upright[0], upright[1])!;
    expect(cut.loop).toHaveLength(4);
    const zs = cut.loop.map((c) => cut.mesh.positions[c * 3 + 2]!);
    const mid = (Math.min(...m.positions.filter((_, i) => i % 3 === 2)) + Math.max(...m.positions.filter((_, i) => i % 3 === 2))) / 2;
    expect(zs.every((z) => Math.abs(z - mid) < 1e-9)).toBe(true);
    const after = topologyOf(cut.mesh);
    expect(after.faceCorners).toHaveLength(10);
    expect(after.edges).toHaveLength(20);
    expect(Math.abs(volume(cut.mesh) - before)).toBeLessThan(1e-9);
    expect(cut.mesh.faces).toHaveLength(cut.mesh.indices.length / 3);
  });

  it('crosses a ring already cut the other way: each of its quads is cut again', () => {
    const o = cube();
    const m = o.mesh!;
    const topo = topologyOf(m);
    const upright = topo.edges.find(([p, q]) => m.positions[p * 3]! === m.positions[q * 3]! && m.positions[p * 3 + 1]! === m.positions[q * 3 + 1]!)!;
    const once = loopCut(m, upright[0], upright[1])!.mesh;
    // An edge along x on the top: the ring runs top, side, bottom, side, crossing the first cut on two sides.
    const t2 = topologyOf(once);
    const zTop = Math.max(...once.positions.filter((_, i) => i % 3 === 2));
    const alongX = t2.edges.find(([p, q]) => once.positions[p * 3 + 2] === zTop && once.positions[q * 3 + 2] === zTop && once.positions[p * 3 + 1] === once.positions[q * 3 + 1])!;
    const twice = loopCut(once, alongX[0], alongX[1])!;
    expect(twice.loop).toHaveLength(6);
    expect(topologyOf(twice.mesh).faceCorners).toHaveLength(16);
    expect(Math.abs(volume(twice.mesh) - volume(m))).toBeLessThan(1e-9);
  });

  it('stops at a face that is not four-sided, putting the new corner on its edge; keeps picture places', () => {
    const o = cube();
    const m = o.mesh!;
    // A cube without its top: the ring round the sides is still closed; one from the bottom runs up a side and stops.
    const topo = topologyOf(m);
    const zTop = Math.max(...m.positions.filter((_, i) => i % 3 === 2));
    const top = topo.faceCorners.findIndex((cs) => cs.every((c) => m.positions[c * 3 + 2] === zTop));
    const open = deleteTriangles(m, trianglesOfFaces(topo, [top]));
    const t2 = topologyOf(open);
    const bottomX = t2.edges.find(([p, q]) => open.positions[p * 3 + 2] !== zTop && open.positions[q * 3 + 2] !== zTop && open.positions[p * 3 + 2] === open.positions[q * 3 + 2] && open.positions[p * 3 + 1] === open.positions[q * 3 + 1])!;
    const uvs = open.positions.flatMap((_, i) => (i % 3 === 0 ? [0.5, 0.5] : [])).slice(0, (open.positions.length / 3) * 2);
    const cut = loopCut({ ...open, uvs }, bottomX[0], bottomX[1])!;
    // Up one side, across the bottom and up the other: three faces, four crossed edges (two on the open rim).
    expect(cut.loop).toHaveLength(4);
    expect(cut.mesh.uvs).toHaveLength((cut.mesh.positions.length / 3) * 2);
    expect(loopCut(open, 99, 100)).toBeNull();
  });
});
