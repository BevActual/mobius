import { describe, expect, it } from 'vitest';
import { apartOf, freshComponent, hitComponent, lookOfComponent, poseOf, posed, posedBox, STILL, unposed } from './cad-assembly';
import { parsePart, writePart, type BuiltComponent, type Part, type PartMesh, type Vec3 } from './cad-format';

const read = (v: object): Part => { const got = parsePart(JSON.stringify(v)); if (!('part' in got)) throw new Error(got.problem); return got.part; };
const machine = () => read({
  version: 1, section: { x: 0, z: 40 },
  components: [{ id: 'a', name: 'Base', finish: 'cast' }, { id: 'b', name: 'Gear', colour: '#112233', whole: true, runs: { turns: 2, about: [10, 0], orbits: 0.5 } }, { id: 'c', name: 'Gear again', like: 'b', turn: [0, 0, 120], apart: [0, 0, 9] }, { id: 'd', like: 'nobody' }],
  shapes: [{ id: 's1', kind: 'box', in: 'a' }, { id: 's2', kind: 'gear', teeth: 18, m: 1.5, slant: 15, in: 'b' }],
});
const box = (id: string, first: number, lo: Vec3, hi: Vec3): BuiltComponent => ({ id, first, count: 1, volume: 1, min: lo, max: hi });

describe('an assembly', () => {
  it('keeps its components, its cut and what its gears are when it is written and read', () => {
    const part = machine(), again = read(JSON.parse(writePart(part)));
    expect(again).toEqual(part);
    expect(part.shapes[1]).toMatchObject({ kind: 'gear', teeth: 18, m: 1.5, slant: 15, in: 'b' });
    expect(part.section).toEqual({ x: 0, z: 40 });
    // A copy of a component that is not there is its own.
    expect(part.components![3]!.like).toBeUndefined();
  });

  it('gives a component the look of its finish, its own color over it, and a copy the look of what it copies', () => {
    const part = machine();
    expect(lookOfComponent(part, 'a').metal).toBeGreaterThan(0.5);
    expect(lookOfComponent(part, 'b')).toMatchObject({ colour: '#112233', metal: 0 });
    expect(lookOfComponent(part, 'c')).toEqual(lookOfComponent(part, 'b'));
    expect(freshComponent(part, 'Base')).toEqual({ id: 'c5', name: 'Base 2' });
  });

  it('comes apart with each piece clear of the one below, the lowest still on the floor', () => {
    const part = read({ version: 1, components: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], shapes: [] });
    const built = [box('a', 0, [0, 0, 0], [9, 9, 10]), box('b', 1, [0, 0, 2], [9, 9, 30]), box('c', 2, [0, 0, 5], [9, 9, 12])];
    const ways = apartOf(part, built);
    const ends = built.map((b) => [b.min[2] + ways.get(b.id)![2], b.max[2] + ways.get(b.id)![2]]).sort((x, y) => x[0]! - y[0]!);
    expect(ends[0]![0]).toBeCloseTo(0);
    for (let i = 1; i < ends.length; i++) expect(ends[i]![0]!).toBeGreaterThan(ends[i - 1]![1]!);
  });

  it('turns a component about its own axis while it goes round the middle', () => {
    const c = machine().components![1]!;
    expect(poseOf(c, undefined, 0, 0)).toBe(STILL);
    const half = poseOf(c, undefined, 0, 1);
    // One turn of the machine: half way round the middle, so its axis is across from where it was.
    expect(posed(half, [10, 0, 3]).map((v) => Math.round(v))).toEqual([-10, 0, 3]);
    const p: Vec3 = [3, -4, 5], there = posed(poseOf(c, [1, 2, 3], 0.5, 0.3), p);
    unposed(poseOf(c, [1, 2, 3], 0.5, 0.3), there).forEach((v, i) => expect(v).toBeCloseTo(p[i]!, 4));
  });

  it('is chosen where it is held, not where it was drawn', () => {
    const sheet = (z: number) => [-5, -5, z, 5, -5, z, 0, 5, z];
    const mesh = { positions: new Float32Array([...sheet(0), ...sheet(10)]), triangles: new Uint32Array([0, 1, 2, 3, 4, 5]), min: [-5, -5, 0], max: [5, 5, 10], components: [box('a', 0, [-5, -5, 0], [5, 5, 0]), box('b', 1, [-5, -5, 10], [5, 5, 10])] } as unknown as PartMesh;
    const down = [[0, 0, 50], [0, 0, -1]] as [Vec3, Vec3];
    expect(hitComponent(mesh, () => STILL, ...down)).toEqual({ id: 'b', tri: 3 });
    const aside = (id: string) => (id === 'b' ? poseOf(undefined, [40, 0, 0], 1, 0) : STILL);
    expect(hitComponent(mesh, aside, ...down)?.id).toBe('a');
    expect(posedBox(mesh, aside).max[0]).toBeCloseTo(45);
  });
});
