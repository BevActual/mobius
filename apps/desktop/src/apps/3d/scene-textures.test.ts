import { describe, expect, it } from 'vitest';
import { boxUvs, geometryOf, newObject, parseScene, starterScene, withUvs, writeScene, type SceneDoc } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { GLTF_PICTURE, fromGltf, readGltfFile, toGlb } from './scene-gltf';

// A 1 × 1 PNG (its bytes only need to be carried, not read).
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('Scene pictures on materials', () => {
  it('keeps a picture’s place among the scene’s files, never one outside them', () => {
    const doc = parseScene(JSON.stringify({ objects: [
      { id: 'a', kind: 'cube', material: { colour: '#ffffff', texture: 'Still life files/wood.png' } },
      { id: 'b', kind: 'cube', material: { texture: '../../secret.png' } },
      { id: 'c', kind: 'cube', material: { texture: 'C:/x.png' } },
      { id: 'd', kind: 'mesh', mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1] } },
    ] }));
    expect(doc.objects.map((o) => o.material?.texture)).toEqual(['Still life files/wood.png', undefined, undefined, undefined]);
    expect(doc.objects[3]!.mesh!.uvs).toEqual([0, 0, 1, 0, 0, 1]);
    expect(parseScene(writeScene(doc)).objects[3]!.mesh!.uvs).toEqual([0, 0, 1, 0, 0, 1]);
  });

  it('gives every shape uvs: a cube’s sides each the whole picture, flat shading keeping them', () => {
    for (const kind of ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane'] as const) {
      const g = geometryOf(newObject([], kind))!;
      expect(g.uvs?.length, kind).toBe((g.positions.length / 3) * 2);
      for (const v of g.uvs!) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
    const cube = geometryOf(newObject([], 'cube'))!;
    expect(Math.min(...cube.uvs!)).toBe(0);
    expect(Math.max(...cube.uvs!)).toBe(1);
  });

  it('projects uvs from the sides a modified shape faces, as Blender’s box projection', () => {
    const o = { ...newObject([], 'cube'), modifiers: [{ type: 'subdivide' as const, levels: 1 }] };
    const g = withUvs(shapeOf(o)!);
    expect(g.uvs!.length).toBe((g.positions.length / 3) * 2);
    // A corner on the top (facing +z) takes x and y: x 1 is the right edge, y 1 the top.
    expect([...boxUvs([1, 1, 1], [0, 0, 1])]).toEqual([1, 0]);
    expect([...boxUvs([1, -1, 0], [1, 0, 0])]).toEqual([0, 0.5]);
  });

  it('puts the pictures inside an exported glTF file and brings them back in with the uvs', () => {
    const doc = starterScene();
    doc.objects[0]!.material = { colour: '#ffffff', metal: 0, rough: 0.5, texture: 'Still life files/wood.png' };
    const glb = toGlb(doc, undefined, 'Scene', (ref) => (ref === 'Still life files/wood.png' ? { bytes: PNG, mime: 'image/png' } : null));
    const { json } = readGltfFile(glb);
    const raw = json as unknown as { images: { mimeType: string; name: string }[]; materials: { pbrMetallicRoughness: { baseColorTexture?: { index: number } } }[]; meshes: { primitives: { attributes: Record<string, number> }[] }[] };
    expect(raw.images).toEqual([expect.objectContaining({ mimeType: 'image/png', name: 'wood.png' })]);
    expect(raw.materials[0]!.pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
    expect(raw.meshes[0]!.primitives[0]!.attributes.TEXCOORD_0).toBeDefined();
    const back = fromGltf(glb);
    expect(back.pictures).toHaveLength(1);
    expect(back.pictures[0]!.name).toBe('wood.png');
    expect([...back.pictures[0]!.bytes]).toEqual([...PNG]);
    const mesh = back.objects.find((o) => o.kind === 'mesh')!;
    expect(mesh.material!.texture).toBe(`${GLTF_PICTURE}0`);
    expect(mesh.mesh!.uvs!.length).toBe((mesh.mesh!.positions.length / 3) * 2);
    // Without the picture's bytes the material keeps its colour and no texture goes in.
    const plain = readGltfFile(toGlb(doc)).json as unknown as { images?: unknown[] };
    expect(plain.images).toBeUndefined();
  });
});

describe('bumps and shine', () => {
  const plate = (): SceneDoc => ({ ...starterScene(), objects: [{ id: 'a', name: 'Wall', kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], material: { colour: '#ffffff', metal: 1, rough: 1, texture: 'x files/colour.png', bumps: 'x files/bumps.png', shine: 'x files/shine.png' }, mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2], uvs: [0, 1, 1, 1, 0, 0] } }] });
  it('stay with the scene, and only as files of its own', () => {
    expect(parseScene(writeScene(plate())).objects[0]!.material).toMatchObject({ bumps: 'x files/bumps.png', shine: 'x files/shine.png' });
    const out = plate(); out.objects[0]!.material!.bumps = '../elsewhere.png';
    expect(parseScene(writeScene(out)).objects[0]!.material!.bumps).toBeUndefined();
  });
  it('go into a glTF file where other apps look for them, and the bumps come back', () => {
    const bytes = toGlb(plate(), undefined, 'x', (ref) => ({ mime: 'image/png', bytes: new TextEncoder().encode(ref) }));
    const view = new DataView(bytes.buffer, bytes.byteOffset), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))) as { materials: { normalTexture: { index: number }; pbrMetallicRoughness: { metallicRoughnessTexture: { index: number } } }[]; images: { name: string }[] };
    const m = json.materials[0]!;
    expect([json.images[m.normalTexture.index]!.name, json.images[m.pbrMetallicRoughness.metallicRoughnessTexture.index]!.name]).toEqual(['bumps.png', 'shine.png']);
    const back = fromGltf(bytes);
    expect(new TextDecoder().decode(back.pictures[Number(back.objects[0]!.material!.bumps!.slice(GLTF_PICTURE.length))]!.bytes)).toBe('x files/bumps.png');
  });
});
