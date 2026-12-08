import { describe, expect, it } from 'vitest';
import { fromGltf, m3ToQuat, quatToM3, readGltfFile, toGlb, turnFromLook } from './scene-gltf';
import { lookOf, newObject, starterScene, worldBox, geometryOf, type SceneDoc } from './scene-format';

const close = (a: readonly number[], b: readonly number[], eps = 1e-3) => a.forEach((x, i) => expect(Math.abs(x - b[i]!)).toBeLessThan(eps));

describe('glTF', () => {
  it('writes a binary glTF a reader can open: y up, materials, a light in Blender’s units, a camera', () => {
    const doc = starterScene();
    doc.objects[0]!.material = { colour: '#ff0000', metal: 1, rough: 0.2 };
    const glb = toGlb(doc);
    expect(new TextDecoder().decode(glb.subarray(0, 4))).toBe('glTF');
    expect(new DataView(glb.buffer).getUint32(8, true)).toBe(glb.length);
    const { json, buffers } = readGltfFile(glb);
    expect(json.nodes!.map((n) => n.name)).toEqual(['Cube', 'Light', 'Camera']);
    // The cube stands 1 m up: in glTF, y is up.
    expect(json.nodes![0]!.translation).toEqual([0, 1, 0]);
    expect(json.materials![0]!.pbrMetallicRoughness).toEqual({ baseColorFactor: [1, 0, 0, 1], metallicFactor: 1, roughnessFactor: 0.2 });
    expect(json.extensions!.KHR_lights_punctual!.lights![0]!.intensity).toBeCloseTo((1000 / (4 * Math.PI)) * 683, 3);
    expect(json.cameras![0]!.perspective!.aspectRatio).toBeCloseTo(16 / 9, 6);
    expect(buffers[0]!.length).toBe(json.buffers![0]!.byteLength);
  });

  it('reads back what it writes: places, sizes, turns, lights and cameras', () => {
    const doc: SceneDoc = starterScene();
    const tall = { ...newObject(doc.objects, 'cylinder', [2, -1, 1.5]), turn: [0, 30, 45] as [number, number, number], scale: [0.5, 0.5, 1.5] as [number, number, number] };
    doc.objects.push(tall, newObject(doc.objects, 'light', [0, 0, 5], 'sun'));
    const { objects, skipped } = fromGltf(toGlb(doc));
    expect(skipped).toEqual([]);
    expect(objects.map((o) => o.kind)).toEqual(['mesh', 'light', 'camera', 'mesh', 'light']);
    // A mesh comes back as corners in the world, its middle as its place: the same box as before.
    const box = worldBox(objects[3]!, geometryOf(objects[3]!));
    const was = worldBox(tall, geometryOf(tall));
    close(box.min, was.min, 1e-3);
    close(box.max, was.max, 1e-3);
    const cube = objects[0]!;
    expect(cube.at).toEqual([0, 0, 1]);
    expect(cube.mesh!.indices.length).toBe(36);
    // Lights and cameras come back where they were, looking the same way, as strong as they were.
    close(objects[1]!.at, [4.1, 1, 5.9]);
    expect(objects[1]!.light).toEqual({ type: 'point', power: 1000, colour: '#ffffff' });
    close(lookOf(objects[2]!), lookOf(doc.objects[2]!));
    expect(objects[2]!.camera!.lens).toBeCloseTo(50, 2);
    close(lookOf(objects[4]!), lookOf(doc.objects[4]!));
    expect(objects[4]!.light!.power).toBeCloseTo(3, 4);
  });

  it('gives fresh ids and Blender-numbered names beside what is there', () => {
    const doc = starterScene();
    const { objects } = fromGltf(toGlb(doc), doc.objects);
    expect(objects.map((o) => o.name)).toEqual(['Cube.001', 'Light.001', 'Camera.001']);
    expect(new Set([...doc.objects, ...objects].map((o) => o.id)).size).toBe(6);
  });

  it('turns quaternions into matrices and back, and a look into a turn', () => {
    const q = m3ToQuat(quatToM3([0.1, 0.7, -0.2, 0.68].map((v, _, a) => v / Math.hypot(...a)) as [number, number, number, number]));
    close(quatToM3(q), quatToM3([0.1, 0.7, -0.2, 0.68].map((v, _, a) => v / Math.hypot(...a)) as [number, number, number, number]), 1e-9);
    close(turnFromLook([0, 0, -1]), [0, 0, 0]);
    close(turnFromLook([0, 1, 0]), [90, 0, 0]);
    close(turnFromLook([-1, 0, 0]), [90, 0, 90]);
  });

  it('says why a glTF with its data in a separate file cannot come in', () => {
    const text = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: 10, uri: 'scene.bin' }] }));
    expect(() => fromGltf(text)).toThrow(/one \.glb file/);
  });
});
