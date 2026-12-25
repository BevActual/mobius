import { afterEach, describe, expect, it } from 'vitest';
import { hungAt, posedScene } from './scene-anim';
import { clothAsk, hangers, heldCorners, isRope, keptHanging, sheetOf, startsHanging } from './scene-cloth';
import { fallAsk, fallsReady, setFaller, withFalls } from './scene-falls';
import { newObject, parseScene, writeScene, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';

const sheet = (more: Partial<SceneObject> = {}): SceneObject => ({ ...newObject([], 'plane', [0, 0, 0]), id: 'cloth', name: 'Cloth', at: [0, 0, 2], turn: [0, 0, 0], scale: [1, 0.5, 1], hangs: { made: 'cotton' }, ...more });
const rope = (more: Partial<SceneObject> = {}): SceneObject => ({ ...newObject([], 'line', [0, 0, 0]), id: 'rope', name: 'Rope', at: [0, 0, 2], turn: [0, 0, 0], scale: [1, 1, 1], line: { points: [{ at: [-1, 0, 0] }, { at: [1, 0, 0] }], form: 'pipe', thick: 0.02 }, hangs: { made: 'cotton', held: 'edge' }, ...more });
const scene = (...objects: SceneObject[]): SceneDoc => ({ version: 1, world: { colour: '#808080', strength: 1 }, animation: { fps: 24, start: 1, end: 3 }, objects });
/** Everything a tenth of a metre lower each frame. */
const sinking = (ask: ReturnType<typeof fallAsk>) => Promise.resolve({ paths: ask.things.filter((t) => t.as === 'falls').map((t) => [0, 1, 2].flatMap(() => t.pose)), cloths: (ask.cloths ?? []).map((c) => [0, 1, 2].flatMap((f) => c.positions.map((v, k) => (k % 3 === 2 ? v - f / 10 : v)))) });
afterEach(() => setFaller(null));

describe('cloth and ropes', () => {
  it('makes a sheet fine enough to fold, as large as it was, with its picture on it', () => {
    const s = sheetOf(sheet()), n = s.positions.length / 3;
    expect(n).toBeGreaterThan(2000); expect(n).toBeLessThan(3000);
    expect([Math.max(...s.positions.filter((_, k) => k % 3 === 0)), Math.max(...s.positions.filter((_, k) => k % 3 === 1))]).toEqual([1, 0.5]);
    expect(s.uvs!.length).toBe(n * 2); expect(s.closed).toBe(false);
    expect(sheetOf(sheet({ kind: 'cube', scale: [0.4, 0.4, 0.1] })).closed).toBe(true);
  });
  it('is held by its top edge, its corners, or one end of a rope', () => {
    const held = (o: SceneObject) => { const p = clothAsk(o, { fps: 24, start: 1, end: 3 }).positions; return heldCorners(o, p, isRope(o)).map((i) => p.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 100) / 100) as Vec3); };
    const up = held(sheet({ turn: [90, 0, 0], hangs: { made: 'cotton', held: 'edge' } }));
    expect(up.length).toBeGreaterThan(40); expect(up.every((p) => p[2] === 2.5)).toBe(true);
    expect(held(sheet({ turn: [90, 0, 0], hangs: { made: 'cotton', held: 'corners' } })).sort((a, b) => a[0] - b[0])).toEqual([[-1, 0, 2.5], [1, 0, 2.5]]);
    expect(held(sheet({ hangs: { made: 'cotton', held: 'corners' } }))).toHaveLength(4);
    expect(held(rope())).toEqual([[-1, 0, 2]]);
    expect(held(rope({ hangs: { made: 'cotton', held: 'corners' } }))).toEqual([[-1, 0, 2], [1, 0, 2]]);
    expect(held(sheet())).toEqual([]);
  });
  it('starts out held as what it is would be', () => {
    expect(startsHanging(sheet())).toEqual({ made: 'cotton' });
    expect(startsHanging(sheet({ turn: [90, 0, 0] })).held).toBe('edge');
    expect(startsHanging(rope()).held).toBe('edge');
    expect(startsHanging(sheet({ kind: 'cube', scale: [0.4, 0.4, 0.1] })).puff).toBe(1);
  });
  it('takes what holds it along by its own keys', () => {
    const o = sheet({ turn: [90, 0, 0], hangs: { made: 'cotton', held: 'edge' }, keys: [{ frame: 1, at: [0, 0, 2], turn: [90, 0, 0], scale: [1, 0.5, 1] }, { frame: 3, at: [0, 1, 2], turn: [90, 0, 0], scale: [1, 0.5, 1] }] });
    const path = clothAsk(o, { fps: 24, start: 1, end: 3 }).held![0]!.path;
    expect(path).toHaveLength(9); expect([path[1], path[7]]).toEqual([0, 1]);
  });
  it('is asked about with what it lands on, not as something solid, and is drawn as the answer has it', async () => {
    setFaller(sinking);
    const doc = scene(sheet(), rope(), { ...newObject([], 'cube', [0, 0, 0]), id: 'box', name: 'Box', at: [0, 0, 1] }), ask = fallAsk(doc);
    expect([ask.things.length, ask.cloths!.length, ask.cloths![1]!.indices]).toEqual([1, 2, undefined]);
    expect(await fallsReady(doc)).toBeNull();
    const run = withFalls(doc), at = (f: number) => posedScene(run, f).objects;
    expect(at(1)[0]!.kind).toBe('plane');
    const [cloth, line] = at(3) as [SceneObject, SceneObject];
    expect([cloth.kind, cloth.smooth, cloth.turn]).toEqual(['mesh', true, [0, 0, 0]]);
    expect(cloth.at[2] + cloth.mesh!.positions[2]!).toBeCloseTo(1.8, 5);
    expect(line.line!.points[0]!.at[2]).toBeCloseTo(-0.2, 5);
    expect(hungAt(doc.objects[0]!, run.run, 2.5)!.mesh!.positions[2]!).toBeCloseTo(-0.15, 5);
    const kept = keptHanging(run, run.run, 3).objects;
    expect([kept[0]!.hangs, kept[0]!.kind, kept[1]!.hangs, kept[1]!.kind]).toEqual([undefined, 'mesh', undefined, 'line']);
  });
  it('is in the file, tidied, and never both falls and hangs', () => {
    const back = parseScene(writeScene(scene(sheet({ hangs: { made: 'silk', held: 'touching', wind: [3, 0, 0], puff: 2 } }))));
    expect(back.objects[0]!.hangs).toEqual({ made: 'silk', held: 'touching', wind: [3, 0, 0], puff: 2 });
    const odd = parseScene(JSON.stringify({ objects: [{ kind: 'plane', falls: { made: 'wood' }, hangs: { made: 'tin', held: 'glue', wind: [900, 'x', 0], puff: -1 } }, { kind: 'light', hangs: {} }] }));
    expect(odd.objects[0]!.hangs).toEqual({ made: 'cotton', wind: [60, 0, 0] }); expect(odd.objects[0]!.falls).toBeUndefined();
    expect(hangers(odd)).toHaveLength(1);
  });
});
