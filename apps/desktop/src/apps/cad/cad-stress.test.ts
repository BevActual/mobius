import { describe, expect, it } from 'vitest';
import { parsePart, writePart, type Part } from './cad-format';
import { bendScale, checkedOf, checkedPart, faceOf, facesFrom, newStress, pushed, pushOf, setMaterial, stressMesh, three, verdictOf, type StressAnswer } from './cad-stress';

const read = (o: object): Part => { const got = parsePart(JSON.stringify(o)); if ('problem' in got) throw new Error(got.problem); return got.part; };
const MACHINE = read({
  components: [{ id: 'a', name: 'Arm', finish: 'cast' }, { id: 'b', name: 'Pin', finish: 'steel' }, { id: 'c', name: 'Pin 2', like: 'b' }], section: { x: 0 },
  shapes: [{ id: 's1', kind: 'box', in: 'a' }, { id: 's2', kind: 'cylinder', in: 'b' }],
});
/** A 10 mm cube, each face with corners of its own as the exact kernel gives them. */
const cube = () => {
  const positions: number[] = [], triangles: number[] = [];
  for (const [axis, side] of [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]] as const) {
    const first = positions.length / 3, u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) { const p = [0, 0, 0]; p[axis] = side * 10; p[u] = a * 10; p[v] = b * 10; positions.push(...p); }
    for (const t of [[0, 1, 2], [0, 2, 3]]) triangles.push(...(side ? t : [...t].reverse()).map((i) => first + i));
  }
  return { positions: new Float32Array(positions), triangles: new Uint32Array(triangles) };
};

describe('CAD’s stress check', () => {
  it('starts in what the component looks to be made of, and keeps its set-up in the file', () => {
    expect(checkedOf(MACHINE, 'c')).toBe('b');
    expect(checkedOf(MACHINE)).toBe('a');
    const setup = newStress(MACHINE, 'a');
    expect(setup).toMatchObject({ of: 'a', material: { name: 'Aluminum, cast' }, held: [], loads: [] });
    setMaterial(setup, 'PLA');
    setup.held.push({ at: [0, 0, 0], way: [0, 0, -1] });
    setup.loads.push(pushed({ at: [1, 2, 3.12345], way: [0.6, 0, 0.8] }, 50, 'into'));
    const again = read(JSON.parse(writePart({ ...MACHINE, stress: setup })) as object).stress!;
    expect(again.material.yields).toBe(50);
    expect(again.loads[0]).toEqual({ at: [1, 2, 3.123], way: [0.6, 0, 0.8], force: [-30, 0, -40] });
    expect(pushOf(again.loads[0]!)).toEqual({ newtons: 50, direction: 'into' });
  });
  it('checks one component as a part of its own, whole', () => {
    const one = checkedPart(MACHINE, newStress(MACHINE, 'b'));
    expect(one.shapes.map((s) => [s.id, s.in])).toEqual([['s2', undefined]]);
    expect([one.components, one.section, one.stress?.of]).toEqual([undefined, undefined, undefined]);
  });
  it('says which way a face is pushed, and leaves a way with no name as it is', () => {
    const p = { at: [0, 0, 0], way: [0, 0, 1] } as const, place = { at: [...p.at], way: [...p.way] } as { at: [number, number, number]; way: [number, number, number] };
    expect(pushed(place, 20, 'left').force).toEqual([-20, 0, 0]);
    expect(pushOf({ ...place, force: [0, 0, 9] }).direction).toBe('out');
    const own = { ...place, force: [3, 0, 4] as [number, number, number] };
    expect(pushOf(own)).toEqual({ newtons: 5, direction: 'own' });
    pushed(own, 10, 'own').force!.forEach((v, i) => expect(v).toBeCloseTo([6, 0, 8][i]!));
  });
  it('finds the face a place is on: a flat side ends at its edges', () => {
    const f = facesFrom(cube());
    expect([...faceOf(f, { at: [10, 5, 5], way: [1, 0, 0] })].sort()).toEqual([2, 3]);
    expect([...faceOf(f, { at: [5, 5, 10], way: [0, 0, 1] })].sort((a, b) => a - b)).toEqual([10, 11]);
  });
  it('draws the bend large enough to see and says what it means', () => {
    const c = cube(), a: StressAnswer = { ...c, stress: new Float32Array(24).fill(5), moved: new Float32Array(72).fill(0.001), most: 10, mostAt: [0, 0, 0], furthest: 0.0017, safety: 3 };
    expect(bendScale(a)).toBe(200);
    const { mesh, heat } = stressMesh(a, 200);
    expect(mesh.max[0]).toBeCloseTo(10.2);
    expect(heat[0]).toBe(0.5);
    expect([0.4, 1.5, 9].map((s) => verdictOf(s).how)).toEqual(['bad', 'close', 'good']);
    expect([0, 0.00001, 0.05321, 40.21, 12345].map(three)).toEqual(['0', 'under 0.001', '0.0532', '40.2', '12,345']);
  });
});
