import { describe, expect, it } from 'vitest';
import { newObject } from './scene-format';
import {
  chosenEdges, chosenFaces, deleteTriangles, extrude, hitTriangles, inset, mergeCorners, moveCorners, pickAfter, seenFrom, toEditable, topologyOf,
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
