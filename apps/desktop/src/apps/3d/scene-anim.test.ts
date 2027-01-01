import { describe, expect, it } from 'vitest';
import { keyFrames, movedFrom, nextKey, playOn, poseAt, posed, readAnimation, readKeys, setKey, type Key } from './scene-anim';
import { newObject, parseScene, starterScene, writeScene, type Vec3 } from './scene-format';
import { readGltfFile, toGlb } from './scene-gltf';

const key = (frame: number, x: number, ease?: 'linear'): Key => ({ frame, at: [x, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], ...(ease ? { ease } : {}) });
const x = (keys: Key[], f: number) => poseAt(keys, f).at[0];

describe('Scene animation', () => {
  it('reads keys in frame order, one a frame, and the scene’s frames with Blender’s start for what is missing', () => {
    const o = newObject([], 'cube');
    const keys = readKeys([{ frame: 20, at: [1, 2, 3] }, { frame: 1.4 }, 'nonsense', { frame: 20, at: [5, 5, 5], ease: 'linear' }], o)!;
    expect(keys.map((k) => k.frame)).toEqual([1, 20]);
    expect(keys[0]!.at).toEqual(o.at);
    expect(keys[1]).toEqual({ frame: 20, at: [5, 5, 5], turn: [0, 0, 0], scale: [1, 1, 1], ease: 'linear' });
    expect(readKeys([], o)).toBeUndefined();
    expect(readAnimation({ fps: 30 })).toEqual({ fps: 30, start: 1, end: 120 });
    expect(readAnimation({ start: 50, end: 10 })).toEqual({ fps: 24, start: 50, end: 50 });
    const doc = starterScene();
    doc.animation = { fps: 25, start: 1, end: 50 };
    doc.objects[0]!.keys = [key(1, 0), key(50, 4, 'linear')];
    const again = parseScene(writeScene(doc));
    expect(again.animation).toEqual(doc.animation);
    expect(again.objects[0]!.keys).toEqual(doc.objects[0]!.keys);
  });

  it('eases in and out between two keys, goes straight when asked, and holds before the first and after the last', () => {
    const keys = [key(1, 0), key(11, 10)];
    expect(x(keys, 0)).toBe(0);
    expect(x(keys, 6)).toBeCloseTo(5);
    // Eased: slow away from the first key, so a tenth of the way in it has gone less than a tenth.
    expect(x(keys, 2)).toBeLessThan(1);
    expect(x(keys, 2)).toBeGreaterThan(0);
    expect(x(keys, 20)).toBe(10);
    const straight = [key(1, 0, 'linear'), key(11, 10)];
    expect(x(straight, 2)).toBeCloseTo(1);
  });

  it('never overshoots a key where the motion turns back, and runs smoothly through one it carries on past', () => {
    const there = [key(0, 0), key(10, 10), key(20, 0)];
    for (let f = 0; f <= 20; f += 0.5) expect(x(there, f)).toBeLessThanOrEqual(10 + 1e-9);
    const on = [key(0, 0), key(10, 5), key(20, 10)];
    // Through the middle key at full speed: just before and after it, it moves the same way at about the same rate.
    const before = x(on, 10) - x(on, 9.9), after = x(on, 10.1) - x(on, 10);
    expect(before).toBeGreaterThan(0);
    expect(after / before).toBeCloseTo(1, 1);
  });

  it('keys a frame, replacing one there and keeping its ease; says when something has moved', () => {
    const keys = setKey([key(1, 0), key(10, 5, 'linear')], 10, { at: [7, 0, 0] as Vec3, turn: [0, 0, 0], scale: [1, 1, 1] });
    expect(keys).toEqual([key(1, 0), { ...key(10, 7), ease: 'linear' }]);
    expect(setKey(keys, 4.6, { at: [1, 1, 1], turn: [0, 0, 0], scale: [1, 1, 1] }).map((k) => k.frame)).toEqual([1, 5, 10]);
    const o = { ...newObject([], 'cube'), keys };
    expect(posed(o, 10).at).toEqual([7, 0, 0]);
    expect(movedFrom(posed(o, 10), poseAt(keys, 10))).toBe(false);
    expect(movedFrom({ ...posed(o, 10), at: [7, 0, 0.1] }, poseAt(keys, 10))).toBe(true);
  });

  it('finds the next and last keys, and plays round from the end to the start', () => {
    const a = { ...newObject([], 'cube'), keys: [key(1, 0), key(30, 1)] };
    const b = { ...newObject([a], 'sphere'), keys: [key(12, 0)] };
    expect(keyFrames([a, b])).toEqual([1, 12, 30]);
    expect(nextKey([a, b], 1)).toBe(12);
    expect(nextKey([a, b], 12, true)).toBe(1);
    expect(nextKey([a, b], 30)).toBeNull();
    const anim = { fps: 24, start: 1, end: 10 };
    expect(playOn(anim, 4)).toBe(5);
    expect(playOn(anim, 10)).toBe(1);
    expect(playOn(anim, 9, 3)).toBe(2);
  });

  it('exports the animation to glTF: every frame of the run, in seconds, moving the right node', () => {
    const doc = starterScene();
    doc.animation = { fps: 24, start: 1, end: 25 };
    doc.objects[0]!.keys = [{ frame: 1, at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1] }, { frame: 25, at: [4, 0, 1], turn: [0, 0, 90], scale: [2, 2, 2] }];
    const { json, buffers } = readGltfFile(toGlb(doc));
    const raw = json as unknown as { animations: { channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[]; accessors: { bufferView: number; count: number; type: string; max?: number[] }[] };
    const anim = raw.animations[0]!;
    expect(anim.channels.map((c) => `${c.target.node}:${c.target.path}`)).toEqual(['0:translation', '0:rotation', '0:scale']);
    const input = raw.accessors[anim.samplers[0]!.input]!;
    expect(input.count).toBe(25);
    expect(input.max).toEqual([1]);
    const out = raw.accessors[anim.samplers[0]!.output]!;
    const view = (json.bufferViews as { byteOffset?: number }[])[out.bufferView]!;
    const values = new Float32Array(buffers[0]!.buffer.slice(buffers[0]!.byteOffset + (view.byteOffset ?? 0), buffers[0]!.byteOffset + (view.byteOffset ?? 0) + out.count * 12));
    // The last frame: 4 m along x, 1 m up (glTF's y).
    expect([...values.slice(-3)].map((v) => Math.round(v * 1000) / 1000)).toEqual([4, 1, 0]);
    expect(raw.accessors[anim.samplers[1]!.output]!.type).toBe('VEC4');
  });
});
