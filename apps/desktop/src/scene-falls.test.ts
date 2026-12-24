import { afterEach, describe, expect, it } from 'vitest';
import { posedScene, type Fall } from './scene-anim';
import { newObject, parseScene, writeScene, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { newFigure } from './scene-figure';
import { fallAsk, fallen, fallsReady, keptAsKeys, matrixOfQuaternion, nearTurn, quaternionOf, setFaller, stuffOf, volumeOf, withFalls, type FallAsk } from './scene-falls';
import { turnMatrix } from './scene-turn';

const doc = (objects: SceneObject[], end = 10): SceneDoc => ({ version: 1, world: { colour: '#30343c', strength: 1 }, objects, animation: { fps: 24, start: 1, end } });
const thing = (id: string, kind: 'cube' | 'sphere' | 'plane' | 'torus', at: Vec3, falls?: Fall): SceneObject => ({ ...newObject([], kind, at), id, ...(falls ? { falls } : {}) });
/** Everything falls a metre a frame, turning 30 degrees a frame about z. */
const plainly = async (ask: FallAsk) => ({ paths: ask.things.filter((t) => t.as === 'falls').map((t) => Array.from({ length: ask.frames }, (_, f) => [t.pose[0]!, t.pose[1]!, t.pose[2]! - f, 0, 0, Math.sin((f * Math.PI) / 12), Math.cos((f * Math.PI) / 12)]).flat()) });
afterEach(() => setFaller(null));

describe('things that fall', () => {
  it('keeps what a thing is made of in the file, and nothing it does not know', () => {
    const d = parseScene(JSON.stringify({ objects: [{ kind: 'cube', falls: { made: 'jelly', kg: 45, bounce: 7, push: [7, 0, 0] } }, { kind: 'sphere', falls: true }, { kind: 'light', falls: { made: 'wood' } }] }));
    expect(d.objects.map((o) => o.falls)).toEqual([{ made: 'wood', kg: 45, bounce: 1, push: [7, 0, 0] }, undefined, undefined]);
    expect(parseScene(writeScene(d)).objects[0]!.falls).toEqual(d.objects[0]!.falls);
  });

  it('weighs a thing by its size and its stuff, until it is set', () => {
    const cube = { ...thing('a', 'cube', [0, 0, 0], { made: 'steel' }), scale: [0.05, 0.05, 0.05] as Vec3 };
    expect(volumeOf(cube)).toBeCloseTo(0.001, 6);
    expect(stuffOf(cube)).toMatchObject({ kg: 7.9, bounce: 0.3 });
    expect(stuffOf({ ...cube, falls: { made: 'steel', kg: 45, grip: 0 } })).toMatchObject({ kg: 45, grip: 0 });
  });

  it('asks about shapes in metres: what falls, what stays, what goes by its keys, a character by its bones, and the ground', () => {
    const lift = { ...thing('lift', 'cube', [0, 0, 0]), keys: [{ frame: 1, at: [0, 0, 0] as Vec3, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 }, { frame: 10, at: [0, 0, 3] as Vec3, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 }] };
    const base = [thing('floor', 'plane', [0, 0, -2]), thing('ball', 'sphere', [0, 0, 5], { made: 'rubber', push: [1, 0, 0] }), lift, { ...thing('gone', 'cube', [0, 0, 0]), hidden: true }];
    const who = newFigure(base, [3, 0, 0]);
    const ask = fallAsk({ ...doc([...base, ...who.objects]), characters: [who.character] });
    expect(ask.things[0]).toMatchObject({ as: 'falls', shape: { kind: 'ball', r: 1 }, pose: [0, 0, 5, 0, 0, 0, 1], push: [1, 0, 0] });
    expect(ask.things.slice(1, 3).map((t) => t.as)).toEqual(['stays', 'moves']);
    expect(ask.things[2]!.path!.length).toBe(70);
    expect(ask.things.slice(3).every((t) => t.as === 'moves' && t.shape.kind === 'capsule')).toBe(true);
    expect(ask.things).toHaveLength(22);
    expect(ask.floor).toBe(-2);
    // A ring goes as its triangles, its corners made one.
    const ring = fallAsk(doc([thing('ring', 'torus', [0, 0, 5], { made: 'wood' })])).things[0]!.shape;
    expect(ring.kind === 'mesh' && Math.max(...ring.indices) + 1).toBe(ring.kind === 'mesh' && ring.positions.length / 3);
  });

  it('shows things where they fell, starts them where the file has them, and is asked once for the same scene', async () => {
    let asked = 0;
    setFaller(async (ask) => { asked += 1; return plainly(ask); });
    const d = doc([thing('a', 'cube', [0, 0, 9], { made: 'wood' }), thing('b', 'cube', [5, 0, 1])]);
    expect(posedScene(withFalls(d), 5).objects[0]!.at[2]).toBe(9);
    const run = await fallen(d);
    expect(posedScene(run, 1).objects[0]).toBe(d.objects[0]);
    expect(posedScene(run, 3.5).objects[0]!.at[2]).toBeCloseTo(6.5);
    expect(posedScene(run, 99).objects[0]!.at[2]).toBeCloseTo(0);
    // It turns on past 180 degrees without a jump back.
    expect(posedScene(run, 9).objects[0]!.turn[2]).toBeCloseTo(240);
    expect(posedScene(run, 5, true).objects[0]!.at[2]).toBe(9);
    expect(await fallsReady({ ...d, objects: d.objects.map((o) => ({ ...o, name: 'Another', material: { colour: '#ff0000', metal: 0, rough: 1 } })) })).toBeNull();
    expect(asked).toBe(1);
  });

  it('is kept as keys: the same way, with few of them, and no longer falling', async () => {
    setFaller(plainly);
    const run = await fallen(doc([thing('a', 'cube', [0, 0, 9], { made: 'wood' })])), kept = keptAsKeys(run);
    expect(kept.objects[0]!.falls).toBeUndefined();
    expect(kept.objects[0]!.keys).toHaveLength(2);
    for (const f of [1, 4, 10]) expect(posedScene(kept, f).objects[0]!.at[2]).toBeCloseTo(posedScene(run, f).objects[0]!.at[2]!, 4);
  });

  it('says why when it cannot be worked out, and leaves things where they start', async () => {
    setFaller(async () => ({ problem: 'Too much.' }));
    const d = doc([thing('a', 'cube', [0, 0, 9], { made: 'wood' })]);
    expect(await fallsReady(d)).toBe('Too much.');
    expect(posedScene(await fallen(d), 9).objects[0]!.at[2]).toBe(9);
  });

  it('says a turn as four numbers and back, and the near way round', () => {
    for (const turn of [[0, 0, 0], [10, 20, 30], [170, -60, 200], [90, 0, 180], [-120, 85, 10]] as Vec3[]) turnMatrix(turn).forEach((v, i) => expect(matrixOfQuaternion(quaternionOf(turnMatrix(turn)))[i]).toBeCloseTo(v, 9));
    expect(nearTurn([0, 0, -179], [0, 0, 178])).toEqual([0, 0, 181]);
  });
});
