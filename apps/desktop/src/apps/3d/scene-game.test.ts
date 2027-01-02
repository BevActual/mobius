import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { BONE_NAMES, PERSON_BONES, PERSON_ON } from './scene-character';
import { newFigure } from './scene-figure';
import { newObject, parseScene, geometryOf, withUvs, type SceneDoc } from './scene-format';
import { gameMoves, type ForGame } from './scene-game';
import { readGltfFile, toGlb } from './scene-gltf';
import { FACE_SHAPES } from './scene-game-face';
import { lighterShape } from './scene-lighter';
import { readMoves, setMoves } from './scene-moves';
import { NEW_PERSON, STARTERS, WORN, setPart, startFrom } from './scene-people';
import { posedScene } from './scene-anim';

const file = (name: string) => { const b = readFileSync(new URL(`../../assets/people/${name}.bin`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
beforeAll(() => { for (const name of ['body', 'face', 'shapes', 'grows', ...Object.keys(WORN)]) setPart(name, file(name)); setMoves(readMoves(file('moves'))); });

const figure = newFigure([]), figured: SceneDoc = { version: 1, world: { colour: '#ffffff', strength: 1 }, objects: figure.objects, characters: [figure.character] };
interface Raw {
  nodes: { name?: string; mesh?: number }[]; accessors: { bufferView: number; count: number; max?: number[] }[]; bufferViews: { byteOffset?: number }[];
  meshes: { extras?: { lighter: number }; primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  animations: { name: string; extras: { loop: boolean; pace?: number }; samplers: { input: number; output: number }[]; channels: { sampler: number; target: { node: number; path: string } }[] }[];
}
const made = (doc: SceneDoc, game: ForGame) => {
  const { json, buffers } = readGltfFile(toGlb(doc, undefined, 'Made', undefined, undefined, game)), raw = json as unknown as Raw, data = buffers[0]!;
  const numbers = (a: number, wide: number) => { const acc = raw.accessors[a]!, from = data.byteOffset + (raw.bufferViews[acc.bufferView]!.byteOffset ?? 0); return new Float32Array(data.buffer.slice(from, from + acc.count * wide * 4)); };
  const track = (name: string, bone: string, path: 'translation' | 'rotation') => { const anim = raw.animations.find((m) => m.name === name)!, ch = anim.channels.find((c) => raw.nodes[c.target.node]!.name === bone && c.target.path === path)!; return numbers(anim.samplers[ch.sampler]!.output, path === 'rotation' ? 4 : 3); };
  return { raw, track };
};

describe('a character for a game', () => {
  it('brings each move by its name: the ones a game needs, what it does in the scene, or all', () => {
    expect(made(figured, {}).raw.animations.map((a) => a.name)).toEqual(['idle', 'walk', 'run', 'jump', 'air', 'land']);
    const waves: SceneDoc = { ...figured, characters: [{ ...figure.character, moves: [{ move: 'wave', start: 1, end: 40 }] }] };
    expect(made(waves, {}).raw.animations.map((a) => a.name)).toEqual(['idle', 'walk', 'run', 'jump', 'air', 'land', 'wave']);
    expect(made(figured, { moves: ['dance'] }).raw.animations.map((a) => a.name)).toEqual(['dance']);
    const all = made(figured, { moves: 'all' }).raw.animations.map((a) => a.name);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('sit down');
  }, 20_000);

  it('ends each move that goes round where it began, bone by bone', () => {
    const { raw, track } = made(figured, { moves: 'all' });
    for (const a of raw.animations) if (a.extras.loop) for (const bone of BONE_NAMES) {
      const r = track(a.name, bone, 'rotation'), [first, last] = [r.subarray(0, 4), r.subarray(-4)];
      expect(Math.abs(first.reduce((n, v, i) => n + v * last[i]!, 0)), `${a.name} ${bone}`).toBeGreaterThan(0.99999);
      if (bone === 'Hips') { const t = track(a.name, bone, 'translation'), d = [0, 1, 2].map((k) => t[k]! - t[t.length - 3 + k]!); expect(Math.hypot(...d), a.name).toBeLessThan(1e-4); }
      // It doesn't jump anywhere on the way: a running shin swings fastest, as its animator had it.
      let most = 0;
      for (let i = 4; i < r.length; i += 4) most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(r[i]! * r[i - 4]! + r[i + 1]! * r[i - 3]! + r[i + 2]! * r[i - 2]! + r[i + 3]! * r[i - 1]!))));
      expect(most, `${a.name} ${bone}`).toBeLessThan(1.25);
    }
  });

  it('stays where it is unless it is to travel, and says how fast a game should move it', () => {
    const gone = (game: ForGame, name: string) => { const t = made(figured, game).track(name, 'Hips', 'translation'); return Math.hypot(t.at(-3)! - t[0]!, t.at(-1)! - t[2]!); };
    const walk = made(figured, {}).raw.animations.find((a) => a.name === 'walk')!, long = 40 / 30;
    expect(walk.extras.loop).toBe(true);
    expect(walk.extras.pace).toBeGreaterThan(0.5);
    expect(walk.extras.pace).toBeLessThan(0.7);
    expect(gone({}, 'walk')).toBeLessThan(1e-4);
    expect(gone({ travel: true }, 'walk')).toBeCloseTo(walk.extras.pace! * long, 2);
    // In a jump its legs are drawn up and its hips stay: how high it goes is the game's.
    const hips = made(figured, {}).track('jump', 'Hips', 'translation').filter((_, i) => i % 3 === 1);
    expect(Math.max(...hips) - hips.at(-1)!).toBeLessThan(0.05);
  });

  it('gives a whole person a back, a head, toes and fingers, and every corner stands where it does here', () => {
    const doc = parseScene(JSON.stringify({ version: 1, animation: { start: 1, end: 31, fps: 30 }, objects: [], characters: [{ name: 'Ada', person: { real: { faces: [{ face: 1, share: 1 }], skin: 0.5 } }, moves: [{ move: 'walk', start: 1, end: 31 }] }] }));
    const { json, buffers } = readGltfFile(toGlb(doc)), raw = json as unknown as Omit<Raw, 'nodes'> & { nodes: { name?: string; mesh?: number; translation?: number[]; rotation?: number[]; skin?: number }[]; skins: { joints: number[] }[] }, data = buffers[0]!;
    const bones = raw.skins[0]!.joints, names = bones.map((n) => raw.nodes[n]!.name);
    expect(names).toEqual(PERSON_BONES);
    expect(names).toEqual(expect.arrayContaining([...BONE_NAMES, 'Spine', 'Spine1', 'Head', 'LeftToeBase', 'RightToeBase', 'LeftHandIndex1', 'RightHandThumb3']));
    const numbers = (a: number, wide: number) => { const acc = raw.accessors[a]!, from = data.byteOffset + (raw.bufferViews[acc.bufferView]!.byteOffset ?? 0); return new Float32Array(data.buffer.slice(from, from + acc.count * wide * 4)); };
    const frame = 12, anim = raw.animations[0]!, local = bones.map((n) => ({ t: [...raw.nodes[n]!.translation!], q: [...raw.nodes[n]!.rotation!] }));
    for (const c of anim.channels) { const b = bones.indexOf(c.target.node); if (b < 0) continue; const wide = c.target.path === 'rotation' ? 4 : 3, v = [...numbers(anim.samplers[c.sampler]!.output, wide).subarray((frame - 1) * wide, frame * wide)]; if (wide === 4) local[b]!.q = v; else local[b]!.t = v; }
    const onto = (q: number[], v: number[]) => { const [x, y, z, w] = q as [number, number, number, number], t = [2 * (y * v[2]! - z * v[1]!), 2 * (z * v[0]! - x * v[2]!), 2 * (x * v[1]! - y * v[0]!)]; return [v[0]! + w * t[0]! + y * t[2]! - z * t[1]!, v[1]! + w * t[1]! + z * t[0]! - x * t[2]!, v[2]! + w * t[2]! + x * t[1]! - y * t[0]!]; };
    /** A point of a bone's own, in the world, at the frame or as built (when nothing is turned). */
    const stand = (b: number, v: number[], posed: boolean): number[] => { const { t, q } = posed ? local[b]! : { t: raw.nodes[bones[b]!]!.translation!, q: [0, 0, 0, 1] }, at = onto(q, v).map((n, k) => n + t[k]!); return PERSON_ON[b]! < 0 ? at : stand(PERSON_ON[b]!, at, posed); };
    const built = bones.map((_, b) => stand(b, [0, 0, 0], false)), skin = raw.nodes.find((n) => n.skin !== undefined && /Skin|Body/i.test(n.name ?? ''))!, prim = raw.meshes[skin.mesh!]!.primitives[0]!.attributes, P = numbers(prim.POSITION!, 3), W = numbers(prim.WEIGHTS_0!, 4);
    const ja = raw.accessors[prim.JOINTS_0!]! as unknown as { bufferView: number; count: number; componentType: number }, jf = data.byteOffset + (raw.bufferViews[ja.bufferView]!.byteOffset ?? 0), J = ja.componentType === 5121 ? new Uint8Array(data.buffer.slice(jf, jf + ja.count * 4)) : new Uint16Array(data.buffer.slice(jf, jf + ja.count * 8));
    const here = geometryOf(posedScene(doc, frame).objects.find((o) => o.name === skin.name)!)!.positions;
    let most = 0;
    for (let i = 0; i < P.length / 3; i += 37) {
      const at = [0, 0, 0];
      for (let k = 0; k < 4; k++) { const w = W[i * 4 + k]!, b = J[i * 4 + k]!; if (w) stand(b, [0, 1, 2].map((n) => P[i * 3 + n]! - built[b]![n]!), true).forEach((v, n) => { at[n]! += w * v; }); }
      most = Math.max(most, Math.hypot(at[0]! - here[i * 3]!, at[1]! - here[i * 3 + 2]!, at[2]! + here[i * 3 + 1]!));
    }
    expect(most).toBeLessThan(0.002);
  });

  it('works for a person, and names two people’s moves apart', () => {
    const two = parseScene(JSON.stringify({ version: 1, objects: [], characters: [{ name: 'Ada', person: {} }, { name: 'Ben', person: { sex: 1 }, at: [2, 0, 0] }] }));
    expect(made(two, { moves: ['walk'] }).raw.animations.map((a) => a.name)).toEqual(['Ada: walk', 'Ben: walk']);
    const ada = { ...two, characters: two.characters!.slice(0, 1), objects: two.objects.filter((o) => o.group === 'Ada') }, { raw } = made(ada, { lighter: 0.1 });
    const shown = raw.nodes.flatMap((n) => (n.mesh === undefined ? [] : [n.mesh])), count = (m: number) => raw.accessors[raw.meshes[m]!.primitives[0]!.indices]!.count / 3;
    const full = shown.reduce((n, m) => n + count(m), 0), light = shown.reduce((n, m) => n + count(raw.meshes[m]!.extras?.lighter ?? m), 0);
    expect(light / full).toBeLessThan(0.2);
    for (const m of shown) {
      const far = raw.meshes[m]!.extras?.lighter;
      if (far === undefined) continue;
      expect(shown).not.toContain(far);
      expect(raw.meshes[far]!.primitives[0]!.material).toBe(raw.meshes[m]!.primitives[0]!.material);
      expect(Object.keys(raw.meshes[far]!.primitives[0]!.attributes)).toEqual(Object.keys(raw.meshes[m]!.primitives[0]!.attributes));
    }
  });

  it('leaves the file as it was for everyone else', () => {
    const { json } = readGltfFile(toGlb(figured));
    expect(json.animations).toBeUndefined();
    expect(gameMoves(figure.character, { moves: ['run'] })[0]!.seconds[0]).toBe(0);
  });
});

describe('a lighter copy', () => {
  const ball = geometryOf({ ...newObject([], 'sphere'), scale: [1, 1, 1] })!, tris = ball.indices.length / 3;
  it('keeps about as many triangles as asked, and the shape with them', () => {
    for (const keep of [0.5, 0.25, 0.1]) {
      const light = lighterShape(ball, keep)!, n = light.indices.length / 3;
      expect(n).toBeLessThanOrEqual(tris * keep + 1);
      expect(n).toBeGreaterThan(tris * keep * 0.8);
      const r = Math.hypot(ball.positions[0]!, ball.positions[1]!, ball.positions[2]!);
      for (let t = 0; t < light.indices.length; t += 3) {
        const c = [0, 1, 2].map((k) => [0, 1, 2].reduce((s, v) => s + light.positions[light.indices[t + v]! * 3 + k]! / 3, 0)), way = [0, 1, 2].map((k) => light.normals[light.indices[t]! * 3 + k]!);
        expect(Math.hypot(...c)).toBeGreaterThan(r * 0.7);
        expect(c.reduce((s, v, k) => s + v * way[k]!, 0)).toBeGreaterThan(0);
      }
      // Closed as it was: each edge has two triangles.
      const P = light.positions, name = (i: number) => [0, 1, 2].map((k) => Math.round(P[i * 3 + k]! * 1e4)).join(), sides = new Map<string, number>();
      for (let t = 0; t < light.indices.length; t += 3) for (let k = 0; k < 3; k++) { const s = [name(light.indices[t + k]!), name(light.indices[t + ((k + 1) % 3)]!)].sort().join('|'); sides.set(s, (sides.get(s) ?? 0) + 1); }
      expect([...sides.values()].every((v) => v === 2)).toBe(true);
    }
  });
  it('keeps a picture in place, and leaves small shapes alone', () => {
    const light = lighterShape(withUvs(ball), 0.15, true)!;
    expect(light.uvs!.length / 2).toBe(light.positions.length / 3);
    // No triangle reaches over where the picture is cut, from one side of it to the other.
    for (let t = 0; t < light.indices.length; t += 3) { const u = [0, 1, 2].map((k) => light.uvs![light.indices[t + k]! * 2]!); expect(Math.max(...u) - Math.min(...u)).toBeLessThan(0.6); }
    expect(lighterShape(geometryOf(newObject([], 'cube'))!, 0.1)).toBeNull();
  });

  it('brings a lifelike face that talks and blinks by the names most tools know, eyes that turn, and hair that stays on', () => {
    const who = { ...startFrom(NEW_PERSON, STARTERS[1]!.person), wear: [{ what: 'tee' }, { what: 'trousers' }] }, person = { ...who, real: { ...who.real!, grows: { beard: { much: 0.05, long: 0.01 }, arms: { much: 0.05, long: 0.01, curl: 0.6 } } } };
    const doc = posedScene(parseScene(JSON.stringify({ version: 1, objects: [], characters: [{ name: 'Ada', person, at: [1, 2, 0], turn: [0, 0, 90], moves: [] }] })), 0, true);
    type Node = { name: string; mesh?: number; skin?: number; children?: number[]; translation?: number[] };
    type Acc = { count: number; max?: number[]; min?: number[]; sparse?: { count: number } };
    const { json } = readGltfFile(toGlb(doc, undefined, 'Ada', undefined, undefined, {})), raw = json as unknown as { nodes: Node[]; accessors: Acc[]; meshes: { extras?: { targetNames?: string[] }; primitives: { attributes: Record<string, number>; targets?: { POSITION: number }[] }[] }[]; scenes: { nodes: number[] }[] };
    const named = (n: string) => raw.nodes.filter((x) => x.name === n), names = (n: Node) => raw.meshes[n.mesh!]!.extras?.targetNames ?? [], head = named('Head')[0]!, kids = head.children!.map((i) => raw.nodes[i]!);
    expect(names(named('Face')[0]!)).toHaveLength(FACE_SHAPES.length - 1); // All but the tongue's, which is in the mouth.
    expect(names(named('Mouth')[0]!)).toEqual(expect.arrayContaining(['jawOpen', 'tongueOut']));
    expect(names(named('Lashes')[0]!)).toContain('eyeBlinkLeft');
    expect(names(named('Brows')[0]!)).toContain('browInnerUp');
    // The jaw goes down, by two or three centimetres, and nothing of the face above it.
    const face = raw.meshes[named('Face')[0]!.mesh!]!, jaw = raw.accessors[face.primitives[0]!.targets![names(named('Face')[0]!).indexOf('jawOpen')]!.POSITION]!;
    expect(jaw.min![1]).toBeLessThan(-0.015); expect(jaw.max![1]).toBeLessThan(0.006); expect(jaw.count).toBe(raw.accessors[face.primitives[0]!.attributes.POSITION!]!.count); expect(jaw.sparse!.count).toBeLessThan(jaw.count);
    // Eyes apart, a little over six centimetres, in front of the neck as the person faces.
    const [l, r] = [kids.find((k) => k.name === 'LeftEye')!, kids.find((k) => k.name === 'RightEye')!], d = [0, 1, 2].map((k) => l.translation![k]! - r.translation![k]!);
    expect(Math.hypot(...d)).toBeGreaterThan(0.052); expect(Math.hypot(...d)).toBeLessThan(0.075); expect(Math.abs(d[2]!)).toBeGreaterThan(0.05);
    expect(named('Eyes')).toHaveLength(0);
    // The head's hair and the beard hang on the head; the arms' goes with the arms.
    expect(['Hair', 'Beard', 'Arms'].map((n) => named(n).length)).toEqual([3, 3, 3]); expect(kids.filter((k) => k.name === 'Hair' || k.name === 'Beard')).toHaveLength(6); expect(named('Arms').every((h) => h.skin !== undefined)).toBe(true);
    const beards = kids.filter((k) => k.name === 'Beard'); expect(beards.every((k) => names(k).includes('jawOpen') && names(k).every((n) => /^(jawOpen|mouth)/.test(n)))).toBe(true);
    // Short hair has four places along a strand there, of the nine it has here.
    const has = (n: Node) => raw.accessors[raw.meshes[n.mesh!]!.primitives[0]!.attributes.POSITION!]!.count; expect(has(beards[0]!) % 8).toBe(0); expect(has(named('Hair')[0]!) % 14).toBe(0); expect(has(named('Arms')[0]!) % 34).toBe(0); // Curls keep all of theirs.
    // What grows is called what it is, though the head's and the arms' are of the same stuff.
    const more = json as unknown as { materials: { name: string }[]; accessors: { componentType: number; normalized?: boolean }[]; meshes: { primitives: { material: number; indices: number }[] }[] }, first = (n: string) => more.meshes[named(n)[0]!.mesh!]!.primitives[0]!;
    for (const n of ['Hair', 'Beard', 'Arms', 'Brows', 'Lashes']) expect(more.materials[first(n).material]!.name).toBe(n);
    expect(more.accessors[first('Brows').indices]!.componentType).toBe(5123); expect(has(named('Brows')[0]!) % 6).toBe(0);
    const top = raw.scenes[0]!.nodes.map((i) => raw.nodes[i]!.name); expect(top).not.toContain('Hair'); expect(top).not.toContain('Beard');
  }, 30_000);

  it('shades the face and the body alike where one goes over into the other', () => {
    const who = startFrom(NEW_PERSON, STARTERS[1]!.person), doc = parseScene(JSON.stringify({ version: 1, objects: [], characters: [{ name: 'Ada', person: { ...who, wear: [] } }] }));
    const [face, body] = ['face', 'body'].map((part) => geometryOf(doc.objects.find((o) => o.person?.part === part)!)!) as [ReturnType<typeof geometryOf> & object, ReturnType<typeof geometryOf> & object], P = face.positions, B = body.positions;
    // Its lowest corners in front lie on the body: the body's nearest corner faces the same way.
    let low = Infinity; for (let i = 0; i < P.length; i += 3) low = Math.min(low, P[i + 2]!);
    let many = 0; for (let i = 0; i < P.length; i += 3) if (P[i + 2]! < low + 0.01) {
      let best = 0.012, at = -1; for (let j = 0; j < B.length; j += 3) { const d = Math.hypot(P[i]! - B[j]!, P[i + 1]! - B[j + 1]!, P[i + 2]! - B[j + 2]!); if (d < best) { best = d; at = j; } }
      if (at < 0) continue; many++; expect(face.normals[i]! * body.normals[at]! + face.normals[i + 1]! * body.normals[at + 1]! + face.normals[i + 2]! * body.normals[at + 2]!).toBeGreaterThan(0.97);
    }
    expect(many).toBeGreaterThan(5);
  });
});
