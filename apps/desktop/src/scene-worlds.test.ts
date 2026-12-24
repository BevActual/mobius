import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseScene, writeScene, type SceneDoc } from './scene-format';
import { solidsReady } from './scene-solids';
import { groundAt, handWords, madeWorld, movedGround, setWorldMaker, thingAt, worldProblem } from './scene-worlds';

/** A stand-in for the library: a slope 10 m wide that rises `high` metres from left to right, with two pines on it. */
let asked = 0;
const slope = async (ask: unknown) => {
  asked += 1;
  const { land: { high }, grows } = ask as { land: { high: number }; grows: { what: string }[] };
  const heights = Array.from({ length: 121 }, (_, k) => ((k % 11) / 10) * high);
  return { step: 1, across: 11, heights, picture: 'data:image/png;base64,', grown: grows.map((g) => ({ what: g.what, ids: [`${g.what}_1_1`, `${g.what}_2_1`], spots: [-3, 0, 0.2 * high, 0, 1, 0, 0, 0, 0, 2, 0, 0.7 * high, 0, 1, 0, 0, 0, 0] })), lost: [] };
};
const file = (place: object, objects: object[] = []): string => JSON.stringify({ version: 1, world: { colour: '#30343c', strength: 1 }, objects, places: [{ name: 'Slope', land: { form: 'hills', high: 10 }, grows: ['pines'], ...place }] });
const read = (text: string): SceneDoc => { const d = parseScene(text); if (!d) throw new Error('not a scene'); return d; };
const cube = { id: 'hut', name: 'Hut', kind: 'cube', at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1] };

describe('places made by rule', () => {
  beforeEach(() => { asked = 0; setWorldMaker(slope as never); });
  afterEach(() => setWorldMaker(null));

  it('are rules in the file, and never the land or the trees', () => {
    const doc = read(file({}, [cube]));
    expect(doc.objects.filter((o) => o.place).map((o) => o.place!.part)).toContain('pines');
    const out = JSON.parse(writeScene(doc)) as { objects: { id: string }[]; places: Record<string, unknown>[] };
    expect(out.objects.map((o) => o.id)).toEqual(['hut']);
    expect(out.places).toHaveLength(1);
    expect(writeScene(read(writeScene(doc)))).toBe(writeScene(doc));
  });

  it('go where their land is moved to', () => {
    const doc = read(file({}));
    for (const o of doc.objects) if (o.place) o.at = [5, 0, 0];
    expect(read(writeScene(doc)).worlds![0]!.at).toEqual([5, 0, 0]);
  });

  it('are worked out once for the same rules, and say where the ground and each thing is', async () => {
    const doc = read(file({ at: [100, 0, 0] })), w = doc.worlds![0]!;
    await solidsReady(doc);
    const m = madeWorld(w, doc.objects)!;
    expect(asked).toBe(1);
    expect(groundAt(w, m, 100, 0)).toBeCloseTo(5);
    expect(groundAt(w, m, 97.5, 1.3)).toBeCloseTo(2.5);
    expect(groundAt(w, m, 120, 0)).toBeNull();
    expect(thingAt(w, m, 97.2, 0.1)?.id).toBe('pines_1_1');
    expect(thingAt(w, m, 100, -4)).toBeNull();
  });

  it('are drawn as they last were while a change is worked out, one at a time', async () => {
    const doc = read(file({})), w = doc.worlds![0]!;
    await solidsReady(doc);
    const first = madeWorld(w, doc.objects), at = (high: number) => ({ ...w, land: { ...w.land, high } });
    // As a slider runs through 11, 12 and 13.
    expect([11, 12, 13].map((high) => madeWorld(at(high), doc.objects))).toEqual([first, first, first]);
    expect(asked).toBe(2);
    await solidsReady({ ...doc, worlds: [at(13)] });
    expect(groundAt(w, madeWorld(at(13), doc.objects)!, 0, 0)).toBeCloseTo(6.5);
    expect(asked).toBe(3);
  });

  it('lift what stands on them when the ground goes up', async () => {
    const doc = read(file({ hand: { yours: [{ id: 'hut', r: 1, z: 0 }, { id: 'nobody', r: 1, z: 0 }] } }, [cube]));
    expect(doc.worlds![0]!.hand.yours).toHaveLength(1);
    await solidsReady(doc);
    expect(movedGround(doc)).toEqual([{ world: 'Slope', id: 'hut', z: 5, by: 5 }]);
    doc.worlds![0]!.hand.yours[0]!.z = 5;
    expect(movedGround(doc)).toEqual([]);
    expect(handWords({ ...doc.worlds![0]!.hand, gone: ['pines_1_1'], raised: [[0, 0, 2, 1]] }, doc.objects)).toEqual(expect.arrayContaining(['Hut', 'ground raised or lowered']));
  });

  it('say so when they cannot be made', async () => {
    setWorldMaker(async () => ({ problem: 'Too wide.' }));
    const doc = read(file({}));
    await solidsReady(doc);
    expect(madeWorld(doc.worlds![0]!, doc.objects)).toBeNull();
    expect(worldProblem(doc.worlds![0]!, doc.objects)).toBe('Too wide.');
  });
});
