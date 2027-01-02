import { afterEach, describe, expect, it, vi } from 'vitest';
import { groupChosen, groupsOf, matrixOf, newObject, parseScene, withGroups, writeScene, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { fromGltf, toGlb } from './scene-gltf';
import { geometryCache } from './scene-view';
import { onSolids, partOf, partOut, setSolidMaker, solidProblem, solidsReady } from './scene-solids';

const doc = (objects: SceneObject[]): SceneDoc => ({ version: 1, world: { colour: '#30343c', strength: 1 }, objects });
const cut = (body: SceneObject, ...others: SceneObject[]): SceneObject => ({ ...body, modifiers: [{ type: 'combine', op: 'cut', with: others.map((o) => partOf(body, o)), from: body.scale.map(Math.abs) as Vec3 }] });
const near = (a: ArrayLike<number>, b: ArrayLike<number>) => { expect(a.length).toBe(b.length); for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i]!, 4); };
afterEach(() => setSolidMaker(null));

describe('shapes cut out of each other', () => {
  it('sends closed shapes in metres round the middle, draws the shape as it was until the answer is in, then says so', async () => {
    const seen: { op: string; spans: number[][] }[] = [];
    setSolidMaker(async (op, meshes) => {
      seen.push({ op, spans: meshes.map((m) => [0, 1, 2].map((k) => Math.max(...m.positions.filter((_, i) => i % 3 === k)))) });
      return { positions: [0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] };
    });
    const wall = { ...newObject([], 'cube', [5, 0, 1]), scale: [2, 0.1, 1] as Vec3 };
    const door = { ...newObject([wall], 'cylinder', [6, 0, 1]), scale: [0.4, 0.4, 0.5] as Vec3 };
    const o = cut(wall, door), told = vi.fn(), stop = onSolids(told), drawn = geometryCache(shapeOf);
    expect(drawn(o)!.indices.length).toBe(36);
    await solidsReady(doc([o]));
    expect(told).toHaveBeenCalledTimes(1);
    expect(drawn(o)!.indices.length).toBe(12);
    // Back in the object's own space: divided by the scale it was cut at.
    expect(Math.max(...drawn(o)!.positions)).toBeCloseTo(10);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.op).toBe('cut');
    near(seen[0]!.spans[0]!, [2, 0.1, 1]);
    near(seen[0]!.spans[1]!, [1.4, 0.4, 0.5]);
    // Moved, turned or scaled as a whole it is the same cut: nothing is asked again.
    await solidsReady(doc([{ ...o, at: [0, 0, 0], turn: [0, 0, 40], scale: [4, 0.2, 2] }]));
    expect(seen).toHaveLength(1);
    stop();
  });

  it('leaves the shape whole and says why when it cannot be cut', async () => {
    setSolidMaker(async () => ({ problem: 'Open.' }));
    const a = newObject([], 'cube'), o = cut(a, newObject([a], 'plane'));
    await solidsReady(doc([o]));
    expect(solidProblem(o)).toBe('Open.');
    expect(shapeOf(o)!.indices.length).toBe(36);
    expect(solidProblem(a)).toBeNull();
  });

  it('takes a part out again exactly where it was, turned and mirrored bodies too', () => {
    for (const scale of [[1, 1, 1], [2, 2, 2], [-1.5, 1, 0.7]] as Vec3[]) {
      const body: SceneObject = { ...newObject([], 'cube', [1, 2, 3]), turn: [20, -35, 110], scale };
      const other: SceneObject = { ...newObject([body], 'cylinder', [2, 1, 4]), turn: [70, 10, -15], scale: [0.3, 0.5, 2] };
      const back = partOut(body, partOf(body, other), scale.map(Math.abs) as Vec3);
      near(back.at, other.at);
      near(matrixOf(back), matrixOf(other));
    }
    // Twice as large since: the part comes out twice as large, twice as far away.
    const body = newObject([], 'cube'), other = newObject([body], 'sphere', [1, 0, 0]);
    const back = partOut({ ...body, scale: [2, 2, 2] }, partOf(body, other), [1, 1, 1]);
    near(back.at, [2, 0, 0]);
    near(back.scale, [2, 2, 2]);
  });

  it('is kept in the file, parts and all, and read as Mobius writes it: in metres, at the scale the object has', () => {
    const a = newObject([], 'cube'), o = cut({ ...a, scale: [3, 1, 1] }, newObject([a], 'cylinder', [0.5, 0, 0]));
    expect(parseScene(writeScene(doc([o]))).objects[0]).toEqual(o);
    const read = parseScene('{"objects":[{"id":"w","kind":"cube","scale":[2,0.1,1],"modifiers":[{"type":"combine","op":"cut","with":[{"kind":"cylinder","at":[1,0,0]},{"kind":"light"},{"kind":"nothing"}]},{"type":"combine","with":[]}]}]}').objects[0]!;
    expect(read.modifiers).toHaveLength(1);
    expect(read.modifiers![0]).toMatchObject({ op: 'cut', from: [2, 0.1, 1], with: [{ kind: 'cylinder', name: 'Cylinder', at: [1, 0, 0] }] });
  });
});

describe('groups', () => {
  const a = { ...newObject([], 'cube'), id: 'a', group: 'Table' }, b = { ...newObject([a], 'cylinder', [3, 0, 1]), id: 'b', group: 'Table' }, c = { ...newObject([a, b], 'sphere'), id: 'c' };
  it('are chosen whole, the one pressed last', () => {
    expect(withGroups([a, b, c], ['a'])).toEqual(['b', 'a']);
    expect(withGroups([a, b, c], ['c'])).toEqual(['c']);
    expect(withGroups([a, b, c], [])).toEqual([]);
    expect(groupChosen([a, b, c], ['b', 'a'])).toBe('Table');
    expect(groupChosen([a, b, c], ['a'])).toBeNull();
    expect(groupChosen([a, b, c], ['a', 'b', 'c'])).toBeNull();
    expect(groupsOf(parseScene(writeScene(doc([a, b, c]))).objects)).toEqual(['Table']);
  });
  it('go out to glTF as one node with their things in it, and come back as a group', () => {
    const { objects } = fromGltf(toGlb(doc([a, b, c]), shapeOf));
    expect(objects.map((o) => o.group ?? null).sort()).toEqual(['Table', 'Table', null]);
    near(objects.find((o) => o.name === b.name)!.at, [3, 0, 1]);
  });
});

describe('meshes that are kept', () => {
  it('keeps every one that is still asked for, however many, and lets go of the rest', () => {
    let now = 0;
    const made = vi.fn(shapeOf), drawn = geometryCache(made, () => now);
    const mesh = (n: number): SceneObject => ({ ...newObject([], 'cube', [0, 0, 0]), id: `m${n}`, kind: 'mesh', mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, n], indices: [0, 1, 2] } });
    const all = Array.from({ length: 200 }, (_, n) => mesh(n));
    for (let k = 0; k < 3; k++) for (const o of all) drawn(o);
    expect(made).toHaveBeenCalledTimes(200);
    now = 15_000; for (const o of all.slice(1)) drawn(o);
    now = 30_000; drawn(mesh(500)); drawn(all[1]!);
    expect(made).toHaveBeenCalledTimes(201);
    drawn(all[0]!);
    expect(made).toHaveBeenCalledTimes(202);
  });
  it('keeps only the last few shapes of what moves, hair too', () => {
    const made = vi.fn(shapeOf), drawn = geometryCache(made, () => 0);
    const hair = (frame: number): SceneObject => ({ ...newObject([], 'cube', [0, 0, 0]), id: 'who/hair0', kind: 'mesh', mesh: { key: `f${frame}`, positions: [0, 0, 0, 1, 0, 0, 0, 1, frame], indices: [0, 1, 2] } });
    for (let f = 0; f < 300; f++) { drawn(hair(f)); drawn(hair(f)); }
    expect(made).toHaveBeenCalledTimes(300);
    drawn(hair(299)); drawn(hair(296));
    expect(made).toHaveBeenCalledTimes(300);
    drawn(hair(295));
    expect(made).toHaveBeenCalledTimes(301);
  });
});
