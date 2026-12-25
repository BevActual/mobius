import { describe, expect, it } from 'vitest';
import { facesOf } from './cad-picked';
import type { PartMesh, Shape, Vec3 } from './cad-format';

/** Triangles with their middles where each point is, tiny and level. */
const at = (...mids: Vec3[]): PartMesh => ({
  positions: new Float32Array(mids.flatMap(([x, y, z]) => [x - 0.001, y, z, x + 0.001, y - 0.001, z, x, y + 0.001, z])),
  triangles: new Uint32Array(mids.flatMap((_, i) => [i * 3, i * 3 + 1, i * 3 + 2])), min: [0, 0, 0], max: [0, 0, 0], volume: 0, problems: [],
}) as unknown as PartMesh;
const shape = (s: Partial<Shape>): Shape => ({ id: 's1', name: 'It', kind: 'box', op: 'add', at: [0, 0, 0], ...s }) as Shape;
const got = (mesh: PartMesh, s: Shape) => [...facesOf(mesh, s)];

describe('facesOf', () => {
  it('finds a box’s faces where it stands, and not what is inside it or beside it', () => {
    expect(got(at([10, 0, 10], [0, 0, 20], [0, 0, 10], [10, 30, 10]), shape({ size: [20, 20, 20] }))).toEqual([0, 1]);
  });
  it('takes in rounded edges', () => {
    const corner = 10 - 2 + 2 * Math.SQRT1_2;
    expect(got(at([corner, 0, corner + 10], [9.95, 0, 19.95]), shape({ size: [20, 20, 20], round: 2 }))).toEqual([0]);
  });
  it('follows a shape’s place, turn and copies', () => {
    expect(got(at([25, 0, 5]), shape({ size: [10, 40, 10], turn: [0, 0, 90], at: [5, 0, 0] }))).toEqual([0]);
    expect(got(at([25, 0, 5], [-25, 0, 5]), shape({ size: [10, 10, 10], at: [20, 0, 0], mirror: ['x'] }))).toEqual([0, 1]);
  });
  it('knows the wall of a hole, a ball, a ring and a drawn shape', () => {
    expect(got(at([4, 0, 3], [2, 0, 3], [2, 0, 8]), shape({ kind: 'cylinder', r: 4, h: 8, op: 'cut' }))).toEqual([0, 2]);
    expect(got(at([0, 0, 10], [0, 5, 5], [0, 0, 5]), shape({ kind: 'sphere', r: 5 }))).toEqual([0, 1]);
    expect(got(at([14, 0, 4], [10, 0, 8], [10, 0, 4]), shape({ kind: 'torus', r: 10, tube: 4 }))).toEqual([0, 1]);
    expect(got(at([5, 0, 2], [5, 2, 4], [12, 2, 4]), shape({ kind: 'prism', h: 4, points: [[0, 0], [10, 0], [0, 10]] }))).toEqual([0, 1]);
  });
  it('has none for a finish or a hidden shape', () => {
    expect(got(at([10, 0, 10]), shape({ kind: 'fillet', r: 1 }))).toEqual([]);
    expect(got(at([10, 0, 10]), shape({ size: [20, 20, 20], hidden: true }))).toEqual([]);
  });
});
