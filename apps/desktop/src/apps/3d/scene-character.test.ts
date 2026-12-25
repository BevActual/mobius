import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { BONE_PAIRS, JOINTS, MOVES, bodyOf, characterAt, dragPose, guessJoints, mirrored, moveAt, poseOf, posedCharacters, putOn, reach, skeleton, wayOf, withMove, withPose, type Character, type MoveName } from './scene-character';
import { newFigure } from './scene-figure';
import { readMoves, setMoves } from './scene-moves';
import { parseScene, writeScene, type SceneDoc, type Vec3 } from './scene-format';

const ANIM = { fps: 24, start: 1, end: 240 };
const scene = (over: Partial<Character> = {}, at: Vec3 = [0, 0, 0]): SceneDoc => { const f = newFigure([], at); return { version: 1, world: { colour: '#30343c', strength: 1 }, objects: f.objects, animation: ANIM, characters: [{ ...f.character, ...over }] }; };
const one = (d: SceneDoc) => d.characters![0]!;
const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const doing = (move: MoveName, end = 240) => scene({ moves: [{ move, start: 1, end }] });

describe('characters', () => {
  it('keeps every bone as long as it was built, whatever it does', () => {
    for (const move of MOVES) for (let f = 1; f < 120; f += 7) {
      const d = doing(move), c = one(d), now = characterAt(d, c, f, ANIM).joints;
      for (const [a, b] of BONE_PAIRS) expect(far(now[a], now[b])).toBeCloseTo(far(c.joints[a], c.joints[b]), 6);
    }
  });
  it('stands on the floor in every move but in the air of a jump or a run', () => {
    for (const move of MOVES) for (let f = 1; f < 120; f += 5) {
      const d = doing(move), c = one(d), now = characterAt(d, c, f, ANIM).joints;
      const low = Math.min(...(['ankleL', 'ankleR', 'toeL', 'toeR'] as const).map((k) => now[k][2] - c.joints[k][2]));
      if (move === 'jump' || move === 'run') expect(low).toBeGreaterThan(-1e-6); else expect(Math.abs(low)).toBeLessThan(1e-6);
    }
  });
  it('stands and talks on straight legs, its feet under it', () => {
    for (const move of ['stand', 'talk'] as const) {
      const d = doing(move), j = characterAt(d, one(d), 30, ANIM).joints, legs = j.hips[2] - (j.ankleL[2] + j.ankleR[2]) / 2;
      expect(Math.abs(j.ankleL[0] - j.ankleR[0]), move).toBeLessThan(legs * 0.5);
      expect(Math.abs(j.ankleL[1] - j.ankleR[1]), move).toBeLessThan(legs * 0.15);
      expect(Math.min(j.kneeL[2], j.kneeR[2]) - j.ankleL[2], move).toBeGreaterThan(legs * 0.4);
    }
  });
  it('walks without its standing foot sliding', () => {
    const d = doing('walk'), c = one(d);
    // Over a cycle, the ankle nearer the floor stays where it was put down from one frame to the next.
    let slid = 0, frames = 0;
    for (let f = 20; f < 70; f++) {
      const a = characterAt(d, c, f, ANIM).joints, b = characterAt(d, c, f + 1, ANIM).joints;
      for (const k of ['ankleL', 'ankleR'] as const) {
        // Flat on the floor: its ankle and its toes both where they were built.
        const flat = (j: typeof a) => j[k][2] - c.joints[k][2] < 0.004;
        if (flat(a) && flat(b)) { slid += Math.abs(a[k][1] - b[k][1]); frames++; }
      }
    }
    expect(frames).toBeGreaterThan(20);
    expect(slid / frames).toBeLessThan(0.004);
    // It has gone ahead, the way it faces, and stayed on its line.
    const { at } = wayOf(c, 121, 24);
    expect(at[1]).toBeLessThan(-1);
    expect(Math.abs(at[0])).toBeLessThan(1e-9);
  });
  it('goes along its path and faces the way it goes', () => {
    const d = scene({ moves: [{ move: 'walk', start: 1, end: 240 }], path: [[0, -1], [1.5, -1.5], [3, -1.5]] }), c = one(d);
    const way = wayOf(c, 200, 24);
    expect(way.at[0]).toBeGreaterThan(1);
    expect(way.turn).toBeGreaterThan(60);
    expect(way.turn).toBeLessThan(110);
  });
  it('goes from one move to the next without a jump', () => {
    const c = one(scene({ moves: [{ move: 'walk', start: 1, end: 49 }, { move: 'wave', start: 49, end: 97 }, { move: 'sit', start: 97, end: 140 }] }));
    let last = skeleton(c, poseOf(c, 2, 24), wayOf(c, 2, 24)).joints;
    for (let f = 2.5; f < 140; f += 0.5) {
      const now = skeleton(c, poseOf(c, f, 24), wayOf(c, f, 24)).joints;
      for (const k of JOINTS) expect(far(now[k], last[k])).toBeLessThan(0.2);
      last = now;
    }
    expect(moveAt(c, 60)?.move).toBe('wave');
  });
  it('reaches with two bones', () => {
    const [a, b] = reach([0.3, 0, -0.4], 0.35, 0.3, [1, 0, 0]);
    expect(far([a[0] * 0.35 + b[0] * 0.3, 0, a[2] * 0.35 + b[2] * 0.3], [0.3, 0, -0.4])).toBeLessThan(1e-9);
    expect(a[0] * 0.35).toBeGreaterThan(0.2);
  });
  it('puts a dragged hand where it is taken, and leans after it when it is out of reach', () => {
    const c = one(scene()), still = { at: [0, 0, 0] as Vec3, turn: 0 }, pose = poseOf(c, 1, 24);
    const near: Vec3 = [0.42, -0.2, 1.15];
    expect(far(skeleton(c, dragPose(c, pose, still, 'wristL', near), still).joints.wristL, near)).toBeLessThan(0.01);
    const away: Vec3 = [0.9, -0.1, 0.9], next = dragPose(c, pose, still, 'wristL', away);
    expect(next.spine[2]).toBeGreaterThan(5);
    expect(far(skeleton(c, next, still).joints.wristL, away)).toBeLessThan(far(skeleton(c, pose, still).joints.wristL, away));
    // Hips down: the knees give and the feet stay on the floor.
    const low = skeleton(c, dragPose(c, pose, still, 'hips', [0, 0, 0.42]), still).joints;
    expect(low.hips[2]).toBeLessThan(0.45);
    expect(Math.min(low.ankleL[2], low.toeL[2] + 0.06)).toBeCloseTo(0.1, 1);
    expect(low.kneeL[1]).toBeLessThan(-0.1);
  });
  it('holds a pose at a frame, also in the middle of a move, and turns it over', () => {
    const c = one(scene()), up = dragPose(c, poseOf(c, 1, 24), { at: [0, 0, 0], turn: 0 }, 'wristL', [0.3, 0, 1.3]);
    const held = withPose({ ...c, moves: [{ move: 'walk', start: 1, end: 100 }] }, 50, up);
    expect(poseOf(held, 50, 24)).toEqual(up);
    expect(poseOf(held, 80, 24)).toEqual(poseOf({ ...held, poses: [] }, 80, 24));
    expect(mirrored(mirrored(up))).toEqual(up);
    expect(mirrored(up).limbs.upperArmR).toEqual([up.limbs.upperArmL[0], -up.limbs.upperArmL[1], up.limbs.upperArmL[2]]);
  });
  it('is kept in the file, and left as built until it does something', () => {
    const d = scene({ moves: [{ move: 'wave', start: 1, end: 48, speed: 1.5 }], watch: true, path: [[0, -2]] });
    const c = one(d), posed = withPose(c, 60, dragPose(c, poseOf(c, 60, 24), { at: [0, 0, 0], turn: 0 }, 'ankleR', [-0.3, -0.3, 0.3]));
    const back = parseScene(writeScene({ ...d, characters: [posed] })), b = one(back);
    expect(b.moves).toEqual(c.moves);
    expect([b.watch, b.path]).toEqual([true, [[0, -2]]]);
    expect(far(b.poses[0]!.pose.limbs.shinR, posed.poses[0]!.pose.limbs.shinR)).toBeLessThan(0.002);
    expect(one(parseScene(writeScene(scene()))).joints).toEqual(c.joints);
    const still = scene();
    expect(posedScene(still, 30)).toBe(still);
    expect(posedScene(d, 30, true)).toBe(d);
    // One whose group is gone goes with it.
    expect(parseScene(writeScene({ ...d, objects: d.objects.map(({ group: _, ...o }) => o) })).characters).toBeUndefined();
  });
  it('bends a sleeve at the elbow and carries a head whole', () => {
    const d = doing('wave'), at = posedCharacters(d, 40, ANIM), of = (x: SceneDoc, name: string) => x.objects.find((o) => o.name === name)!;
    expect(of(at, 'Head').kind).toBe('sphere');
    expect(of(at, 'Right sleeve').mesh!.positions).not.toEqual(of(d, 'Right sleeve').mesh!.positions);
    // The hand is at the end of its arm.
    expect(far(of(at, 'Hat').at, of(d, 'Hat').at)).toBeGreaterThan(0.005);
    const now = characterAt(d, one(d), 40, ANIM);
    const top = Math.max(...of(at, 'Right sleeve').mesh!.positions.filter((_, i) => i % 3 === 2));
    expect(Math.abs(top - now.joints.wristR[2])).toBeLessThan(0.12);
  });
  it('fits bones to shapes that have none, by where they are', () => {
    const d = scene(), points = d.objects.flatMap((o) => (o.mesh ? Array.from({ length: o.mesh.positions.length / 3 }, (_, i) => [0, 1, 2].map((k) => o.mesh!.positions[i * 3 + k]!) as Vec3) : [o.at]));
    const g = guessJoints(points), real = one(d).joints;
    expect(far(g.wristL, real.wristL)).toBeLessThan(0.15);
    expect(far(g.ankleR, real.ankleR)).toBeLessThan(0.1);
    expect(g.toeL[1]).toBeLessThan(g.ankleL[1]);
    expect(bodyOf(g).forward[1]).toBeCloseTo(-1, 5);
  });
  it('takes a hat put on it where it stands along with it', () => {
    const d = doing('look'), { bones, joints } = characterAt(d, one(d), 30, ANIM);
    const worn = putOn({ id: 'x', name: 'Cap', kind: 'cube', at: [joints.head[0], joints.head[1], joints.head[2] + 0.1], turn: [0, 0, 0], scale: [0.1, 0.1, 0.1], group: 'Explorer' }, bones, joints);
    const again = posedCharacters({ ...d, objects: [...d.objects, worn] }, 30, ANIM).objects.at(-1)!;
    expect(far(again.at, [joints.head[0], joints.head[1], joints.head[2] + 0.1])).toBeLessThan(1e-6);
  });
  it('puts moves one after another', () => {
    const a = withMove(one(scene()), 'walk', ANIM), b = withMove(a.character, 'wave', ANIM);
    expect(b.character.moves).toEqual([{ move: 'walk', start: 1, end: 73 }, { move: 'wave', start: 73, end: 121 }]);
  });
});

describe("characters with an animator's moves", () => {
  beforeAll(() => { const f = readFileSync(new URL('../../assets/people/moves.bin', import.meta.url)); setMoves(readMoves(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer)); });
  afterAll(() => setMoves(null));
  it('keeps every bone as long as it was built, and its feet out of the floor', () => {
    for (const move of MOVES) for (let f = 1; f < 120; f += 7) {
      const d = doing(move), c = one(d), now = characterAt(d, c, f, ANIM).joints;
      for (const [a, b] of BONE_PAIRS) expect(far(now[a], now[b])).toBeCloseTo(far(c.joints[a], c.joints[b]), 5);
      const low = Math.min(...(['ankleL', 'ankleR', 'toeL', 'toeR'] as const).map((k) => now[k][2] - c.joints[k][2]));
      expect(low, move).toBeGreaterThan(-0.05);
    }
  });
  it('plays them: a walk swings its arms, a sit bends its knees, a fall lies down', () => {
    const at = (move: MoveName, f: number) => { const d = doing(move); return characterAt(d, one(d), f, ANIM).joints; };
    const swing = Array.from({ length: 32 }, (_, f) => at('walk', f + 20)).map((j) => j.wristL[1] - j.shoulderL[1]);
    expect(Math.max(...swing) - Math.min(...swing)).toBeGreaterThan(0.1);
    const sat = at('sit', 90), up = at('stand', 90), lies = at('fall', 100);
    expect(sat.hips[2]).toBeLessThan(up.hips[2] * 0.85);
    expect(sat.kneeL[1]).toBeLessThan(sat.hipL[1] - 0.1);
    expect(lies.head[2]).toBeLessThan(0.6);
  });
  it('walks without its standing foot sliding', () => {
    for (const move of ['walk', 'run', 'sprint'] as const) {
      const d = doing(move), c = one(d); let slid = 0, frames = 0;
      for (let f = 20; f < 90; f++) {
        const a = characterAt(d, c, f, ANIM).joints, b = characterAt(d, c, f + 1, ANIM).joints;
        for (const k of ['toeL', 'toeR'] as const) if (a[k][2] - c.joints[k][2] < 0.01 && b[k][2] - c.joints[k][2] < 0.01) { slid += Math.abs(a[k][1] - b[k][1]); frames++; }
      }
      expect(frames).toBeGreaterThan(5);
      expect(slid / frames, move).toBeLessThan(0.03);
    }
  });
  it('goes from one to the next, and to a wave made by hand, without a jump', () => {
    const c = one(scene({ moves: [{ move: 'walk', start: 1, end: 49 }, { move: 'wave', start: 49, end: 97 }, { move: 'sit', start: 97, end: 140 }] }));
    let last = skeleton(c, poseOf(c, 2, 24), wayOf(c, 2, 24)).joints;
    for (let f = 2.5; f < 140; f += 0.5) {
      const now = skeleton(c, poseOf(c, f, 24), wayOf(c, f, 24)).joints;
      for (const k of JOINTS) expect(far(now[k], last[k]), `${k} at ${f}`).toBeLessThan(0.2);
      last = now;
    }
  });
  it('holds a hand where it is dragged in the middle of one', () => {
    const c = one(doing('walk')), way = { at: [0, 0, 0] as Vec3, turn: 0 }, pose = poseOf(c, 30, 24), to: Vec3 = [0.4, -0.2, 1.1];
    expect(far(skeleton(c, dragPose(c, pose, way, 'wristL', to), way).joints.wristL, to)).toBeLessThan(0.02);
    expect(far(skeleton(c, mirrored(mirrored(pose)), way).joints.wristL, skeleton(c, pose, way).joints.wristL)).toBeLessThan(1e-4);
  });
});
