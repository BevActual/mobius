import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { parseScene, writeScene, type SceneObject, type Vec3 } from './scene-format';
import { readMoves, setMoves } from './scene-moves';
import { withHair } from './scene-hair';
import { MOODS, NEW_PERSON, PARTS, STARTERS, WORN, bodyFor, dressed, newPerson, pulledPerson, pullsAt, readPerson, setPart, sharesOf, startFrom, withPerson, type Person } from './scene-people';

const file = (name: string) => { const b = readFileSync(new URL(`../../assets/people/${name}.bin`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
beforeAll(() => { for (const name of ['body', 'face', 'shapes', 'grows', ...Object.keys(WORN)]) setPart(name, file(name)); setMoves(readMoves(file('moves'))); });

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
  it('have every part shaped by hand, on both sides or one', () => {
    const plain = bodyFor(NEW_PERSON)!.parts.get('body')!.mesh.positions, had = (of: 'build' | 'face', now: Record<string, number>) => { const P = bodyFor({ ...NEW_PERSON, [of]: now })!.parts.get('body')!.mesh.positions; let l = 0, r = 0; for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i]! - plain[i]!, P[i + 1]! - plain[i + 1]!); if (P[i]! > 0.02) l = Math.max(l, d); if (P[i]! < -0.02) r = Math.max(r, d); } return [l, r] as const; };
    for (const g of Object.values(PARTS)) for (const [k, s] of Object.entries(g.has)) for (const v of s.up ? [1] : [-1, 1]) { const shares = sharesOf({ ...NEW_PERSON, [g.on]: { [k]: v } }), name = `${k}${v < 0 ? '-' : '+'}${s.sides ? 'l' : ''}`; expect(shares.get(name), name).toBe(1); }
    const both = had('build', { calfThick: 1 }), left = had('build', { 'calfThick:l': 1 });
    expect(both[0]).toBeGreaterThan(0.005); expect(both[0]).toBeCloseTo(both[1], 2);
    expect(left[0]).toBeGreaterThan(0.005); expect(left[1]).toBeLessThan(left[0] / 10);
    expect(readPerson({ build: { waist: 3, nose: 1, earsOut: 1, 'waist:l': 1, 'handsBig:r': -0.5 }, face: { 'earsOut:l': 0 } })).toMatchObject({ build: { waist: 1, 'handsBig:r': -0.5 }, face: { 'earsOut:l': 0 } });
    expect(Object.keys(readPerson({ build: { waist: 3, nose: 1, earsOut: 1, 'waist:l': 1 } })!.build!)).toEqual(['waist']);
  });
  it('can have a lifelike head, which goes with the body and joins it at the neck', () => {
    for (const s of STARTERS) for (const weight of [0.2, 0.9]) {
      const p = { ...startFrom(NEW_PERSON, s.person), weight, wear: [] }, body = bodyFor(p)!, face = body.parts.get('face')!, P = face.mesh.positions, skin = body.parts.get('body')!.mesh.positions;
      expect([...body.parts.keys()], s.name).toEqual(expect.arrayContaining(['body', 'face', 'eyes', 'mouth', 'brows', 'lashes']));
      for (const [name, part] of body.parts) expect(part.mesh.positions.every(Number.isFinite), name).toBe(true);
      const [low, high] = reach({ mesh: face.mesh } as SceneObject, 2);
      expect(high, s.name).toBeGreaterThan(p.height - 0.05); expect(high).toBeLessThan(p.height + 0.05);
      // The lowest of the face lies on the body's own skin.
const I = body.parts.get('body')!.mesh.indices, spots: Vec3[] = [];
      for (let t = 0; t < I.length; t += 3) { if (Math.abs(skin[I[t]! * 3 + 2]! - low) > 0.08) continue; for (let u = 0; u <= 5; u++) for (let v = 0; u + v <= 5; v++) spots.push([0, 1, 2].map((k) => (skin[I[t]! * 3 + k]! * (5 - u - v) + skin[I[t + 1]! * 3 + k]! * u + skin[I[t + 2]! * 3 + k]! * v) / 5) as Vec3); }
      for (let i = 0; i < P.length; i += 3) if (P[i + 2]! < low + 0.01) expect(Math.min(...spots.map((q) => Math.hypot(P[i]! - q[0], P[i + 1]! - q[1], P[i + 2]! - q[2]))), s.name).toBeLessThan(0.008);
    }
  }, 20_000);
  it('grow a beard on the chin and hair on the arms, strand by strand, and none under their clothes', () => {
    const man = readPerson({ ...startFrom(NEW_PERSON, STARTERS[1]!.person), wear: ['tee', 'trousers'] })!, with_ = (grows: object) => readPerson({ ...man, real: { ...man.real!, grows } })!;
    expect(with_({ beard: { much: 2, cut: 'chin', long: 9 }, moustache: { much: 0 }, chest: 'yes', wings: {} }).real!.grows).toEqual({ beard: { much: 1, long: 0.3, curl: 0.25, cut: 'chin' } });
    const strands = (grows: object, id: string) => withHair(parseScene(scene(with_(grows))), 0, null).objects.filter((o) => o.id.includes(`/${id}`));
    const wide = (os: SceneObject[]) => { const all = os.map((o) => reach(o, 0)); return Math.max(...all.map((r) => r[1])) - Math.min(...all.map((r) => r[0])); };
    const full = strands({ beard: { much: 0.3 } }, 'beard'), chin = strands({ beard: { much: 0.3, cut: 'chin' } }, 'beard');
    expect(full.length).toBe(3); expect(wide(full)).toBeGreaterThan(0.09); expect(wide(chin)).toBeLessThan(0.075);
    expect(Math.min(...full.map((o) => reach(o, 2)[0]))).toBeGreaterThan(man.height * 0.75);
    expect(wide(strands({ arms: { much: 0.3 } }, 'arms'))).toBeGreaterThan(0.5);
    // At the ankles, where the trousers end, and not along the legs in them.
    const heights = strands({ legs: { much: 0.3 } }, 'legs').flatMap((o) => Array.from(o.mesh!.positions).filter((_, i) => i % 3 === 2));
    expect(heights.some((z) => z < 0.15)).toBe(true); expect(heights.some((z) => z > 0.45 && z < 0.6)).toBe(false);
  }, 20_000);
  it('have curls that go round, not in corners, and single fine hairs where a head’s hair begins', () => {
    const hair = (cut: string) => withHair(parseScene(scene({ ...startFrom(NEW_PERSON, STARTERS[4]!.person), hair: { style: 'strands', colour: '#332211', strands: cut } })), 0, null).objects.filter((o) => /hair\d$/.test(o.id));
    /** Each strand's places, its root first. */
    const lines = (o: SceneObject) => { const P = o.mesh!.positions, n = o.mesh!.roots!.length, rows = P.length / 6 / n; return Array.from({ length: n }, (_, i) => Array.from({ length: rows }, (_, s) => [0, 1, 2].map((k) => (P[(i * rows + s) * 6 + k]! + P[(i * rows + s) * 6 + 3 + k]!) / 2) as Vec3)); };
    const way = (a: Vec3, b: Vec3) => { const d = a.map((v, k) => b[k]! - v), l = Math.hypot(...d) || 1; return d.map((v) => v / l); };
    for (const cut of ['long', 'waves', 'curls']) {
      const all = hair(cut).flatMap(lines), sharp = all.filter((l) => l.slice(2).some((p, s) => { const a = way(l[s]!, l[s + 1]!), b = way(l[s + 1]!, p); return a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! < 0.5; }));
      expect(all.length, cut).toBeGreaterThan(6000); expect(sharp.length / all.length, cut).toBeLessThan(0.04);
    }
    // Which of the eight in the picture a strand shows: 6 is one hair. Those at the edge are short, in long hair too.
    const ones = hair('long').flatMap((o) => { const u = o.mesh!.uvs!, each = u.length / o.mesh!.roots!.length; return lines(o).filter((_, i) => Math.round(u[i * each]! * 8) === 6).map((l) => l.slice(1).reduce((t, p, s) => t + Math.hypot(...p.map((v, k) => v - l[s]![k]!)), 0)); });
    expect(ones.length).toBeGreaterThan(600); expect(ones.filter((l) => l < 0.04).length / ones.length).toBeGreaterThan(0.25);
  }, 20_000);
  it('keep a lifelike face as a few numbers, a mix of faces among them', () => {
    const doc = parseScene(scene({ sex: 0, real: { faces: [14, { face: 6, share: 0.25 }], skin: 0.2, freckles: 0.5 }, wear: ['tee'] })), text = writeScene(doc);
    expect(JSON.parse(text)).toMatchObject({ characters: [{ person: { real: { faces: [{ face: 14, share: 1 }, { face: 6, share: 0.25 }], skin: 0.2, freckles: 0.5 } } }] });
    expect(JSON.parse(text).characters[0].looks).toBeUndefined();
    expect(text.length).toBeLessThan(1200);
    expect(writeScene(parseScene(text))).toBe(text);
    const at = (faces: { face: number; share: number }[]) => bodyFor({ ...NEW_PERSON, real: { faces, skin: 0.2 } })!.parts.get('face')!.mesh.positions, a = at([{ face: 14, share: 1 }]), b = at([{ face: 6, share: 1 }]), half = at([{ face: 14, share: 1 }, { face: 6, share: 1 }]);
    for (let i = 0; i < a.length; i += 997) expect(half[i]!).toBeCloseTo((a[i]! + b[i]!) / 2, 2);
    expect(Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))).toBeGreaterThan(0.005);
  });
});

describe('a person pulled at by hand', () => {
  const who = startFrom(NEW_PERSON, STARTERS[0]!.person), at = (p: Person, part: string, c: number) => { const P = bodyFor(p)!.parts.get(part)!.mesh.positions; return [0, 1, 2].map((k) => P[c * 3 + k]!) as unknown as Vec3; };
  const spot = (part: string, far: (v: Vec3) => number) => { const P = bodyFor(who)!.parts.get(part)!.mesh.positions; let best = 0, most = -Infinity; for (let i = 0; i < P.length / 3; i++) { const f = far([P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!]); if (f > most) { most = f; best = i; } } return best; };
  it('goes where the hand does, with the sliders of that place', () => {
    const top = Math.max(...Array.from(bodyFor(who)!.parts.get('face')!.mesh.positions).filter((_, i) => i % 3 === 2));
    const tip = spot('face', ([x, y, z]) => (Math.abs(x) < 0.01 && z > top - 0.2 && z < top - 0.06 ? -y : -9)), pulls = pullsAt(who, 'face', tip), next = pulledPerson(who, pulls, [0, -0.006, 0]), a = at(who, 'face', tip), b = at(next, 'face', tip);
    expect(a[1] - b[1]).toBeGreaterThan(0.003); expect(a[1] - b[1]).toBeLessThan(0.009);
    const most = Object.entries(next.face ?? {}).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 2).map(([k]) => k);
    expect(Object.keys(PARTS.nose!.has)).toEqual(expect.arrayContaining(most));
    expect(next.build).toEqual(who.build);
  });
  it('widens the hips on both sides, or one arm alone', () => {
    const hip = spot('body', ([x, , z]) => (Math.abs(z - 0.9) < 0.05 && Math.abs(x) < 0.25 ? x : -9)), wide = pulledPerson(who, pullsAt(who, 'body', hip), [0.02, 0, 0]);
    expect(at(wide, 'body', hip)[0] - at(who, 'body', hip)[0]).toBeGreaterThan(0.008);
    expect(Object.keys(wide.build ?? {}).some((k) => k in PARTS.waist!.has)).toBe(true);
    const hand = spot('body', ([x]) => x), one = pullsAt(who, 'body', hand, true).map((x) => x.key);
    expect(one.some((k) => k.endsWith(':l')) !== one.some((k) => k.endsWith(':r'))).toBe(true);
  });
  it('has an end to every slider', () => { const c = spot('body', ([, y]) => -y), far = pulledPerson(who, pullsAt(who, 'body', c), [0, -3, 0]); for (const v of Object.values(far.build ?? {})) expect(Math.abs(v)).toBeLessThanOrEqual(1); });
});
