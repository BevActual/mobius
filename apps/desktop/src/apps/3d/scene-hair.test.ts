import { describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { newObject, parseScene, writeScene, type SceneDoc, type SceneObject } from './scene-format';
import { HAIR_KINDS, HAIR_LIMITS, newHair, readHair, type Hair } from './scene-hair';
import { CUTS, NEW_STRANDS, cutNamed, readPerson } from './scene-people';

const long: Hair = { ...newHair('long', 1, '#553311'), many: 600, long: 0.5, vary: 0, tuft: 0, curl: 0 };
const ball = (hair: Hair, more: Partial<SceneObject> = {}): SceneObject => ({ ...newObject([], 'sphere', [0, 0, 0]), id: 'ball', name: 'Ball', at: [0, 0, 2], turn: [0, 0, 0], scale: [1, 1, 1], hair, ...more });
const scene = (...objects: SceneObject[]): SceneDoc => ({ version: 1, world: { colour: '#808080', strength: 1 }, animation: { fps: 24, start: 1, end: 24 }, objects });
/** Where every strand's corners are, in the scene. */
const strands = (doc: SceneDoc, frame = 1) => posedScene(doc, frame).objects.filter((o) => o.hairOf === 'ball').flatMap((o) => { const out: [number, number, number][] = []; for (let i = 0; i < o.mesh!.positions.length; i += 3) out.push([0, 1, 2].map((k) => o.mesh!.positions[i + k]! + o.at[k]!) as [number, number, number]); return out; });
const middle = (p: number[]) => p.reduce((a, b) => a + b, 0) / p.length;

describe('hair', () => {
  it('has four kinds that are as long as their shape asks for, and keeps to what it can draw', () => {
    for (const k of HAIR_KINDS) { expect(newHair(k, 2).long).toBeGreaterThan(newHair(k, 0.2).long); expect(readHair(newHair(k, 1))).toEqual(newHair(k, 1)); }
    expect(readHair({ ...long, many: 1e9 })!.many).toBe(HAIR_LIMITS.many[1]);
    expect(readHair({ ...long, comb: [0, 0, 0] })!.comb).toBeUndefined();
    expect(readHair('fur')).toBeUndefined();
  });
  it('is written to the file and read again', () => {
    expect(parseScene(writeScene(scene(ball({ ...long, comb: [0, 1, 0], top: true })))).objects[0]!.hair).toEqual({ ...long, comb: [0, 1, 0], top: true });
  });
  it('grows out of its shape and hangs below it', () => {
    const p = strands(scene(ball(long))), far = p.map(([x, y, z]) => Math.hypot(x, y, z - 2));
    expect(p.length).toBeGreaterThan(5000);
    expect(Math.min(...far)).toBeGreaterThan(0.9); expect(Math.max(...far)).toBeLessThan(1.55);
    expect(middle(p.map((v) => v[2]))).toBeLessThan(middle(strands(scene(ball({ ...long, hang: 0 }))).map((v) => v[2])) - 0.03);
  });
  it('grows only on top when asked', () => {
    const roots = strands(scene(ball({ ...long, top: true, long: 0.02 })));
    expect(Math.min(...roots.map((v) => v[2]))).toBeGreaterThan(1.9);
  });
  it('stays behind its shape as that sets off, and is the same every time', () => {
    const doc = scene(ball(long, { keys: ([[1, 0], [6, 0], [10, 2]] as const).map(([frame, x]) => ({ frame, at: [x, 0, 2], turn: [0, 0, 0], scale: [1, 1, 1] })) })), at = (f: number) => middle(strands(doc, f).map((v) => v[0])) - posedScene(doc, f).objects[0]!.at[0];
    expect(Math.abs(at(5))).toBeLessThan(0.03);
    expect(at(8)).toBeLessThan(at(5) - 0.03);
    const eight = strands(doc, 8); strands(doc, 20); expect(strands(structuredClone(doc), 8)).toEqual(eight);
  });
  it('is a style of hair for people', () => {
    const p = readPerson({ sex: 0, age: 30, hair: { style: 'strands', colour: '#112233', strands: { long: 0.4 } } })!;
    expect(p.hair).toEqual({ style: 'strands', colour: '#112233', strands: { ...NEW_STRANDS, long: 0.4 } });
    expect(readPerson(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  it('comes as haircuts, by name or by numbers, and each number can be changed', () => {
    const hair = (strands: unknown) => readPerson({ hair: { style: 'strands', colour: '#332211', strands } })!.hair!.strands!;
    for (const k of Object.keys(CUTS)) { expect(hair(k)).toEqual(CUTS[k]!.hair); expect(cutNamed(hair(k))).toBe(k); }
    const own = { ...CUTS['side-part']!.hair, part: -0.4, sides: 0.1 }; expect(hair(own)).toEqual(own); expect(cutNamed(own)).toBeNull();
    expect(hair({ way: 'sideways', sides: 4, part: 9 })).toEqual({ ...NEW_STRANDS, part: 1 });
  });
});
