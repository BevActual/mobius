import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL, apply, matrixOf, parseScene, starterScene, writeScene, type SceneObject, type Vec3 } from './scene-format';
import { SURFACE, SURFACES, readSurface, surfaceGlsl, surfaceNumber, surfacePlace, withSurface } from './scene-surface';
import { MAT, traceMaterials } from './scene-trace';

const box = (material: SceneObject['material']): SceneObject => ({ id: 'b', name: 'Box', kind: 'cube', at: [3, -2, 1], turn: [20, 35, -70], scale: [1, 2, 0.5], ...(material ? { material } : {}) });

describe('surfaces', () => {
  it('are kept in the file and read back the same, within their bounds', () => {
    for (const kind of SURFACES) {
      const doc = starterScene(), material = { ...withSurface(DEFAULT_MATERIAL, kind, [1, 3, 1]), relief: 0.4 };
      doc.objects.push(box(material));
      const back = parseScene(writeScene(doc)).objects.find((o) => o.id === 'b')!.material!;
      expect(back).toEqual(material);
    }
    expect(readSurface({ kind: 'cheese' })).toBeNull();
    expect(readSurface({ kind: 'brick', size: -4, depth: 9, colour: 'red', along: 'y' })).toEqual({ kind: 'brick', colour: SURFACE.brick.colour, size: 0.0005, depth: 1 });
  });
  it('run their grain along the longest side, and go away again', () => {
    const wood = withSurface(DEFAULT_MATERIAL, 'wood', [0.2, 0.1, 2]);
    expect(wood.surface).toMatchObject({ kind: 'wood', along: 'z' });
    expect(withSurface(wood, null)).toEqual({ colour: wood.colour, metal: 0, rough: wood.rough });
    expect(withSurface({ ...DEFAULT_MATERIAL, texture: 'a.png', glass: 1 }, 'brick')).not.toMatchObject({ texture: 'a.png' });
  });
  it('stay with the object wherever it stands and however it is turned', () => {
    for (const along of ['x', 'y', 'z'] as const) {
      const o = box({ ...DEFAULT_MATERIAL, surface: { kind: 'wood', colour: '#000000', size: 0.1, depth: 1, along } }), [, , , , ...rows] = surfacePlace(o), first = { x: 0, y: 1, z: 2 }[along];
      const p: Vec3 = [0.3, -0.4, 0.7], w = apply(matrixOf({ at: o.at, turn: o.turn, scale: [1, 1, 1] }), p);
      for (let k = 0; k < 3; k++) expect(rows[k * 4]! * w[0] + rows[k * 4 + 1]! * w[1] + rows[k * 4 + 2]! * w[2] + rows[k * 4 + 3]!).toBeCloseTo(p[(k + first) % 3]!, 5);
    }
  });
  it('reach the Rendered look, one after another', () => {
    const doc = starterScene();
    doc.objects = [box(DEFAULT_MATERIAL), { ...box(withSurface(DEFAULT_MATERIAL, 'marble')), id: 'c' }];
    const { materials } = traceMaterials(doc);
    expect(materials.length).toBe(2 * MAT * 4);
    expect(materials[15]).toBe(0);
    expect(materials[MAT * 4 + 15]).toBe(surfaceNumber(doc.objects[1]!.material!));
    expect(materials[MAT * 4 + 10]).toBeCloseTo(0.3);
  });
  it('are each drawn', () => { SURFACES.forEach((_, i) => expect(surfaceGlsl([i + 1])).toMatch(new RegExp(`#define S_${i + 1}\\n[^]*#ifdef S_${i + 1}\\n  if \\(kind == ${i + 1}\\)`))); });
  it('leave a shader without them alone', () => expect(surfaceGlsl([0])).not.toContain('#define'));
});
