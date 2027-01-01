import { expect, it, vi } from 'vitest';
import { fromGltf } from '../3d/scene-gltf';
import { partGlb, partShape } from './cad-give';
import { parsePart, type PartMesh } from './cad-format';

/** A box as the engine gives it, each corner once. */
function box(at: number, size: [number, number, number]): { positions: number[]; triangles: number[] } {
  const [w, d, h] = size;
  return {
    positions: [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]].flatMap(([x, y, z]) => [x! + at, y!, z!]),
    triangles: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
  };
}

it('a part comes into a scene at its true size, upright, each piece on its own with its sharp edges', () => {
  const read = parsePart(JSON.stringify({ version: 1, components: [{ id: 'a', name: 'Base', finish: 'steel' }, { id: 'b', name: 'Lid', colour: '#cc3311' }], shapes: [] }));
  if ('problem' in read) throw new Error(read.problem);
  const one = box(0, [20, 10, 5.03]), two = box(40, [2, 2, 2]);
  const mesh = {
    positions: new Float32Array([...one.positions, ...two.positions]), triangles: new Uint32Array([...one.triangles, ...two.triangles.map((i) => i + 8)]),
    components: [{ id: 'a', first: 0, count: 12, volume: 1, min: [0, 0, 0], max: [20, 10, 5.03] }, { id: 'b', first: 12, count: 12, volume: 1, min: [40, 0, 0], max: [42, 2, 2] }],
  } as unknown as PartMesh;
  const got = fromGltf(partGlb(read.part, mesh, 'Case'));
  expect(got.skipped).toEqual([]);
  expect(got.objects.map((o) => o.name)).toEqual(['Base', 'Lid']);
  const [base, lid] = got.objects, across = (k: number) => { const all = base!.mesh!.positions.filter((_, i) => i % 3 === k); return Math.max(...all) - Math.min(...all); };
  expect([across(0), across(1), across(2)].map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.02, 0.01, 0.00503]);
  // Three corners in one place, one for each side that meets there.
  expect(base!.mesh!.positions.length / 3).toBe(24);
  expect(lid!.material!.colour).toBe('#cc3311');
  expect(base!.material!.metal).toBeGreaterThan(0.5);
});

it('a part cut away to look inside is handed on whole', async () => {
  const asked: string[] = [];
  vi.stubGlobal('window', { mobius: { cad: { mesh: (text: string) => { asked.push(text); return Promise.resolve({ ok: false, message: 'stop here' }); } } } });
  await expect(partShape('Case.json', JSON.stringify({ version: 1, section: { y: 0 }, shapes: [{ id: 'a', name: 'Box', kind: 'box', size: [20, 20, 20], at: [0, 0, 0], op: 'add' }] }), 'Case')).rejects.toThrow('stop here');
  vi.unstubAllGlobals();
  expect(asked).toHaveLength(1);
  expect(JSON.parse(asked[0]!)).not.toHaveProperty('section');
  expect(JSON.parse(asked[0]!).shapes).toHaveLength(1);
});
