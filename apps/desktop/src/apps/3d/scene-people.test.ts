import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { parseScene, writeScene, type SceneObject, type Vec3 } from './scene-format';
import { readMoves, setMoves } from './scene-moves';
import { MOODS, NEW_PERSON, WORN, bodyFor, dressed, newPerson, readPerson, setPart, sharesOf, withPerson, type Person } from './scene-people';

const file = (name: string) => { const b = readFileSync(new URL(`../../assets/people/${name}.bin`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
beforeAll(() => { for (const name of ['body', ...Object.keys(WORN)]) setPart(name, file(name)); setMoves(readMoves(file('moves'))); });

const scene = (person: unknown, more: Record<string, unknown> = {}) => JSON.stringify({ version: 1, objects: [], animation: { fps: 24, start: 1, end: 96 }, characters: [{ name: 'Ada', person, at: [1, 2, 0], ...more }] });
const reach = (o: SceneObject, k: 0 | 1 | 2): [number, number] => { let lo = Infinity, hi = -Infinity; const P = o.mesh!.positions; for (let i = k; i < P.length; i += 3) { lo = Math.min(lo, P[i]!); hi = Math.max(hi, P[i]!); } return [lo, hi]; };

describe('people', () => {
  it('are as tall as asked, at any age and build', () => {
    for (const [sex, age, weight] of [[0, 20, 0.1], [1, 30, 0.5], [0, 80, 0.9], [1, 65, 0.7]] as const) for (const height of [1.55, 1.75, 1.95]) {
      const body = bodyFor({ ...NEW_PERSON, sex, age, weight, height, hair: undefined, wear: [] } as unknown as Person)!, P = body.parts.get('body')!.mesh.positions;
      let top = -Infinity, low = Infinity;
      for (let i = 2; i < P.length; i += 3) { top = Math.max(top, P[i]!); low = Math.min(low, P[i]!); }
      expect(top - low).toBeCloseTo(height, 1);
      expect(low).toBeCloseTo(0, 3);
    }
  });
  it('hold every corner of what they wear by bones that add up to one', () => {
    for (const what of Object.keys(WORN).filter((k) => ['top', 'bottom', 'outfit', 'shoes', 'hat'].includes(WORN[k]!.kind))) {
      const part = bodyFor({ ...NEW_PERSON, wear: dressed([{ what }]) })!.parts.get(what)!, n = part.mesh.positions.length / 3;
      expect(part.mesh.positions.every(Number.isFinite), what).toBe(true);
      for (let i = 0; i < n; i += 37) expect(part.holds[i * 4]! + part.holds[i * 4 + 1]! + part.holds[i * 4 + 2]! + part.holds[i * 4 + 3]!, what).toBeCloseTo(1, 4);
    }
  });
  it('are grown up, and dressed whatever the file says', () => {
    expect(readPerson({ age: 9 })!.age).toBe(18);
    expect(readPerson({ wear: [] })!.wear.map((w) => w.what)).toEqual(['tee', 'trousers']);
    expect(readPerson({ wear: ['sweater'] })!.wear.map((w) => w.what)).toEqual(['sweater', 'trousers']);
    expect(readPerson({ wear: ['sweater', 'suit', 'nonsense', 'eyes'] })!.wear.map((w) => w.what)).toEqual(['suit']);
    expect(dressed([{ what: 'suit' }, { what: 'tee' }]).map((w) => w.what)).toEqual(['tee', 'trousers']);
  });
  it('are a few numbers in the file, and the same people when it is read again', () => {
    const doc = parseScene(scene({ sex: 0, age: 41, height: 1.7, tone: 'dark', eyes: 'green', mood: 'smile', face: { lips: 0.4, none: 1 }, hair: { style: 'bob', colour: '#aa5533' }, wear: [{ what: 'tee', colour: '#112233' }, 'cargo', 'trainers'] }, { turn: [0, 0, 90], moves: [{ move: 'walk', start: 1, end: 60 }] }));
    expect(doc.objects.map((o) => o.name)).toEqual(['Skin', 'Eyes', 'Brows', 'Lashes', 'Bob', 'T-shirt', 'Cargo trousers', 'Trainers']);
    expect(doc.characters![0]!.joints.hips[0]).toBeCloseTo(1, 1);
    doc.objects.find((o) => o.name === 'Bob')!.material!.colour = '#223344';
    doc.objects.find((o) => o.name === 'Trainers')!.material!.rough = 0.1;
    const text = writeScene(doc), again = parseScene(text);
    expect(text.length).toBeLessThan(1200);
    expect(JSON.parse(text)).toMatchObject({ objects: [], characters: [{ person: { hair: { style: 'bob', colour: '#223344' }, face: { lips: 0.4 }, mood: 'smile' }, at: [1, 2, 0], turn: [0, 0, 90], looks: { trainers: { rough: 0.1 } } }] });
    expect(writeScene(again)).toBe(text);
    // Hair taken away stays away.
    expect(parseScene(writeScene({ ...again, objects: again.objects.filter((o) => o.name !== 'Bob') })).objects.some((o) => o.name === 'Bob')).toBe(false);
  });
  it('change clothes where they stand, and what they carry stays', () => {
    const made = newPerson([], [2, 0, 0]), hat = { id: 'x', name: 'Crown', kind: 'torus', at: [2, 0, 1.8], turn: [0, 0, 0], scale: [1, 1, 1], group: made.name } as SceneObject;
    const next = withPerson([...made.objects, hat], made.name, { ...NEW_PERSON, wear: [{ what: 'suit' }] });
    expect(next.map((o) => o.name)).toEqual(['Skin', 'Eyes', 'Brows', 'Lashes', 'Short', 'Suit', 'Crown']);
    expect(next[5]!.at).toEqual([2, 0, 0]);
    expect(newPerson(next, [0, 0, 0]).name).toBe('Person 2');
  });
  it('walk with their feet on the floor, bend whole, and stay in one piece', () => {
    const doc = parseScene(scene(NEW_PERSON, { at: [0, 0, 0], moves: [{ move: 'walk', start: 1, end: 48 }, { move: 'wave', start: 48, end: 96 }] }));
    for (const frame of [1, 9, 21, 33, 60, 72]) {
      const now = posedScene(doc, frame), boots = now.objects.find((o) => o.name === 'Ankle boots')!, skin = now.objects.find((o) => o.name === 'Skin')!, was = bodyFor(NEW_PERSON)!.parts.get('body')!.mesh;
      expect(reach(boots, 2)[0], `frame ${frame}`).toBeGreaterThan(-0.06);
      expect(reach(boots, 2)[0], `frame ${frame}`).toBeLessThan(0.05);
      expect(reach(skin, 2)[1]).toBeGreaterThan(1.6);
      // No edge of its skin is pulled out to more than a few times its length.
      const far = (P: readonly number[], a: number, b: number) => Math.hypot(...([0, 1, 2].map((k) => P[a * 3 + k]! - P[b * 3 + k]!) as Vec3));
      let worst = 0;
      for (let t = 0; t < was.indices.length; t += 3) { const [a, b] = [was.indices[t]!, was.indices[t + 1]!]; worst = Math.max(worst, far(skin.mesh!.positions, a, b) - 4 * far(was.positions, a, b)); }
      expect(worst, `frame ${frame}`).toBeLessThan(0.02);
    }
  });
  it('have a shape for every look on their face', () => {
    const known = new Set(Object.keys((JSON.parse(new TextDecoder().decode(new Uint8Array(file('body'), 4, new DataView(file('body')).getUint32(0, true)))) as { shapes: object }).shapes));
    for (const mood of Object.keys(MOODS) as (keyof typeof MOODS)[]) for (const name of sharesOf({ ...NEW_PERSON, mood }).keys()) expect(known.has(name), name).toBe(true);
  });
});
