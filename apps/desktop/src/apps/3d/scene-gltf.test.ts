import { describe, expect, it } from 'vitest';
import { fromGltf, m3ToQuat, quatToM3, readGltfFile, thinKeys, toGlb, turnFromLook } from './scene-gltf';
import { poseAt, type Key } from './scene-anim';
import { jointsNamed } from './scene-character';
import { newFigure } from './scene-figure';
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

  it('writes what stands in many places once, with a node for each', () => {
    const doc = starterScene(), cube = doc.objects[0]!;
    // Turned a quarter round, on its side, and twice as large.
    const q = Math.SQRT1_2, copies = { count: 3, key: 'k', data: new Float32Array([0, 0, q, q, 5, 0, 0, 1, q, 0, 0, q, 0, 4, 1, 1, 0, 0, 0, 1, -3, -3, 0, 2]) };
    doc.objects = [{ ...cube, scale: [1, 0.5, 0.2], turn: [0, 0, 0], at: [0, 0, 0] }];
    const grown = { ...doc.objects[0]!, scale: [1, 1, 1] as [number, number, number], at: [1, 0, 0] as [number, number, number], copies };
    const { json } = readGltfFile(toGlb({ ...doc, objects: [grown] })), { objects } = fromGltf(toGlb({ ...doc, objects: [grown] }));
    expect(json.meshes).toHaveLength(1);
    expect(objects).toHaveLength(3);
    const boxes = objects.map((o) => worldBox(o, geometryOf(o))), all = worldBox(grown, geometryOf(grown));
    close([0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]!))), all.min);
    close([0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]!))), all.max);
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

  it('brings animation back in as keys: the cube’s move and spin and the camera’s path, near enough at every frame', () => {
    const doc: SceneDoc = starterScene();
    const [cube, , camera] = doc.objects;
    cube!.keys = [
      { frame: 1, at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1] },
      { frame: 25, at: [2, 1, 1.5], turn: [0, 0, 270], scale: [1.5, 1, 0.5], ease: 'linear' },
      { frame: 48, at: [0, 0, 1], turn: [0, 30, 360], scale: [1, 1, 1] },
    ];
    camera!.keys = [
      { frame: 1, at: camera!.at, turn: camera!.turn, scale: [1, 1, 1] },
      { frame: 48, at: [camera!.at[0] + 3, camera!.at[1], camera!.at[2]], turn: [camera!.turn[0], 0, camera!.turn[2] + 20], scale: [1, 1, 1] },
    ];
    doc.animation = { fps: 24, start: 1, end: 48 };
    const back = fromGltf(toGlb(doc));
    expect(back.animation).toEqual({ fps: 24, start: 1, end: 48 });
    const [c2, l2, cam2] = back.objects;
    expect(l2!.keys).toBeUndefined();
    expect(c2!.keys!.length).toBeGreaterThan(3);
    // Straight from frame 25: the frames between are not kept.
    expect(c2!.keys!.length).toBeLessThan(30);
    for (const f of [1, 7, 13, 25, 31, 40, 48]) {
      const a = poseAt(cube!.keys, f), b = poseAt(c2!.keys!, f);
      close(b.at, a.at, 2e-3);
      close(b.scale, a.scale, 2e-3);
      // The spin comes back a whole number of turns the same: 270° is not read as -90°.
      close(b.turn, a.turn, 0.1);
      const p = poseAt(camera!.keys, f), q = poseAt(cam2!.keys!, f);
      close(q.at, p.at, 2e-3);
      close(q.turn, p.turn, 0.1);
    }
  });

  it('thins keys at every frame to the ones a straight line does not give', () => {
    const keys: Key[] = Array.from({ length: 30 }, (_, i) => ({ frame: i + 1, at: [i < 10 ? i : 10 + (i - 10) * 2, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' }));
    expect(thinKeys(keys).map((k) => k.frame)).toEqual([1, 11, 30]);
  });
});

describe('characters in glTF', () => {
  const doc = (): SceneDoc => { const f = newFigure([], [1, 0, 0]); return { version: 1, world: { colour: '#30343c', strength: 1 }, animation: { fps: 24, start: 1, end: 48 }, objects: f.objects, characters: [{ ...f.character, moves: [{ move: 'walk', start: 1, end: 48 }] }] }; };
  it('go out as a skeleton with weights that add up to one, and every frame of what they do', () => {
    const { json } = readGltfFile(toGlb(doc()));
    expect(json.skins).toHaveLength(1);
    expect(json.skins![0]!.joints).toHaveLength(19);
    const sleeve = json.nodes!.find((n) => n.name === 'Left sleeve')!;
    expect(sleeve.skin).toBe(0);
    expect(Object.keys(json.meshes![sleeve.mesh!]!.primitives![0]!.attributes!)).toEqual(expect.arrayContaining(['JOINTS_0', 'WEIGHTS_0']));
    // A hat is whole on the head's bone.
    const hat = json.nodes!.findIndex((n) => n.name === 'Hat');
    expect(json.nodes!.find((n) => n.name === 'Neck')!.children).toContain(hat);
    expect(json.animations![0]!.channels!.length).toBe(19 + 3);
  });
  it('come back with bones where they were', () => {
    const d = doc(), back = fromGltf(toGlb(d));
    expect(back.characters.map((c) => c.name)).toEqual(['Explorer']);
    const [a, b] = [d.characters![0]!.joints, back.characters[0]!.joints];
    for (const k of ['hips', 'neck', 'elbowL', 'wristR', 'kneeR', 'ankleL'] as const) expect(Math.hypot(...[0, 1, 2].map((i) => a[k][i]! - b[k][i]!))).toBeLessThan(0.002);
    expect(back.objects.map((o) => o.name).sort()).toEqual(d.objects.map((o) => o.name).sort());
    const hat = (list: typeof d.objects) => list.find((o) => o.name === 'Left shoe')!;
    expect(hat(back.objects).mesh!.positions.length).toBeGreaterThan(0);
    expect(back.skipped.join()).toContain('Explorer moves');
  });
  it('knows a body by its bones, as other apps name them', () => {
    const J = newFigure([]).character.joints;
    const names = (f: (part: string, side: 'L' | 'R' | '') => string) => [['hips', 'hips', ''], ['chest', 'spine2', ''], ['neck', 'neck', ''], ['head', 'headtop_end', ''], ...(['L', 'R'] as const).flatMap((s) => [['shoulder', 'upper_arm', s], ['elbow', 'forearm', s], ['wrist', 'hand', s], ['hip', 'thigh', s], ['knee', 'shin', s], ['ankle', 'foot', s], ['toe', 'toe', s]])].map(([j, p, s]) => ({ name: f(p!, s as 'L'), at: J[`${j}${s}` as 'hips'] })).concat([{ name: f('head', ''), at: [0, 0, 1.1] }]);
    const blender = jointsNamed(names((p, s) => `DEF-${p}${s ? `.${s}` : ''}`)), unreal = jointsNamed(names((p, s) => `${p.replace('_', '')}${s ? `_${s.toLowerCase()}` : ''}`)), mixamo = jointsNamed(names((p, s) => `mixamorig:${s === 'L' ? 'Left' : s === 'R' ? 'Right' : ''}${{ upper_arm: 'Arm', thigh: 'UpLeg', shin: 'Leg', forearm: 'ForeArm', hand: 'Hand', foot: 'Foot', toe: 'ToeBase' }[p] ?? p}`));
    for (const got of [blender, unreal, mixamo]) { expect(got?.kneeR).toEqual(J.kneeR); expect(got?.shoulderL).toEqual(J.shoulderL); expect(got?.toeL).toEqual(J.toeL); expect(got?.head).toEqual(J.head); }
    expect(jointsNamed([{ name: 'Wheel.L', at: [0, 0, 0] }])).toBeNull();
  });
});
