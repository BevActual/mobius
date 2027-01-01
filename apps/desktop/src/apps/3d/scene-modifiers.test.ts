import { describe, expect, it } from 'vitest';
import { newObject, parseScene, writeScene, type SceneObject } from './scene-format';
import { applyModifiers, array, catmullClark, mirror, modifiedMesh, shapeOf, sizeOf, solidify, subdivide, toPolys } from './scene-modifiers';
import { weld, type MeshData } from './scene-edit';
import { geometryOf } from './scene-format';

const welded = (o: SceneObject): MeshData => { const g = geometryOf(o)!; return weld(g.positions, g.indices); };
const cube = () => welded(newObject([], 'cube'));
const plane = () => welded(newObject([], 'plane'));
/** Each edge used by exactly two triangles, in opposite directions: a closed, consistently wound surface. */
function closed(m: MeshData): boolean {
  const seen = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const key = `${m.indices[t + k]},${m.indices[t + ((k + 1) % 3)]}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const [key, n] of seen) { const [a, b] = key.split(','); if (n !== 1 || seen.get(`${b},${a}`) !== 1) return false; }
  return true;
}
/** Volume inside a closed mesh (positive when wound counter-clockwise from outside). */
function volume(m: MeshData): number {
  let v = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k]! * 3).map((i) => [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!]) as [number[], number[], number[]];
    v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  return v;
}

describe('Scene modifiers', () => {
  it('reads and writes modifiers, leaving out ones it does not know and clamping numbers', () => {
    const doc = parseScene(JSON.stringify({ objects: [{ id: 'a', kind: 'cube', modifiers: [{ type: 'mirror', axes: [false, true, false] }, { type: 'weld' }, { type: 'bevel', width: 0.02, segments: 40 }, { type: 'array', count: 500 }, { type: 'subdivide', levels: 9, on: false }] }, { id: 'l', kind: 'light', modifiers: [{ type: 'subdivide' }] }] }));
    const mods = doc.objects[0]!.modifiers!;
    expect(mods).toEqual([
      { type: 'mirror', axes: [false, true, false], merge: true },
      { type: 'bevel', width: 0.02, segments: 12, angle: 30 },
      { type: 'array', count: 100, offset: [1, 0, 0] },
      { type: 'subdivide', levels: 4, on: false },
    ]);
    expect(doc.objects[1]!.modifiers).toBeUndefined();
    expect(parseScene(writeScene(doc)).objects[0]!.modifiers).toEqual(mods);
  });

  it('turns a cube’s triangles back into six square faces and a cylinder’s ends into round ones', () => {
    expect(toPolys(cube()).faces.map((f) => f.length)).toEqual([4, 4, 4, 4, 4, 4]);
    const cyl = toPolys(welded(newObject([], 'cylinder')));
    expect(cyl.faces.filter((f) => f.length === 32)).toHaveLength(2);
    expect(cyl.faces.filter((f) => f.length === 4)).toHaveLength(32);
  });

  it('subdivides a cube into a closed, rounder shape that stays inside it', () => {
    const one = catmullClark(toPolys(cube()));
    expect(one.faces).toHaveLength(24);
    expect(one.positions.length / 3).toBe(8 + 6 + 12);
    const m = subdivide(cube(), 2);
    expect(m.indices.length / 3).toBe(96 * 2);
    expect(closed(m)).toBe(true);
    // A cube's corners are pulled in: Catmull-Clark's limit lies inside the cage, its face middles stay at 1.
    const size = sizeOf(m);
    expect(size[0]).toBeLessThan(2);
    expect(size[0]).toBeGreaterThan(1.5);
    expect(volume(m)).toBeGreaterThan(2);
    expect(volume(m)).toBeLessThan(8);
  });

  it('keeps the rim of an open surface while subdividing it', () => {
    const m = subdivide(plane(), 1);
    expect(m.indices.length / 3).toBe(8);
    // Rim corners move towards their rim neighbours only, so the plane stays flat.
    for (let i = 2; i < m.positions.length; i += 3) expect(Math.abs(m.positions[i]!)).toBeLessThan(1e-9);
  });

  it('mirrors a half across x, joining the halves at the middle', () => {
    // A box from x 0 to 1, open where it meets the mirror.
    const half: MeshData = { positions: [0, -1, -1, 1, -1, -1, 1, 1, -1, 0, 1, -1, 0, -1, 1, 1, -1, 1, 1, 1, 1, 0, 1, 1], indices: [
      0, 2, 1, 0, 3, 2, // bottom
      4, 5, 6, 4, 6, 7, // top
      0, 1, 5, 0, 5, 4, // front
      3, 7, 6, 3, 6, 2, // back
      1, 2, 6, 1, 6, 5, // right
    ] };
    const joined = mirror(half, [true, false, false], true);
    expect(joined.positions.length / 3).toBe(12);
    // Open where it met the mirror, the half becomes a whole closed box.
    expect(closed(joined)).toBe(true);
    expect(volume(joined)).toBeCloseTo(8);
    expect(sizeOf(joined)).toEqual([2, 2, 2]);
    const apart = mirror(half, [true, false, false], false);
    expect(apart.positions.length / 3).toBe(16);
    // The copy goes round the other way, so both halves face out: the volume adds up.
    const full = mirror({ positions: half.positions, indices: [...half.indices, 0, 4, 7, 0, 7, 3] }, [true, false, false], false);
    expect(volume(full)).toBeCloseTo(8);
  });

  it('array in a ring: each copy turned round the middle, which is straight ahead of the first', () => {
    const m = array(cube(), 4, [1.5, 0, 0], 5), n = m.positions.length / 4, first = m.positions.slice(0, n), third = m.positions.slice(2 * n, 3 * n);
    expect(first).toEqual(cube().positions);
    for (let i = 0; i < n; i += 3) { expect(third[i]).toBeCloseTo(-first[i]!); expect(third[i + 1]).toBeCloseTo(10 - first[i + 1]!); expect(third[i + 2]).toBe(first[i + 2]); }
    const kept = parseScene(JSON.stringify({ objects: [{ kind: 'cube', modifiers: [{ type: 'array', count: 6, ring: 2 }, { type: 'array', count: 2, ring: -1 }] }] })).objects[0]!.modifiers!;
    expect(kept.map((x) => x.type === 'array' && x.ring)).toEqual([2, undefined]);
  });

  it('repeats a cube in a row its own size apart', () => {
    const m = array(cube(), 3, [1.5, 0, 0]);
    expect(m.indices.length).toBe(cube().indices.length * 3);
    expect(sizeOf(m)).toEqual([2 + 2 * 3, 2, 2]);
  });

  it('gives a plane thickness: a closed slab with walls round its rim', () => {
    const m = solidify(plane(), 0.1);
    expect(closed(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(0.4);
    expect(sizeOf(m)[2]).toBeCloseTo(0.1);
  });

  it('draws an object with its modifiers on, skipping ones turned off, and applies them into its mesh', () => {
    const o: SceneObject = { ...newObject([], 'cube'), modifiers: [{ type: 'array', count: 2, offset: [1, 0, 0] }, { type: 'subdivide', levels: 1, on: false }] };
    expect(shapeOf(o)!.indices.length).toBe(geometryOf(o)!.indices.length * 2);
    expect(modifiedMesh(o)!.positions.length / 3).toBe(16);
    const applied = applyModifiers(o, 0)!;
    expect(applied.kind).toBe('mesh');
    expect(applied.mesh!.positions.length / 3).toBe(16);
    expect(applied.modifiers).toEqual([{ type: 'subdivide', levels: 1, on: false }]);
    expect(applyModifiers(applied, 0)!.modifiers).toBeUndefined();
  });
});
