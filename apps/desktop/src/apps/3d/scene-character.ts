/**
 * Characters: a group (scene-format.ts) with bones in it, that stands, walks and waves. A character's `joints` say
 * where its hips, elbows and knees are while it stands as it was built; its `moves` lie one after another on the
 * timeline and its `poses` hold it by hand at a frame. Nothing of its shapes is changed in the file: where they are at
 * a frame is worked out here (`posedCharacters`), so every look, picture and film has it the same.
 *
 * Moves are written as the way each limb points, not as turns from how the character was built, so the same walk fits
 * a figure built with its arms out, down or half way, tall or short.
 */
import { MAX_FRAME, type Animation } from './scene-anim';
import { faceNow, readTalk, talks, type FaceNow, type Talk } from './scene-speech';
import { comesLater, freshName, matrixOf, personIn, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { modifiedMesh } from './scene-modifiers';
import { clipAt, mixTurns, moveLibrary, type MoveLibrary } from './scene-moves';
import { bodyFor, lookOf, movedPart, peopleVersion, personKey, type Bone } from './scene-people';
import { heightAt } from './scene-places';
import { densify } from './scene-sculpt';
import { solidsVersion } from './scene-solids';
import { turnMatrix, turnOf } from './scene-turn';

export const JOINTS = ['hips', 'chest', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'handL', 'shoulderR', 'elbowR', 'wristR', 'handR', 'hipL', 'kneeL', 'ankleL', 'toeL', 'hipR', 'kneeR', 'ankleR', 'toeR'] as const;
export type Joint = (typeof JOINTS)[number];
export type Joints = Record<Joint, Vec3>;
/** Each bone from one joint to the next, and the bone it hangs from. */
const BONES: readonly { from: Joint; to: Joint; on: number }[] = [
  { from: 'hips', to: 'chest', on: -1 }, { from: 'chest', to: 'neck', on: 0 }, { from: 'neck', to: 'head', on: 1 },
  { from: 'chest', to: 'shoulderL', on: 0 }, { from: 'shoulderL', to: 'elbowL', on: 3 }, { from: 'elbowL', to: 'wristL', on: 4 }, { from: 'wristL', to: 'handL', on: 5 },
  { from: 'chest', to: 'shoulderR', on: 0 }, { from: 'shoulderR', to: 'elbowR', on: 7 }, { from: 'elbowR', to: 'wristR', on: 8 }, { from: 'wristR', to: 'handR', on: 9 },
  { from: 'hips', to: 'hipL', on: -1 }, { from: 'hipL', to: 'kneeL', on: 11 }, { from: 'kneeL', to: 'ankleL', on: 12 }, { from: 'ankleL', to: 'toeL', on: 13 },
  { from: 'hips', to: 'hipR', on: -1 }, { from: 'hipR', to: 'kneeR', on: 15 }, { from: 'kneeR', to: 'ankleR', on: 16 }, { from: 'ankleR', to: 'toeR', on: 17 },
];
/** Each bone's name in files other apps read, as Mixamo and most game engines name them, by where it starts. */
export const BONE_NAMES = ['Hips', 'Chest', 'Neck', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftHip', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightHip', 'RightUpLeg', 'RightLeg', 'RightFoot'] as const;
/** The bone each one hangs from, or -1. */
export const BONE_ON: readonly number[] = BONES.map((b) => b.on);
export const BONE_PAIRS: readonly (readonly [Joint, Joint])[] = BONES.map((b) => [b.from, b.to]);

/** The limbs a pose points: each a way [forward, to its left, up]. */
export const LIMBS = ['upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const;
export type Limb = (typeof LIMBS)[number];
const LIMB_BONE: Record<Limb, number> = { upperArmL: 4, lowerArmL: 5, handL: 6, upperArmR: 8, lowerArmR: 9, handR: 10, thighL: 12, shinL: 13, footL: 14, thighR: 16, shinR: 17, footR: 18 };

/** How a character holds itself: its trunk and head in degrees [bent forward, turned to its left, tipped to its left], its limbs by the way they point. */
export interface Pose {
  hips: Vec3; spine: Vec3; head: Vec3;
  /** How far off the floor its lower foot is, and how far its hips sway to its left, in leg lengths. */
  lift: number; sway: number;
  /** How far ahead of where they stand its hips are, in leg lengths; 0 when missing. */
  ahead?: number;
  /** Every bone's own turn, fingers and all, in a move an animator made (scene-moves.ts); its limbs still point as `limbs` has them. Never in the file. */
  full?: Float32Array;
  limbs: Record<Limb, Vec3>;
}
/** What it can do. `clip` is the animator's move it is played from, one or several after each other; `round` when it goes on and on. */
export interface MoveInfo { name: string; /** How long it is when first put on the timeline, in seconds. */ long: number; clip?: readonly string[]; round?: true }
const INFO = {
  stand: { name: 'Stand', long: 2, clip: ['Idle_Loop'], round: true },
  walk: { name: 'Walk', long: 3, clip: ['Walk_Loop'], round: true },
  run: { name: 'Run', long: 2, clip: ['Jog_Fwd_Loop'], round: true },
  sprint: { name: 'Sprint', long: 2, clip: ['Sprint_Loop'], round: true },
  sneak: { name: 'Sneak', long: 3, clip: ['Crouch_Fwd_Loop'], round: true },
  jump: { name: 'Jump', long: 2.2, clip: ['Jump_Start', 'Jump_Land'] },
  wave: { name: 'Wave', long: 2 },
  point: { name: 'Point', long: 2 },
  look: { name: 'Look round', long: 3 },
  talk: { name: 'Talk', long: 3, clip: ['Idle_Talking_Loop'], round: true },
  sit: { name: 'Sit', long: 3, clip: ['Sitting_Enter', 'Sitting_Idle_Loop'] },
  crouch: { name: 'Crouch', long: 2, clip: ['Crouch_Idle_Loop'], round: true },
  dance: { name: 'Dance', long: 4, clip: ['Dance_Loop'], round: true },
  pick: { name: 'Pick up', long: 0.9, clip: ['PickUp_Table'] },
  reach: { name: 'Reach out', long: 2, clip: ['Interact'] },
  push: { name: 'Push', long: 3, clip: ['Push_Loop'], round: true },
  kneel: { name: 'Fix, kneeling', long: 5, clip: ['Fixing_Kneeling'] },
  punch: { name: 'Punch', long: 1.8, clip: ['Punch_Jab', 'Punch_Cross'] },
  sword: { name: 'Swing a sword', long: 1.5, clip: ['Sword_Attack'] },
  roll: { name: 'Roll', long: 1.5, clip: ['Roll'] },
  swim: { name: 'Swim', long: 3, clip: ['Swim_Fwd_Loop'], round: true },
  fall: { name: 'Fall down', long: 2.4, clip: ['Death01'] },
} as const satisfies Record<string, MoveInfo>;
export type MoveName = keyof typeof INFO;
export const MOVES = Object.keys(INFO) as MoveName[];
export const infoOf = (move: MoveName): MoveInfo => INFO[move];
export const MOVE_NAMES = Object.fromEntries(MOVES.map((m) => [m, INFO[m].name])) as Record<MoveName, string>;
/** The moves that take it somewhere. */
export const goes = (move: MoveName): move is 'walk' | 'run' | 'sprint' | 'sneak' | 'swim' => move === 'walk' || move === 'run' || move === 'sprint' || move === 'sneak' || move === 'swim';

export interface Move { move: MoveName; start: number; end: number; /** Times as fast; 1 when missing. */ speed?: number; /** Which way it goes, in degrees to its left of how it was built. */ turn?: number }
export interface HeldPose { frame: number; pose: Pose }
export interface Character extends Talk {
  /** The group's name. */
  name: string;
  joints: Joints;
  moves: Move[];
  poses: HeldPose[];
  /** Seconds one move takes to become the next; 0.3 when missing. */
  blend?: number;
  /** A person (scene-people.ts): with nothing to do it stands easy, rather than as it was built. Never in the file. */
  person?: true;
  /** Its head follows the scene's camera. */
  watch?: true;
  /** Off the floor: it stays as high as it was built, rather than its lower foot standing where it stood. */
  float?: true;
  /** Places on the floor its walks and runs go by, from where it stands; without them it goes straight ahead. */
  path?: [number, number][];
}

// ---- Small sums ----
type M3 = Parameters<typeof turnOf>[0];
const ONE: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3, or: Vec3 = [0, 0, 1]): Vec3 => { const l = len(a); return l < 1e-9 ? or : times(a, 1 / l); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const onto = (m: M3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!)) as M3;
/** A turn by `angle` (radians) about the unit line `k`. */
function about(k: Vec3, angle: number): M3 {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c, [x, y, z] = k;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
/** The shortest turn from one way to another. */
function between(a: Vec3, b: Vec3): M3 {
  const u = unit(a), v = unit(b), k = cross(u, v), s = len(k), c = dot(u, v);
  if (s < 1e-9) return c > 0 ? ONE : about(unit(cross(u, Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI);
  return about(times(k, 1 / s), Math.atan2(s, c));
}

// ---- The body: which way it faces, and how long its limbs are ----
export interface Body { joints: Joints; forward: Vec3; left: Vec3; rest: Pose; upperLeg: number; lowerLeg: number; leg: number; foot: number; upperArm: number; lowerArm: number; hipsWide: number }
const UP: Vec3 = [0, 0, 1];
const bodies = new WeakMap<Joints, Body>();
export function bodyOf(joints: Joints): Body {
  const had = bodies.get(joints);
  if (had) return had;
  const j = joints;
  // It faces the way its toes point, or straight away from the line of its hips.
  const across = sub(j.hipL, j.hipR), toes = add(sub(j.toeL, j.ankleL), sub(j.toeR, j.ankleR));
  const straight = unit(cross([across[0], across[1], 0], UP), [0, -1, 0]);
  const forward = len([toes[0], toes[1], 0]) > 1e-3 * len(sub(j.head, j.ankleL)) && dot(toes, straight) !== 0 ? times(straight, Math.sign(dot(toes, straight))) : straight;
  const left = cross(UP, forward), way = (a: Joint, b: Joint): Vec3 => { const v = unit(sub(j[b], j[a]), [0, 0, -1]); return [dot(v, forward), dot(v, left), v[2]]; };
  const limbs = Object.fromEntries(LIMBS.map((l) => [l, way(BONES[LIMB_BONE[l]]!.from, BONES[LIMB_BONE[l]]!.to)])) as Record<Limb, Vec3>;
  const upperLeg = len(sub(j.kneeL, j.hipL)), lowerLeg = len(sub(j.ankleL, j.kneeL));
  const body: Body = { joints, forward, left, rest: { hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], lift: 0, sway: 0, limbs }, upperLeg, lowerLeg, leg: upperLeg + lowerLeg, foot: len(sub(j.toeL, j.ankleL)), upperArm: len(sub(j.elbowL, j.shoulderL)), lowerArm: len(sub(j.wristL, j.elbowL)), hipsWide: len(across) };
  bodies.set(joints, body);
  return body;
}

/** Two bones that reach `to` (from where the first starts), the joint between them bent towards `pole`. */
export function reach(to: Vec3, first: number, second: number, pole: Vec3): [Vec3, Vec3] {
  const way = unit(to, [0, 0, -1]), far = Math.min((first + second) * 0.9995, Math.max(Math.abs(first - second) * 1.0005 + 1e-6, len(to)));
  const side = unit(sub(pole, times(way, dot(pole, way))), Math.abs(way[0]) < 0.9 ? unit(sub([1, 0, 0], times(way, way[0]))) : [0, 1, 0]);
  const c = Math.min(1, Math.max(-1, (first * first + far * far - second * second) / (2 * first * far))), a = Math.acos(c);
  const upper = add(times(way, Math.cos(a)), times(side, Math.sin(a)));
  return [upper, unit(sub(times(way, far), times(upper, first)))];
}

// ---- The moves ----
const side = (s: 'L' | 'R') => (s === 'L' ? 1 : -1);
const wave = (t: number) => Math.sin(t * Math.PI * 2);

/** Standing easy: arms down by the sides, breathing. */
function stand(b: Body, t: number): Pose {
  const breath = wave(t / 3.6), limbs = { ...b.rest.limbs };
  for (const s of ['L', 'R'] as const) {
    const o = side(s);
    limbs[`upperArm${s}`] = unit([0.02, o * (0.24 + 0.02 * breath), -1]);
    limbs[`lowerArm${s}`] = unit([0.22, o * 0.1, -1]);
    limbs[`hand${s}`] = unit([0.2, o * 0.02, -1]);
    limbs[`thigh${s}`] = unit([0.02, o * 0.05, -1]);
    limbs[`shin${s}`] = unit([-0.03, o * 0.03, -1]);
  }
  return { hips: [0, 0, 0], spine: [1 + breath, 0, 0], head: [-breath, 0, 0], lift: 0, sway: 0, limbs };
}

/** Walking and running are one gait: a foot stands while the body goes over it, then swings through. */
interface Gait { cycle: number; stride: number; stands: number; height: number; step: number; lean: number; swing: number; elbow: number; bounce: number }
const GAITS: Record<'walk' | 'run', Gait> = {
  walk: { cycle: 1.05, stride: 0.72, stands: 0.6, height: 0.965, step: 0.13, lean: 3, swing: 0.45, elbow: 0.35, bounce: 0.012 },
  run: { cycle: 0.66, stride: 0.72, stands: 0.36, height: 0.93, step: 0.42, lean: 12, swing: 0.8, elbow: 1.5, bounce: 0.05 },
};
/** How far a gait goes in a second, in leg lengths: just as far as the standing foot goes back under the body. */
const paceOf = (g: Gait) => g.stride / (g.stands * g.cycle);
/** The same for an animator's move, or ours while those are read. */
export const paceFor = (move: 'walk' | 'run' | 'sprint' | 'sneak' | 'swim'): number => (move === 'swim' ? 1.2 : moveLibrary()?.clips.get(INFO[move].clip[0])?.pace ?? paceOf(GAITS[move === 'walk' || move === 'sneak' ? 'walk' : 'run']));
function gait(b: Body, t: number, g: Gait): Pose {
  const pose = stand(b, t), leg = b.leg;
  let lowest = Infinity;
  for (const s of ['L', 'R'] as const) {
    const o = side(s), p = (((t / g.cycle + (s === 'L' ? 0 : 0.5)) % 1) + 1) % 1, on = p < g.stands, u = on ? p / g.stands : (p - g.stands) / (1 - g.stands);
    // The foot is flat while it stands, its toes down as it leaves and up as it lands; its heel comes up as it rolls over them.
    const rest = b.rest.limbs[`foot${s}`], tip = on ? 0.3 * (1 - smooth(u * 5)) - 0.35 * smooth((u - 0.7) / 0.3) : -0.35 - 0.25 * Math.sin(Math.PI * Math.min(1, u * 2)) + 0.65 * smooth((u - 0.3) / 0.7);
    const foot = unit([rest[0], rest[1], rest[2] + tip]), roll = Math.max(0, rest[2] - foot[2]) * b.foot / leg;
    const f = on ? g.stride * (0.5 - u) : g.stride * (smooth(u) - 0.5), up = roll + (on ? 0 : g.step * Math.sin(Math.PI * u) * (1 - 0.35 * u));
    const [thigh, shin] = reach([f * leg, 0, (up - g.height) * leg], b.upperLeg, b.lowerLeg, [1, o * 0.04, 0.1]);
    pose.limbs[`thigh${s}`] = thigh;
    pose.limbs[`shin${s}`] = shin;
    pose.limbs[`foot${s}`] = foot;
    lowest = Math.min(lowest, up - roll);
    // The arm goes with the other leg.
    const a = -Math.cos((p - g.stands / 2 + 0.25) * Math.PI * 2 - Math.PI / 2) * g.swing;
    pose.limbs[`upperArm${s}`] = unit([a, o * 0.22, -1]);
    pose.limbs[`lowerArm${s}`] = unit(add([a, o * 0.1, -1], times([1, -o * 0.12, 0.75], g.elbow * (1 + 0.4 * a))));
    pose.limbs[`hand${s}`] = pose.limbs[`lowerArm${s}`];
  }
  const twist = wave(t / g.cycle);
  pose.hips = [g.lean * 0.4, 4 * twist, 0];
  pose.spine = [g.lean, -9 * twist, 0];
  pose.head = [-g.lean * 1.1, 5 * twist, 0];
  pose.sway = 0.02 * Math.sin((t / g.cycle - g.stands / 2 + 0.25) * Math.PI * 2);
  // Both feet are off the floor for a moment when it runs.
  pose.lift = Math.max(0, lowest) * leg > 0 ? lowest * 0.5 + g.bounce : 0;
  return pose;
}

/** Its right hand open, or one finger of it out, in a move worked out here over an animator's way of standing. */
function open(p: Pose, which: RegExp): Pose {
  const lib = p.full ? moveLibrary() : null, hand = lib ? lib.bones.indexOf('hand.R') * 4 : 0;
  if (!lib) return p;
  const full = new Float32Array(p.full!);
  lib.bones.forEach((name, i) => { if (name.endsWith('.R') && which.test(name)) full.copyWithin(i * 4, hand, hand + 4); });
  return { ...p, full };
}
/** The moves as they are worked out here, while the animator's are being read; one with none stands. */
const DOES: Partial<Record<MoveName, (b: Body, t: number) => Pose>> = {
  stand,
  walk: (b, t) => gait(b, t, GAITS.walk),
  run: (b, t) => gait(b, t, GAITS.run),
  wave: (b, t) => {
    const p = easy(b, t), w = wave(t * 1.5);
    p.limbs.upperArmR = unit([0.1, -1, 0.12]);
    p.limbs.lowerArmR = unit([0.12, -0.4 - 0.42 * w, 1]);
    p.limbs.handR = unit([0.08, -0.32 - 0.75 * w, 1]);
    p.spine = [0, -4, 5];
    p.head = [0, -6, 4 + 2 * w];
    return open(p, /^(f_|thumb)/);
  },
  sit: (b, t) => {
    const p = stand(b, t);
    for (const s of ['L', 'R'] as const) {
      const o = side(s);
      p.limbs[`thigh${s}`] = unit([1, o * 0.12, -0.04]);
      p.limbs[`shin${s}`] = unit([0.06, 0, -1]);
      p.limbs[`upperArm${s}`] = unit([0.42, o * 0.2, -1]);
      p.limbs[`lowerArm${s}`] = unit([1, -o * 0.1, -0.35]);
      p.limbs[`hand${s}`] = unit([1, -o * 0.05, -0.2]);
    }
    p.spine = [4 + p.spine[0], 0, 0];
    return p;
  },
  jump: (b, t) => {
    // Down, up, through the air and down again, 1.2 seconds each time.
    const u = ((t % 1.2) + 1.2) % 1.2, p = stand(b, 0), air = Math.min(1, Math.max(0, (u - 0.38) / 0.44));
    const down = u < 0.38 ? smooth(u / 0.26) * (1 - smooth((u - 0.26) / 0.12)) : u > 0.82 ? smooth((u - 0.82) / 0.08) * (1 - smooth((u - 0.92) / 0.26)) * 0.8 : 0;
    const flying = 4 * air * (1 - air), up = u < 0.26 ? -down : u < 0.82 ? smooth((u - 0.26) / 0.14) : 1 - smooth((u - 0.82) / 0.3);
    for (const s of ['L', 'R'] as const) {
      const o = side(s), [thigh, shin] = reach([0.05 * b.leg * down, o * 0.03 * b.leg, -(0.985 - 0.33 * down - 0.14 * flying) * b.leg], b.upperLeg, b.lowerLeg, [1, o * 0.15, 0]);
      p.limbs[`thigh${s}`] = thigh;
      p.limbs[`shin${s}`] = shin;
      p.limbs[`foot${s}`] = unit(add(b.rest.limbs[`foot${s}`], [0, 0, -1.1 * flying]));
      p.limbs[`upperArm${s}`] = unit(up < 0 ? [up * 0.9, o * 0.3, -1] : mix3([0.05, o * 0.25, -1], [0.3, o * 0.75, 0.9], up));
      p.limbs[`lowerArm${s}`] = unit(up < 0 ? [up * 0.6, o * 0.15, -1] : mix3([0.2, o * 0.1, -1], [0.2, o * 0.35, 1], up));
      p.limbs[`hand${s}`] = p.limbs[`lowerArm${s}`];
    }
    p.spine = [22 * down, 0, 0];
    p.head = [-16 * down - 8 * flying, 0, 0];
    p.lift = 0.42 * flying;
    return p;
  },
  dance: (b, t) => {
    // Two beats a second: hips from side to side, knees giving on the beat, arms up in turn.
    const p = stand(b, t), beat = wave(t), dip = Math.abs(Math.cos(t * Math.PI * 2)), other = wave(t / 2);
    for (const s of ['L', 'R'] as const) {
      const o = side(s), up = smooth(0.5 + 0.9 * o * wave(t / 4)), [thigh, shin] = reach([0, (o * 0.1 - 0.13 * beat) * b.leg, -(0.965 - 0.07 * dip) * b.leg], b.upperLeg, b.lowerLeg, [1, o * 0.5, 0]);
      p.limbs[`thigh${s}`] = thigh;
      p.limbs[`shin${s}`] = shin;
      p.limbs[`upperArm${s}`] = unit(mix3([0.2, o * 0.75, -0.75], [0.25, o * 0.7, 0.75], up));
      p.limbs[`lowerArm${s}`] = unit(mix3([1, -o * (0.3 + 0.3 * beat), 0.1], [0.3, o * 0.3 * beat, 1], up));
      p.limbs[`hand${s}`] = p.limbs[`lowerArm${s}`];
    }
    p.sway = 0.13 * beat;
    p.hips = [0, 8 * other, -7 * beat];
    p.spine = [4, -14 * other, 11 * beat];
    p.head = [5 * dip, 10 * other, -6 * beat];
    return p;
  },
  point: (b, t) => {
    const p = easy(b, t);
    p.limbs.upperArmR = unit([1, -0.28, 0.02]);
    p.limbs.lowerArmR = unit([1, -0.02, 0.08]);
    p.limbs.handR = unit([1, 0, 0.05]);
    p.spine = [2, 10, 0];
    p.head = [-2, -8, 0];
    return open(p, /^f_index/);
  },
  look: (b, t) => {
    const p = easy(b, t), w = wave(t / 3), to = Math.sign(w) * smooth(Math.abs(w) * 1.6);
    p.spine = [2, 12 * to, 0];
    p.head = [-3 - 4 * Math.abs(to), 48 * to, 0];
    return p;
  },
};

// ---- The animator's moves on a body of any build ----
/** The figure's bone each of these is, and whether the body's own is lined up with it at rest (its trunk and its feet stand as they are). */
const CLIP_BONES: readonly { name: string; line?: string }[] = [
  { name: 'spine.002' }, { name: 'spine.003' }, { name: 'head' },
  ...(['L', 'R'] as const).flatMap((s) => [{ name: `shoulder.${s}` }, { name: `upper_arm.${s}`, line: `forearm.${s}` }, { name: `forearm.${s}`, line: `hand.${s}` }, { name: `hand.${s}`, line: `f_middle.01.${s}` }]),
  ...(['L', 'R'] as const).flatMap((s) => [{ name: 'hips' }, { name: `thigh.${s}`, line: `shin.${s}` }, { name: `shin.${s}`, line: `foot.${s}` }, { name: `foot.${s}` }]),
];
const quatOf = (m: M3): [number, number, number, number] => {
  const t = m[0] + m[4] + m[8], k = [t, m[0] - m[4] - m[8], m[4] - m[0] - m[8], m[8] - m[0] - m[4]], big = k.indexOf(Math.max(...k)), v = Math.sqrt(Math.max(0, k[big]! + 1)) / 2, f = 0.25 / (v || 1);
  const x = (m[7] - m[5]) * f, y = (m[2] - m[6]) * f, z = (m[3] - m[1]) * f, xy = (m[1] + m[3]) * f, xz = (m[2] + m[6]) * f, yz = (m[5] + m[7]) * f;
  return big === 0 ? [x, y, z, v] : big === 1 ? [v, xy, xz, x] : big === 2 ? [xy, v, yz, y] : [xz, yz, v, z];
};
const matrixOfQuat = (q: ArrayLike<number>, i: number): M3 => {
  const x = q[i]!, y = q[i + 1]!, z = q[i + 2]!, w = q[i + 3]!;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
};
const over = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
/** From the figure's axes (facing -y) to the body's own. */
const facingOf = (b: Body): M3 => [b.left[0], -b.forward[0], 0, b.left[1], -b.forward[1], 0, 0, 0, 1];
/** What lines the body's bones up with the figure's at rest, in the figure's axes. */
const linedUp = new WeakMap<Body, { of: MoveLibrary; lines: M3[]; at: number[] }>();
function lines(b: Body, lib: MoveLibrary) {
  const had = linedUp.get(b);
  if (had?.of === lib) return had;
  const back = over(facingOf(b)), made = {
    of: lib, at: CLIP_BONES.map((c) => lib.bones.indexOf(c.name) * 4),
    lines: CLIP_BONES.map((c, i) => (c.line ? between(onto(back, sub(b.joints[BONES[i]!.to], b.joints[BONES[i]!.from])), sub(lib.rest[c.line]!, lib.rest[c.name]!)) : ONE)),
  };
  linedUp.set(b, made);
  return made;
}
/** How each of the body's bones is turned from how it was built, before it is turned to go anywhere. */
function turnsIn(b: Body, lib: MoveLibrary, full: Float32Array): M3[] {
  const F = facingOf(b), back = over(F), L = lines(b, lib);
  return L.lines.map((line, i) => mul(mul(F, mul(matrixOfQuat(full, L.at[i]!), line)), back));
}
/** The figure's bones as they would be in a pose that has none of its own: what it lacks goes with the bone it hangs from. */
function fullOf(b: Body, lib: MoveLibrary, pose: Pose): Float32Array {
  if (pose.full) return pose.full;
  const { bones } = skeleton({ joints: b.joints }, pose, { at: [0, 0, 0], turn: 0 }), F = facingOf(b), back = over(F), L = lines(b, lib), out = new Float32Array(lib.bones.length * 4), had = new Map<string, readonly number[]>();
  L.lines.forEach((line, i) => had.set(CLIP_BONES[i]!.name, quatOf(mul(mul(back, mul(bones[i]!.turn, F)), over(line)))));
  // Its fingers curl as they do when it stands easy.
  const easy = clipAt(lib, lib.clips.get('Idle_Loop')!, 0, true).turns, quat = (name: string) => matrixOfQuat(easy, lib.bones.indexOf(name) * 4);
  lib.bones.forEach((name, i) => {
    const side = name.slice(-2), finger = /^(f_|thumb)/.test(name) ? had.get(`hand${side}`) : undefined;
    if (finger) { out.set(quatOf(mul(matrixOfQuat(finger, 0), mul(over(quat(`hand${side}`)), quat(name)))), i * 4); return; }
    const of = had.get(name) ?? had.get(/^toe/.test(name) ? `foot${side}` : name === 'neck' ? 'spine.003' : name === 'spine.001' ? 'spine.002' : 'hips')!;
    out.set(of, i * 4);
  });
  return out;
}
/** The way every limb points when its bones are turned so. */
function limbsOf(b: Body, turns: readonly M3[]): Record<Limb, Vec3> {
  return Object.fromEntries(LIMBS.map((l) => { const i = LIMB_BONE[l], v = unit(onto(turns[i]!, sub(b.joints[BONES[i]!.to], b.joints[BONES[i]!.from]))); return [l, [dot(v, b.forward), dot(v, b.left), v[2]]]; })) as Record<Limb, Vec3>;
}
export const clipLong = (lib: MoveLibrary, name: string) => (lib.clips.get(name)!.frames - 1) / lib.fps;
/** How someone stands who waits or talks: more on one leg, the other eased out, toes a little apart. Facing -y, left +x. */
const EASED: Record<'L' | 'R', { thigh: Vec3; shin: Vec3; out: number }> = {
  L: { thigh: [0.03, -0.01, -1], shin: [0.015, 0.03, -1], out: 0.12 },
  R: { thigh: [-0.09, -0.13, -1], shin: [-0.05, 0.1, -1], out: -0.32 },
};
/**
 * The animator's figure stands as in a fighting game, legs apart and fists half made. Here only its trunk and arms are
 * kept, breathing as they do: it stands on straight legs, its hands hang open, and its hips are nearly square.
 */
function settled(lib: MoveLibrary, turns: Float32Array, idle: boolean): Float32Array {
  const out = turns.slice(), at = (name: string) => lib.bones.indexOf(name) * 4, give = (name: string, m: M3) => out.set(quatOf(m), at(name)), square = new Float32Array([0, 0, 0, 1]);
  const ease = (name: string, to: Float32Array, t: number) => out.set(mixTurns(out.slice(at(name), at(name) + 4), to, t), at(name));
  for (const [name, t] of [['hips', 0.8], ['spine.001', 0.6], ['spine.002', 0.4], ['spine.003', 0.4], ['neck', 0.6], ['head', idle ? 0.8 : 0.4]] as const) ease(name, square, t);
  for (const s of ['L', 'R'] as const) {
    const e = EASED[s], yaw = about([0, 0, 1], e.out), way = (from: string, to: string, v: Vec3) => mul(between(unit(sub(lib.rest[`${to}.${s}`]!, lib.rest[`${from}.${s}`]!)), unit(v)), yaw);
    give(`thigh.${s}`, way('thigh', 'shin', e.thigh));
    give(`shin.${s}`, way('shin', 'foot', e.shin));
    give(`foot.${s}`, yaw);
    give(`toe.${s}`, yaw);
    if (idle) for (const name of lib.bones) if (name.endsWith(`.${s}`) && /^(f_|thumb)/.test(name)) ease(name, out.slice(at(`hand.${s}`), at(`hand.${s}`) + 4), /^thumb/.test(name) ? 0.3 : 0.55);
  }
  return out;
}
/** An animator's move on this body `t` seconds in, or null when there is none (yet). */
function played(b: Body, move: MoveName, t: number): Pose | null {
  const info = infoOf(move), lib = info.clip ? moveLibrary() : null;
  if (!lib || !info.clip) return null;
  let at = t, k = 0;
  // One after another; the last goes on, round and round if it is a loop. A jump starts again.
  if (move === 'jump') { const all = info.clip.reduce((n, c) => n + clipLong(lib, c), 0); at = ((t % all) + all) % all; }
  while (k + 1 < info.clip.length && at >= clipLong(lib, info.clip[k]!)) at -= clipLong(lib, info.clip[k++]!);
  return clipPose(b, lib, info.clip[k]!, at, move === 'stand' || move === 'talk' ? move : null);
}
/** One of the animator's clips on this body `t` seconds in; someone who waits or talks stands easier than the animator had it. */
export function clipPose(b: Body, lib: MoveLibrary, name: string, t: number, stands: 'stand' | 'talk' | null = null): Pose {
  const still = clipAt(lib, lib.clips.get(name)!, t, name.endsWith('_Loop')), full = stands ? settled(lib, still.turns, stands === 'stand') : still.turns;
  return { hips: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], lift: stands ? 0 : still.low, sway: stands ? 0 : still.hips[0], ahead: stands ? 0 : -still.hips[1], full, limbs: limbsOf(b, turnsIn(b, lib, full)) };
}
const easy = (b: Body, t: number): Pose => played(b, 'stand', t) ?? stand(b, t);
export const doing = (b: Body, move: MoveName, t: number): Pose => played(b, move, t) ?? (DOES[move] ?? stand)(b, t);

/** A limb part of the way round from one way to another, at an even speed; to the opposite one it goes round by the front. */
function swing(a: Vec3, b: Vec3, t: number): Vec3 {
  const c = Math.min(1, Math.max(-1, dot(a, b)));
  if (c < -0.99) { const by = unit(add(mix3(a, b, 0.5), [1, 0, 0])); return t < 0.5 ? swing(a, by, t * 2) : swing(by, b, t * 2 - 1); }
  const angle = Math.acos(c), s = Math.sin(angle);
  return s < 1e-6 ? b : add(times(a, Math.sin((1 - t) * angle) / s), times(b, Math.sin(t * angle) / s));
}
/** One pose part of the way to another. */
export function mixPose(a: Pose, b: Pose, t: number, body: Body | null = null): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const lib = a.full || b.full ? moveLibrary() : null, full = !lib ? undefined : a.full && b.full ? mixTurns(a.full, b.full, t) : body ? mixTurns(fullOf(body, lib, a), fullOf(body, lib, b), t) : undefined;
  // Turned bone by bone, its limbs go with their bones; a limb held by hand goes its own way round.
  return {
    ...(full ? { full } : {}), ...(a.ahead || b.ahead ? { ahead: lerp(a.ahead ?? 0, b.ahead ?? 0, t) } : {}),
    hips: mix3(a.hips, b.hips, t), spine: mix3(a.spine, b.spine, t), head: mix3(a.head, b.head, t), lift: lerp(a.lift, b.lift, t), sway: lerp(a.sway, b.sway, t),
    limbs: Object.fromEntries(LIMBS.map((l) => [l, swing(a.limbs[l], b.limbs[l], t)])) as Record<Limb, Vec3>,
  };
}

export const blendOf = (c: Pick<Character, 'blend'>) => c.blend ?? 0.3;
/** The move that is on at a frame. */
export const moveAt = (c: Character, frame: number): Move | null => [...c.moves].reverse().find((m) => frame >= m.start && frame < m.end) ?? null;

/** How it holds itself at a frame, from its held poses and the moves over them. */
export function poseOf(c: Character, frame: number, fps: number): Pose {
  const b = bodyOf(c.joints), held = c.poses;
  let pose = b.rest;
  if (held.length) {
    const i = held.findIndex((h) => h.frame > frame);
    pose = i === 0 ? held[0]!.pose : i < 0 ? held.at(-1)!.pose : mixPose(held[i - 1]!.pose, held[i]!.pose, smooth((frame - held[i - 1]!.frame) / (held[i]!.frame - held[i - 1]!.frame)), b);
  } else if (c.moves.length || c.person) pose = easy(b, frame / fps);
  const over = Math.max(1e-6, blendOf(c) * fps);
  c.moves.forEach((m, i) => {
    if (frame < m.start) return;
    const next = c.moves[i + 1], followed = next && next.start <= m.end + 1;
    // The first one is there from its first frame when the film starts on it.
    const come = i === 0 && !held.length ? 1 : smooth((frame - m.start) / over), go = frame <= m.end || followed ? 1 : 1 - smooth((frame - m.end) / over);
    if (come * go > 0) pose = mixPose(pose, doing(b, m.move, ((frame - m.start) / fps) * (m.speed ?? 1)), come * go, b);
  });
  // A pose held by hand in the middle of a move is come to and left again, and the move goes on.
  const moving = moveAt(c, frame);
  if (moving && held.length) {
    const near = held.filter((h) => h.frame >= moving.start && h.frame <= moving.end).sort((x, y) => Math.abs(x.frame - frame) - Math.abs(y.frame - frame))[0];
    if (near) pose = mixPose(pose, near.pose, smooth(1 - Math.abs(near.frame - frame) / over), b);
  }
  return pose;
}

/** Where a body like this has its joints, `t` seconds into a move. */
export const moveInPlace = (joints: Joints, move: MoveName, t: number): Joints => skeleton({ joints }, doing(bodyOf(joints), move, t), { at: [0, 0, 0], turn: 0 }).joints;

/** Where its moves have taken it by a frame, and how far round it has turned (degrees). */
export function wayOf(c: Character, frame: number, fps: number): { at: Vec3; turn: number } {
  const b = bodyOf(c.joints), over = Math.max(1e-6, blendOf(c) * fps);
  let at: Vec3 = [0, 0, 0], turn = 0, walked = 0;
  c.moves.forEach((m, i) => {
    if (frame < m.start) return;
    const from = turn, to = m.turn ?? 0;
    turn = lerp(from, to, i === 0 ? 1 : smooth((frame - m.start) / over));
    if (!goes(m.move)) return;
    // As fast as its feet go, getting going and slowing down as the moves blend.
    const eased = (n: number) => { const u = Math.min(1, Math.max(0, n / over)); return over * (u ** 3 - u ** 4 / 2) + Math.max(0, n - over); };
    const n = frame - m.start, gone = (i === 0 && !c.poses.length ? n : eased(n)) - eased(frame - m.end);
    const r = (to * Math.PI) / 180, pace = paceFor(m.move) * b.leg * (m.speed ?? 1);
    walked += (gone / fps) * pace;
    at = add(at, times(add(times(b.forward, Math.cos(r)), times(b.left, Math.sin(r))), (gone / fps) * pace));
  });
  if (c.path?.length) {
    // Along its path: as far as its feet have gone, facing the way it goes there.
    const line = pathOf(c), here = along(line, walked), ahead = along(line, walked + 0.25 * b.leg), back = along(line, walked - 0.25 * b.leg), d = sub(ahead, back);
    return { at: sub(here, line[0]!), turn: (Math.atan2(dot(d, b.left), dot(d, b.forward)) * 180) / Math.PI };
  }
  return { at, turn };
}

/** The same in its scene: on ground where things grow (scene-places.ts) its feet follow that, uphill and down. */
export function wayIn(doc: SceneDoc, c: Character, frame: number, anim: Pick<Animation, 'fps'>): { at: Vec3; turn: number } {
  const way = wayOf(c, frame, anim.fps), j = c.joints, high = heightAt(doc, j.hips[0] + way.at[0], j.hips[1] + way.at[1]);
  return high === null ? way : { ...way, at: [way.at[0], way.at[1], way.at[2] + high - floorOf(j)] };
}
/** How high the floor was where it was built: a little under its ankles. */
const floorOf = (j: Joints) => { const ankle = Math.min(j.ankleL[2], j.ankleR[2]); return ankle - 0.06 * (j.head[2] - ankle); };

/** Its path as a line of short steps, smooth through its places, from under its hips. */
export function pathOf(c: Pick<Character, 'joints' | 'path'>): Vec3[] {
  const j = c.joints.hips, P: Vec3[] = [[j[0], j[1], 0], ...(c.path ?? []).map((p): Vec3 => [p[0], p[1], 0])], out: Vec3[] = [P[0]!];
  for (let i = 0; i + 1 < P.length; i++) {
    const p1 = P[i]!, p2 = P[i + 1]!, p0 = P[i - 1] ?? sub(times(p1, 2), p2), p3 = P[i + 2] ?? sub(times(p2, 2), p1);
    for (let s = 1; s <= 16; s++) {
      const t = s / 16;
      out.push([0, 1, 2].map((k) => 0.5 * (2 * p1[k]! + (p2[k]! - p0[k]!) * t + (2 * p0[k]! - 5 * p1[k]! + 4 * p2[k]! - p3[k]!) * t * t + (3 * p1[k]! - p0[k]! - 3 * p2[k]! + p3[k]!) * t ** 3)) as Vec3);
    }
  }
  return out;
}
/** The place `d` metres along a line; past either end it goes on straight. */
function along(line: readonly Vec3[], d: number): Vec3 {
  let left = d;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, l = len(sub(b, a));
    if ((left <= l || i + 2 === line.length) && l > 1e-9) return add(a, times(sub(b, a), left / l));
    left -= l;
  }
  return line.at(-1)!;
}

/** Where a bone is: a point of the character as built goes to `p + turn · (point - from)`. */
interface Placed { from: Vec3; p: Vec3; turn: M3 }
const rad = Math.PI / 180;

/** Every bone where the pose has it, and the joints with them. */
export function skeleton(c: Pick<Character, 'joints' | 'float'>, pose: Pose, way: { at: Vec3; turn: number }, watch: Vec3 | null = null): { bones: Placed[]; joints: Joints } {
  const b = bodyOf(c.joints), j = c.joints, H = about(UP, way.turn * rad);
  const world = (v: Vec3): Vec3 => onto(H, add(add(times(b.forward, v[0]), times(b.left, v[1])), times(UP, v[2])));
  // Bent forward, turned to its left, tipped to its left, as the body itself stands.
  const bend = ([x, y, z]: Vec3): M3 => mul(mul(about(UP, y * rad), about(b.left, x * rad)), about(b.forward, z * -rad));
  const bones: Placed[] = [], turns: M3[] = [];
  const hips = mul(H, bend(pose.hips)), spine = mul(hips, bend(pose.spine));
  const lib = pose.full ? moveLibrary() : null, own = lib ? turnsIn(b, lib, pose.full!).map((t) => mul(H, t)) : null, back = over(H);
  // What it is bent on top of its move: its hips, then its trunk with them, then its head with that.
  const more = own && { hips: mul(hips, back), trunk: mul(spine, back), head: mul(mul(spine, bend(pose.head)), back) };
  const joints = { hips: add(add(j.hips, way.at), add(times(onto(H, b.left), pose.sway * b.leg), times(onto(H, b.forward), (pose.ahead ?? 0) * b.leg))) } as Joints;
  BONES.forEach((bone, i) => {
    const p = joints[bone.from], rest = sub(j[bone.to], j[bone.from]), on = i === 0 || i === 11 || i === 15 ? hips : turns[bone.on]!;
    let turn = own ? mul(i === 2 ? more!.head : i < 11 ? more!.trunk : more!.hips, own[i]!) : i === 0 ? spine : i === 2 ? mul(on, bend(pose.head)) : on;
    const limb = LIMBS.find((l) => LIMB_BONE[l] === i);
    if (limb) turn = own ? mul(between(onto(own[i]!, rest), world(pose.limbs[limb])), own[i]!) : mul(between(onto(on, rest), world(pose.limbs[limb])), on);
    if (i === 2 && watch) {
      // Its head turns to what it watches, as far as a neck goes.
      const to = unit(sub(watch, joints.neck)), now = onto(turn, b.forward), all = between(now, to), angle = Math.acos(Math.min(1, Math.max(-1, dot(now, to))));
      const line: Vec3 = [all[7] - all[5], all[2] - all[6], all[3] - all[1]];
      if (angle > 1e-3 && len(line) > 1e-6) turn = mul(about(unit(line), Math.min(angle, 60 * rad)), turn);
    }
    turns.push(turn);
    bones.push({ from: j[bone.from], p, turn });
    joints[bone.to] = add(p, onto(turn, rest));
  });
  // Down or up until its lower foot is on the floor it was built on (or the ground its way has under it), or as far over it as the move has it.
  const low = Math.min(...(['ankleL', 'ankleR', 'toeL', 'toeR'] as const).map((k) => joints[k][2] - j[k][2])) - way.at[2], up: Vec3 = [0, 0, pose.lift * b.leg - (c.float ? 0 : low)];
  for (const k of JOINTS) joints[k] = add(joints[k], up);
  for (const bone of bones) bone.p = add(bone.p, up);
  return { bones, joints };
}

// ---- Its shapes on its bones ----
interface Skin { /** A person's own bones, as built, in the world: `bones` are among these. */ own?: readonly Bone[]; /** Rigid on one bone. */ bone?: number; /** Or bent: its corners as built, in the world, and for each up to four bones and how much each holds it. */ mesh?: NonNullable<SceneObject['mesh']>; bones?: Uint8Array; holds?: Float32Array; /** Its corners as built, from its own middle: what its surface's pattern goes by. */ rest?: Float32Array }
const far = (p: Vec3, a: Vec3, b: Vec3) => { const d = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(p, a), d) / (dot(d, d) || 1))); return len(sub(p, add(a, times(d, t)))); };
/** How thick the body is round a bone, next to its trunk: what is as near to an arm as to the trunk is the trunk's. */
const THICK = BONES.map((b) => (/^(elbow|wrist|hand|ankle|toe)/.test(b.to) ? 0.4 : /^knee/.test(b.to) ? 0.6 : 1));
const nextTo = (a: number, b: number) => a === b || BONES[a]!.from === BONES[b]!.to || BONES[a]!.to === BONES[b]!.from || BONES[a]!.from === BONES[b]!.from;
const skins = new WeakMap<Joints, Map<string, { of: SceneObject; made: number; skin: Skin }>>();
const sameShape = (a: SceneObject, b: SceneObject) => a.kind === b.kind && a.mesh === b.mesh && a.person?.part === b.person?.part && (!a.person || personKey(a.person.who) === personKey(b.person!.who)) && JSON.stringify([a.at, a.turn, a.scale, a.modifiers, a.letters]) === JSON.stringify([b.at, b.turn, b.scale, b.modifiers, b.letters]);

function skinOf(joints: Joints, o: SceneObject): Skin {
  let of = skins.get(joints);
  if (!of) skins.set(joints, of = new Map());
  // A join or a cut is worked out in its own time: its shape is asked for again once it is in.
  const had = of.get(o.id), made = o.person ? peopleVersion() : comesLater(o) ? solidsVersion() : 0;
  if (had && had.made === made && (had.of === o || sameShape(had.of, o))) return had.skin;
  const skin = fit(joints, o);
  of.set(o.id, { of: o, made, skin });
  return skin;
}
/** A part of a person hangs on its bones as its file says. */
function fitted(o: SceneObject): Skin {
  const body = bodyFor(o.person!.who), part = body?.parts.get(o.person!.part);
  if (!part) return { bone: 0 };
  const M = matrixOf(o), at = (p: ArrayLike<number>, i = 0): Vec3 => [0, 1, 2].map((k) => M[k]! * p[i]! + M[4 + k]! * p[i + 1]! + M[8 + k]! * p[i + 2]! + M[12 + k]!) as Vec3, P = part.mesh.positions, positions = new Array<number>(P.length);
  for (let i = 0; i < P.length; i += 3) { const p = at(P, i); positions[i] = p[0]; positions[i + 1] = p[1]; positions[i + 2] = p[2]; }
  return { mesh: { ...part.mesh, positions }, bones: part.bones, holds: part.holds, own: body!.bones.map((b) => ({ ...b, from: at(b.from), to: at(b.to) })) };
}
/** For each of a person's bones: the character's bone it goes with, the one of the animator's figure it is, and whether it is that very bone. */
const OWN: Record<string, { on: number; clip: string; same?: true }> = {
  Root: { on: 11, clip: 'hips' }, pelvis: { on: 11, clip: 'hips' }, spine_01: { on: 0, clip: 'spine.001' }, spine_02: { on: 0, clip: 'spine.002' }, spine_03: { on: 1, clip: 'spine.003', same: true }, neck_01: { on: 1, clip: 'neck' }, head: { on: 2, clip: 'head' },
  ...Object.fromEntries((['L', 'R'] as const).flatMap((s, k) => [
    ...([['clavicle', 3, 'shoulder'], ['upperarm', 4, 'upper_arm', true], ['lowerarm', 5, 'forearm', true], ['hand', 6, 'hand', true]] as const).map(([own, i, clip, same]) => [`${own}_${s.toLowerCase()}`, { on: i + k * 4, clip: `${clip}.${s}`, ...(same ? { same } : {}) }] as const),
    ...([['thigh', 12, 'thigh', true], ['calf', 13, 'shin', true], ['foot', 14, 'foot', true], ['ball', 14, 'toe']] as const).map(([own, i, clip, same]) => [`${own}_${s.toLowerCase()}`, { on: i + k * 4, clip: `${clip}.${s}`, ...(same ? { same } : {}) }] as const),
    ...['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => ['01', '02', '03'].map((n) => [`${f}_${n}_${s.toLowerCase()}`, { on: 6 + k * 4, clip: `${f === 'thumb' ? '' : 'f_'}${f}.${n}.${s}` }] as const)),
  ])),
};
/**
 * The bones of a whole person in files other apps read: the character's own, by the names they have there, and after
 * them the finer ones of its back, head, toes and fingers. Each with the one it hangs from, and the person's own bone it
 * stands as; none for those that stand as the character's.
 */
const FINE: readonly { name: string; on: number; own?: string }[] = (() => {
  const all: { name: string; on: number; own?: string }[] = BONE_NAMES.map((name, i) => ({ name, on: BONE_ON[i]! })), N = all.length, hand = { l: BONE_NAMES.indexOf('LeftHand'), r: BONE_NAMES.indexOf('RightHand') };
  all.push({ name: 'Spine', on: 0, own: 'spine_01' }, { name: 'Spine1', on: N, own: 'spine_02' }, { name: 'Head', on: 2, own: 'head' }, { name: 'LeftToeBase', on: BONE_NAMES.indexOf('LeftFoot'), own: 'ball_l' }, { name: 'RightToeBase', on: BONE_NAMES.indexOf('RightFoot'), own: 'ball_r' });
  for (const [s, side] of [['l', 'Left'], ['r', 'Right']] as const) for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (const n of [1, 2, 3]) all.push({ name: `${side}Hand${f}${n}`, on: n === 1 ? hand[s] : all.length - 1, own: `${f.toLowerCase()}_0${n}_${s}` });
  // The chest hangs on the back now, and where the person's own bone is finer than the character's, it is that one.
  for (const [name, more] of [['Chest', { on: N + 1 }], ['Neck', { own: 'neck_01' }], ['LeftShoulder', { own: 'clavicle_l' }], ['RightShoulder', { own: 'clavicle_r' }]] as const) Object.assign(all[BONE_NAMES.indexOf(name)]!, more);
  return all;
})();
export const PERSON_BONES: readonly string[] = FINE.map((b) => b.name), PERSON_ON: readonly number[] = FINE.map((b) => b.on);
const headOf = PERSON_BONES.indexOf('Head'), fineOf = (own: string): number => { const i = FINE.findIndex((b) => b.own === own); return i < 0 ? OWN[own]!.on : i; };
/** The bone a head hangs on, whole person or not, and the one in a file each of a person's own goes with. */
export const headBone = BONE_NAMES.indexOf('Neck'), headIn = (fine: boolean) => (fine ? headOf : headBone), personBones = (names: readonly string[]): number[] => names.map(fineOf);
/** What a whole person's bones are in a file, as built and in a pose: those of `PERSON_BONES`. Null for a character that is no whole person. */
export function fineBones(c: Character, objects: readonly SceneObject[]): ((pose: Pose, bones: readonly Placed[]) => Placed[]) | null {
  const o = objects.find((x) => x.group === c.name && x.person), own = o && skinOf(c.joints, o).own;
  if (!own) return null;
  const at = new Map(own.map((b, i) => [b.name, i]));
  return (pose, bones) => { const mine = placeOwn(bodyOf(c.joints), own, pose, bones); return FINE.map((b, i) => (b.own ? mine[at.get(b.own)!]! : bones[i]!)); };
}
/** What lines a person's fingers up with the figure's, at rest. */
const fingerLines = new WeakMap<readonly Bone[], { of: MoveLibrary; lines: M3[] }>();
function lineFingers(b: Body, own: readonly Bone[], lib: MoveLibrary): M3[] {
  const had = fingerLines.get(own);
  if (had?.of === lib) return had.lines;
  const back = over(facingOf(b)), lines = own.map((bone) => {
    const m = /^(.*\.0)(\d)(\.[LR])$/.exec(OWN[bone.name]!.clip);
    if (!m) return ONE;
    const n = Math.min(2, Number(m[2])), rest = (k: number) => lib.rest[`${m[1]}${k}${m[3]}`]!;
    return between(onto(back, sub(bone.to, bone.from)), sub(rest(n + 1), rest(n)));
  });
  fingerLines.set(own, { of: lib, lines });
  return lines;
}
/** Every bone of a person where the character's bones have it: its back bends along its length, its fingers as the move has them. */
function placeOwn(b: Body, own: readonly Bone[], pose: Pose, bones: readonly Placed[]): Placed[] {
  const lib = moveLibrary(), full = lib && fullOf(b, lib, pose), F = facingOf(b), back = over(F), mains = lib && turnsIn(b, lib, full!), lines = lib && lineFingers(b, own, lib);
  const turns = own.map((bone, i): M3 => {
    const { on, clip, same } = OWN[bone.name]!, main = bones[on]!.turn;
    if (same || !lib) return main;
    // As it is turned in the move, and with whatever its main bone is turned besides.
    const more = (k: number) => mul(bones[k]!.turn, over(mains![k]!));
    const extra = bone.name === 'neck_01' ? matrixOfQuat(mixTurns(Float32Array.from(quatOf(more(1))), Float32Array.from(quatOf(more(2))), 0.5), 0) : more(on);
    return mul(extra, mul(mul(F, mul(matrixOfQuat(full!, lib.bones.indexOf(clip) * 4), lines![i]!)), back));
  });
  const out = new Array<Placed>(own.length), at = new Map(own.map((bone, i) => [bone.name, i]));
  const put = (i: number): Placed => {
    if (out[i]) return out[i]!;
    const bone = own[i]!, { on, same } = OWN[bone.name]!, up = bone.on >= 0 && bone.name !== 'pelvis' ? put(bone.on) : null;
    const p = same || bone.name === 'pelvis' ? bones[on]!.p : up ? add(up.p, onto(up.turn, sub(bone.from, up.from))) : bones[on]!.p;
    return (out[i] = { from: bone.from, p, turn: turns[i]! });
  };
  own.forEach((_, i) => put(i));
  // The back meets the chest where the character has it: what is over is shared along it.
  const chest = at.get('spine_03')!, two = out[at.get('spine_02')!]!, over_ = sub(out[chest]!.p, add(two.p, onto(two.turn, sub(own[chest]!.from, two.from))));
  (['spine_01', 'spine_02'] as const).forEach((name, k) => { const s = out[at.get(name)!]!; s.p = add(s.p, times(over_, (k + 1) / 3)); });
  return out;
}
function fit(joints: Joints, o: SceneObject): Skin {
  const nearest = (p: Vec3) => { let best = 0, d = Infinity; BONES.forEach((b, i) => { const e = far(p, joints[b.from], joints[b.to]) / THICK[i]!; if (e < d - 1e-9) { d = e; best = i; } }); return best; };
  if (o.kind === 'light' || o.kind === 'camera') return { bone: nearest(o.at) };
  if (o.person) return fitted(o);
  let m = modifiedMesh(o);
  if (!m?.positions.length) return { bone: nearest(o.at) };
  const inWorld = (positions: readonly number[]) => { const mm = matrixOf(o), out: Vec3[] = []; for (let i = 0; i < positions.length; i += 3) out.push([0, 1, 2].map((k) => mm[k]! * positions[i]! + mm[4 + k]! * positions[i + 1]! + mm[8 + k]! * positions[i + 2]! + mm[12 + k]!) as Vec3); return out; };
  // Nearly all of it round one bone (a head, a hat, a shoe, one part of an arm): it stays as it is and goes with the bone.
  const first = inWorld(m.positions), counts = new Map<number, number>();
  for (const p of first) { const b = nearest(p); counts.set(b, (counts.get(b) ?? 0) + 1); }
  const [most, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
  if (n >= first.length * 0.7) return { bone: most };
  // Else it bends where the bones do, and needs corners there to bend at.
  if (m.positions.length / 3 < 1500) m = densify(m, 1500);
  const points = inWorld(m.positions), N = points.length, B = BONES.length, bones = new Uint8Array(N * HELD), holds = new Float32Array(N * HELD);
  const reachOf = len(sub(joints.head, mid(joints.ankleL, joints.ankleR))) * 0.09;
  // Corners in one place are one corner here, or the shape would come apart there.
  const at = new Map<string, number>(), same = points.map((p, i) => { const k = p.map((v) => Math.round(v * 1e4)).join(); const had = at.get(k); if (had !== undefined) return had; at.set(k, i); return i; });
  let held: Float32Array = new Float32Array(N * B);
  points.forEach((p, i) => {
    const away = BONES.map((b, k) => far(p, joints[b.from], joints[b.to]) / THICK[k]!), own = nearest(p);
    BONES.forEach((_, k) => { if (nextTo(own, k)) held[i * B + k] = k === own ? 1 : smooth(1 - ((away[k]! - away[own]!) * Math.min(THICK[k]!, THICK[own]!)) / reachOf); });
  });
  // Evened out over the surface, so it bends in a curve rather than a crease.
  const beside = Array.from({ length: N }, () => new Set<number>());
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const x = same[m.indices[t + k]!]!, y = same[m.indices[t + ((k + 1) % 3)]!]!; if (x !== y) { beside[x]!.add(y); beside[y]!.add(x); } }
  const even = (list: Float32Array) => { for (let i = 0; i < N; i++) { let sum = 0; for (let k = 0; k < B; k++) sum += list[i * B + k]!; if (sum) for (let k = 0; k < B; k++) list[i * B + k]! /= sum; } return list; };
  held = even(held);
  for (let pass = 0; pass < 8; pass++) {
    const next = new Float32Array(held);
    for (let i = 0; i < N; i++) { const near = beside[i]!; if (near.size) for (let k = 0; k < B; k++) { let sum = 0; for (const n of near) sum += held[n * B + k]!; next[i * B + k] = 0.4 * held[i * B + k]! + (0.6 * sum) / near.size; } }
    held = next;
  }
  for (let i = 0; i < N; i++) {
    const from = same[i]! * B, most = BONES.map((_, k) => k).sort((x, y) => held[from + y]! - held[from + x]!).slice(0, HELD), sum = most.reduce((n, k) => n + held[from + k]!, 0) || 1;
    most.forEach((k, h) => { bones[i * HELD + h] = k; holds[i * HELD + h] = held[from + k]! / sum; });
  }
  return { mesh: { positions: points.flat(), indices: m.indices, ...(m.faces ? { faces: m.faces } : {}) }, bones, holds };
}
/** How many bones hold one corner. */
const HELD = 4;
/** How a thing hangs on its character's bones, for files: whole on one bone, or its shape as built with what holds each corner (by where the corner is). */
export function rigOf(joints: Joints, o: SceneObject, /** On a whole person's own bones (`PERSON_BONES`). */ fine = false): { bone: number } | { built: SceneObject; holds: (x: number, y: number, z: number) => { bones: readonly number[]; holds: readonly number[] } } {
  const skin = skinOf(joints, o);
  const on = (n: number) => (fine && n === headBone ? headOf : n);
  if (skin.bone !== undefined) return { bone: on(skin.bone) };
  const P = skin.mesh!.positions, key = (x: number, y: number, z: number) => `${Math.round(Math.fround(x) * 1e4)},${Math.round(Math.fround(y) * 1e4)},${Math.round(Math.fround(z) * 1e4)}`, at = new Map<string, number>();
  for (let i = 0; i < P.length; i += 3) at.set(key(P[i]!, P[i + 1]!, P[i + 2]!), i / 3);
  const { modifiers: _made, ...rest } = o;
  return { built: { ...rest, kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], mesh: skin.mesh! }, holds: (x, y, z) => { const i = (at.get(key(x, y, z)) ?? 0) * HELD; return { bones: [...skin.bones!.subarray(i, i + HELD)].map((n) => (!skin.own ? on(n) : fine ? fineOf(skin.own[n]!.name) : OWN[skin.own[n]!.name]!.on)), holds: [...skin.holds!.subarray(i, i + HELD)] }; } };
}
const mid = (a: Vec3, b: Vec3): Vec3 => times(add(a, b), 0.5);

/** Corners in the world as the object they are part of has them, unscaled. */
function restOf(o: SceneObject, P: readonly number[]): Float32Array {
  const m = turnMatrix(o.turn), out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) { const x = P[i]! - o.at[0], y = P[i + 1]! - o.at[1], z = P[i + 2]! - o.at[2]; for (let k = 0; k < 3; k++) out[i + k] = m[k]! * x + m[3 + k]! * y + m[6 + k]! * z; }
  return out;
}
/** One of its things where the bones have it. */
function put(o: SceneObject, skin: Skin, bones: readonly Placed[]): SceneObject {
  if (skin.bone !== undefined) {
    const b = bones[skin.bone]!, q = mul(b.turn, turnMatrix(o.turn));
    return { ...o, at: add(b.p, onto(b.turn, sub(o.at, b.from))), turn: turnOf(q) };
  }
  const P = skin.mesh!.positions, out = new Array<number>(P.length), near = bones.map((b) => ({ m: b.turn, t: sub(b.p, onto(b.turn, b.from)) }));
  for (let i = 0, c = 0; i < P.length; i += 3, c += HELD) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < HELD; k++) {
      const w = skin.holds![c + k]!;
      if (!w) continue;
      const { m, t } = near[skin.bones![c + k]!]!;
      x += w * (m[0] * P[i]! + m[1] * P[i + 1]! + m[2] * P[i + 2]! + t[0]);
      y += w * (m[3] * P[i]! + m[4] * P[i + 1]! + m[5] * P[i + 2]! + t[1]);
      z += w * (m[6] * P[i]! + m[7] * P[i + 1]! + m[8] * P[i + 2]! + t[2]);
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  const { modifiers: _made, ...rest } = o;
  return { ...rest, kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], mesh: { ...skin.mesh!, positions: out, ...(o.material?.surface ? { rest: (skin.rest ??= restOf(o, P)) } : {}) } };
}

/** The character's bones at a frame of the scene. */
export function characterAt(doc: SceneDoc, c: Character, frame: number, anim: Pick<Animation, 'fps'>, pose = poseOf(c, frame, anim.fps)) {
  const camera = c.watch ? doc.objects.find((o) => o.id === doc.camera) : undefined;
  return skeleton(c, pose, wayIn(doc, c, frame, anim), camera?.at ?? null);
}

/** A part of a lifelike head with its face doing something, before the bones take it along. */
function faced(skin: Skin, o: SceneObject, now: FaceNow): Skin {
  const by = o.person && skin.mesh && movedPart(o.person.who, o.person.part, now.moves, now.gaze); if (!by || by.length !== skin.mesh!.positions.length) return skin;
  const M = matrixOf(o), P = skin.mesh!.positions, positions = new Array<number>(P.length);
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) positions[i + k] = P[i + k]! + M[k]! * by[i]! + M[4 + k]! * by[i + 1]! + M[8 + k]! * by[i + 2]!;
  return { ...skin, mesh: { ...skin.mesh!, positions } };
}
/** The scene with every character as it is at a frame. `held` shows one in a pose that is being tried. */
export function posedCharacters(doc: SceneDoc, frame: number, anim: Pick<Animation, 'fps'>, held: { name: string; pose: Pose } | null = null): SceneDoc {
  const moved = new Map<string, { bones: Placed[]; own: (skin: Skin) => readonly Placed[] }>();
  const faces = new Map<string, FaceNow>();
  for (const c of doc.characters ?? []) if (c.moves.length || c.poses.length || c.watch || c.person || held?.name === c.name) {
    const who = talks(c) ? doc.objects.find((o) => o.group === c.name && o.person?.who.real)?.person!.who : undefined, face = who && faceNow(c, lookOf(who) ?? {}, frame, anim.fps, who.real!.faces[0]!.face); if (face) faces.set(c.name, face);
    const still = held?.name === c.name ? held.pose : poseOf(c, frame, anim.fps), pose = face?.nod && held?.name !== c.name ? { ...still, head: [still.head[0] + face.nod, still.head[1], still.head[2]] as Vec3 } : still, { bones } = characterAt(doc, c, frame, anim, pose);
    let own: Placed[] | null = null;
    moved.set(c.name, { bones, own: (skin) => (skin.own ? (own ??= placeOwn(bodyOf(c.joints), skin.own, pose, bones)) : bones) });
  }
  if (!moved.size) return doc;
  const joints = new Map((doc.characters ?? []).map((c) => [c.name, c.joints] as const));
  return { ...doc, objects: doc.objects.map((o) => { const at = o.group ? moved.get(o.group) : undefined; if (!at) return o; const skin = skinOf(joints.get(o.group!)!, o); const face = faces.get(o.group!); return put(o, face ? faced(skin, o, face) : skin, at.own(skin)); }) };
}

// ---- Making one ----
/** Bones for shapes that stand upright: where a body this tall and this wide would have them, facing the front. */
export function guessJoints(points: readonly Vec3[], parts: readonly { min: Vec3; max: Vec3 }[] = []): Joints {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!); }
  const tall = max[2] - min[2] || 1, x = (min[0] + max[0]) / 2, z = (f: number) => min[2] + tall * f;
  const slice = (lo: number, hi: number) => points.filter((p) => p[2] >= z(lo) && p[2] <= z(hi));
  // How wide its trunk is: without its arms, half its points lie nearer than this.
  const trunk = slice(0.45, 0.75).map((p) => Math.abs(p[0] - x)).sort((a, b) => a - b), y = middle(slice(0.4, 0.9).map((p) => p[1]), (min[1] + max[1]) / 2);
  const wide = Math.min(0.13 * tall, Math.max(0.06 * tall, trunk[Math.floor(trunk.length / 2)] ?? 0.1 * tall));
  // Its hands: what is furthest out to each side.
  const hand = (s: 1 | -1): Vec3 => { const out = points.filter((p) => (p[0] - x) * s > (max[0] - min[0]) * 0.47 && p[2] > z(0.25)); return out.length ? [middle(out.map((p) => p[0]), x), middle(out.map((p) => p[1]), y), middle(out.map((p) => p[2]), z(0.45))] : [x + s * wide * 1.6, y, z(0.45)]; };
  // A figure made of parts bends where one part of an arm or a leg ends and the next begins.
  const seam = (a: Vec3, b: Vec3, or: number) => {
    const d = sub(b, a), l = len(d) || 1, spans = parts.flatMap((p) => {
      const c = mid(p.min, p.max), t = dot(sub(c, a), d) / (l * l);
      if (t < 0 || t > 1.1 || far(c, a, b) > 0.07 * tall) return [];
      const half = (Math.abs(d[0]) * (p.max[0] - p.min[0]) + Math.abs(d[1]) * (p.max[1] - p.min[1]) + Math.abs(d[2]) * (p.max[2] - p.min[2])) / (2 * l * l);
      return half < 0.45 && half > 0.08 ? [[t - half, t + half] as const] : [];
    }).sort((p, q) => p[0] - q[0]);
    const found = spans.slice(1).map((s, i) => (s[0] + spans[i]![1]) / 2).filter((f) => f > 0.25 && f < 0.75).sort((p, q) => Math.abs(p - or) - Math.abs(q - or));
    return found[0] ?? or;
  };
  const joints = { hips: [x, y, z(0.52)], chest: [x, y, z(0.7)], neck: [x, y, z(0.82)], head: [x, y, z(0.97)] } as Partial<Joints> as Joints;
  for (const s of ['L', 'R'] as const) {
    const o = side(s), shoulder: Vec3 = [x + o * wide * 1.15, y, z(0.79)], tip = hand(o as 1 | -1), at = (f: number): Vec3 => mix3(shoulder, tip, f);
    joints[`shoulder${s}`] = shoulder; joints[`elbow${s}`] = at(seam(shoulder, tip, 0.45)); joints[`wrist${s}`] = at(0.83); joints[`hand${s}`] = tip;
    const lx = x + o * wide * 0.65, feet = slice(0, 0.08).filter((p) => (p[0] - x) * o > 0), front = feet.length ? Math.min(...feet.map((p) => p[1])) : y - 0.1 * tall, foot = feet.length ? middle(feet.map((p) => p[0]), lx) : lx;
    joints[`hip${s}`] = [lx, y, z(0.5)]; const bend = seam([lx, y, z(0.5)], [foot, y, z(0.06)], 0.5); joints[`knee${s}`] = [lerp(lx, foot, bend), y - 0.01 * tall, z(lerp(0.5, 0.06, bend))]; joints[`ankle${s}`] = [foot, y, z(0.06)];
    joints[`toe${s}`] = [foot, Math.min(front * 0.7 + y * 0.3, y - 0.04 * tall), z(0.02)];
  }
  return joints;
}
const middle = (list: number[], or: number) => { if (!list.length) return or; const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]!; };

/** Joints moved with the shapes they are in. */
export const joinedTo = (joints: Joints, move: (p: Vec3) => Vec3): Joints => Object.fromEntries(JOINTS.map((k) => [k, move(joints[k]).map((v) => Math.round(v * 1e4) / 1e4)])) as unknown as Joints;

/** A move put on the timeline: at the end of what it does already, `frame` when it does nothing yet. */
export function withMove(c: Character, move: MoveName, anim: Animation): { character: Character; end: number } {
  const start = c.moves.length ? Math.max(...c.moves.map((m) => m.end)) : anim.start, end = Math.min(MAX_FRAME, start + Math.round(INFO[move].long * anim.fps));
  const turn = c.moves.at(-1)?.turn;
  return { character: { ...c, moves: [...c.moves, { move, start, end, ...(turn ? { turn } : {}) }] }, end };
}

/** What a dragged hand, foot or head does to the pose: `to` is where it is taken, in the world. */
export function dragPose(c: Character, pose: Pose, way: { at: Vec3; turn: number }, joint: Joint, to: Vec3): Pose {
  const b = bodyOf(c.joints), now = skeleton(c, pose, way).joints, back = about(UP, -way.turn * rad), next: Pose = { ...pose, limbs: { ...pose.limbs } };
  const own = (v: Vec3): Vec3 => { const w = onto(back, v); return [dot(w, b.forward), dot(w, b.left), w[2]]; };
  const m = /^(wrist|elbow|hand|ankle|knee|toe)([LR])$/.exec(joint);
  if (m) {
    const s = m[2] as 'L' | 'R', arm = m[1] === 'wrist' || m[1] === 'elbow' || m[1] === 'hand', o = side(s);
    let start = now[`${arm ? 'shoulder' : 'hip'}${s}`];
    const way0 = way, first = arm ? b.upperArm : b.upperLeg, second = arm ? b.lowerArm : b.lowerLeg;
    if (m[1] === 'elbow' || m[1] === 'knee') next.limbs[`${arm ? 'upperArm' : 'thigh'}${s}`] = unit(own(sub(to, start)));
    else if (m[1] === 'hand' || m[1] === 'toe') next.limbs[`${arm ? 'hand' : 'foot'}${s}`] = unit(own(sub(to, now[`${arm ? 'wrist' : 'ankle'}${s}`])));
    else {
      // The elbow keeps to the side it is bent to; a straight arm bends down and out, a leg's knee forward.
      // Further than the arm goes, the body leans after it.
      const away = len(sub(to, start)) - (first + second);
      if (arm && away > 0) {
        const way = unit(own(sub(to, start))), trunk = len(sub(c.joints.shoulderL, c.joints.hips)) || 1, lean = Math.min(40, Math.atan2(away, trunk) / rad);
        next.spine = [pose.spine[0] + lean * way[0], pose.spine[1], pose.spine[2] + lean * way[1]];
        start = skeleton(c, next, way0).joints[`shoulder${s}`];
      }
      const was = pose.limbs[`${arm ? 'upperArm' : 'thigh'}${s}`], then = pose.limbs[`${arm ? 'lowerArm' : 'shin'}${s}`], bent = sub(was, then);
      const [upper, lower] = reach(own(sub(to, start)), first, second, arm ? add(times(bent, 2), [-0.3, o * 0.4, -0.5]) : add(times(bent, 1), [1, o * 0.05, 0]));
      next.limbs[`${arm ? 'upperArm' : 'thigh'}${s}`] = upper;
      next.limbs[`${arm ? 'lowerArm' : 'shin'}${s}`] = lower;
      if (arm) next.limbs[`hand${s}`] = lower;
    }
    return next;
  }
  if (joint === 'hips') {
    // Down, up or to a side over its feet, which stay: the knees give.
    const v = own(sub(to, now.hips)), down = Math.max(-0.95 * b.leg, Math.min(0.2 * b.leg, v[2])), aside = Math.max(-0.5, Math.min(0.5, pose.sway + v[1] / b.leg));
    for (const s of ['L', 'R'] as const) {
      const foot = own(sub(now[`ankle${s}`], now[`hip${s}`]));
      const [thigh, shin] = reach([foot[0], foot[1] - (aside - pose.sway) * b.leg, foot[2] - down], b.upperLeg, b.lowerLeg, [1, side(s) * 0.05, 0]);
      next.limbs[`thigh${s}`] = thigh;
      next.limbs[`shin${s}`] = shin;
    }
    next.sway = aside;
    return next;
  }
  const v = own(sub(to, joint === 'head' ? now.neck : now.hips)), tip = (max: number): Vec3 => [Math.max(-max, Math.min(max, Math.atan2(v[0], v[2]) / rad)), 0, Math.max(-max, Math.min(max, Math.atan2(v[1], v[2]) / rad))];
  if (joint === 'head') { const t = tip(60); next.head = [t[0] - pose.spine[0] - pose.hips[0], pose.head[1], t[2] - pose.spine[2] - pose.hips[2]]; }
  else if (joint === 'chest' || joint === 'neck') { const t = tip(70); next.spine = [t[0] - pose.hips[0], pose.spine[1], t[2] - pose.hips[2]]; }
  return next;
}
/** The same pose with left and right changed over. */
export function mirrored(p: Pose): Pose {
  const over = (v: Vec3): Vec3 => [v[0], -v[1] || 0, -v[2] || 0];
  const lib = p.full ? moveLibrary() : null, full = lib && new Float32Array(p.full!.length);
  lib?.bones.forEach((name, i) => { const from = lib.bones.indexOf(name.replace(/\.([LR])$/, (_, s: string) => (s === 'L' ? '.R' : '.L'))) * 4; full!.set([p.full![from]!, -p.full![from + 1]!, -p.full![from + 2]!, p.full![from + 3]!], i * 4); });
  return { ...p, ...(full ? { full } : {}), hips: over(p.hips), spine: over(p.spine), head: over(p.head), sway: -p.sway || 0, limbs: Object.fromEntries(LIMBS.map((l) => { const v = p.limbs[(l.slice(0, -1) + (l.endsWith('L') ? 'R' : 'L')) as Limb]; return [l, [v[0], -v[1] || 0, v[2]]]; })) as Record<Limb, Vec3> };
}
/** The pose held at a frame, in place of one there. */
export const withPose = (c: Character, frame: number, pose: Pose): Character => ({ ...c, poses: [...c.poses.filter((h) => h.frame !== frame), { frame, pose }].sort((a, b) => a.frame - b.frame) });

/** Something put on a character where it stands at a frame (a hat, a bag), turned back to where it would be as built. */
export function putOn(o: SceneObject, bones: readonly { from: Vec3; p: Vec3; turn: readonly number[] }[], joints: Joints): SceneObject {
  let best = 0, d = Infinity;
  BONES.forEach((b, i) => { const e = far(o.at, joints[b.from], joints[b.to]); if (e < d) { d = e; best = i; } });
  const b = bones[best]!, t = b.turn as M3, back: M3 = [t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]];
  return { ...o, at: add(b.from, onto(back, sub(o.at, b.p))), turn: turnOf(mul(back, turnMatrix(o.turn))) };
}
/** The joints a hand can take hold of. */
export const HANDLES: readonly Joint[] = ['wristL', 'wristR', 'elbowL', 'elbowR', 'ankleL', 'ankleR', 'kneeL', 'kneeR', 'hips', 'neck', 'head'];

// ---- The file ----
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const three = (v: unknown, d: Vec3, lo: number, hi: number): Vec3 => (Array.isArray(v) && v.length === 3 ? [num(v[0], d[0], lo, hi), num(v[1], d[1], lo, hi), num(v[2], d[2], lo, hi)] : [...d]);
const tidy = (v: Vec3): Vec3 => v.map((x) => Math.round(x * 1000) / 1000 + 0) as Vec3;

/** Where a grown person's joints are, until its own are known. */
const ADULT: Joints = {
  hips: [0, 0.004, 0.972], chest: [0, 0.038, 1.195], neck: [0, -0.004, 1.541], head: [0, -0.031, 1.805],
  shoulderL: [0.186, -0.01, 1.436], elbowL: [0.362, -0.012, 1.236], wristL: [0.495, -0.201, 1.109], handL: [0.543, -0.289, 1.054],
  shoulderR: [-0.186, -0.01, 1.436], elbowR: [-0.362, -0.012, 1.236], wristR: [-0.495, -0.201, 1.109], handR: [-0.543, -0.289, 1.054],
  hipL: [0.109, 0.015, 0.965], kneeL: [0.153, -0.02, 0.513], ankleL: [0.191, -0.003, 0.091], toeL: [0.194, -0.129, 0.027],
  hipR: [-0.109, 0.015, 0.965], kneeR: [-0.153, -0.02, 0.513], ankleR: [-0.191, -0.003, 0.091], toeR: [-0.194, -0.129, 0.027],
};
/** Where the joints of a person are, as it stands in the scene; null for a character that is not one. */
export function jointsIn(members: readonly SceneObject[]): Joints | null {
  const o = members.find((x) => x.person);
  if (!o) return null;
  const j = bodyFor(o.person!.who)?.joints ?? ADULT, M = matrixOf(o);
  return Object.fromEntries(JOINTS.map((k) => [k, [0, 1, 2].map((n) => M[n]! * j[k][0] + M[4 + n]! * j[k][1] + M[8 + n]! * j[k][2] + M[12 + n]!)])) as unknown as Joints;
}

/** The file's characters: those with a group in the scene; missing joints are guessed from the ones there are. */
export function readCharacters(v: unknown, objects: readonly SceneObject[], fps = 24): Character[] {
  if (!Array.isArray(v)) return [];
  const out: Character[] = [];
  for (const r of v.slice(0, 50) as Record<string, unknown>[]) {
    const name = typeof r?.name === 'string' ? r.name.trim() : '';
    const members = objects.filter((o) => o.group === name);
    if (!name || !members.length || out.some((c) => c.name === name)) continue;
    const person = jointsIn(members), given: Record<string, unknown> = person ?? ((r.joints ?? {}) as Record<string, unknown>);
    const guess = JOINTS.every((k) => Array.isArray(given[k])) ? null : guessFor(members);
    const joints = Object.fromEntries(JOINTS.map((k) => [k, three(given[k], guess?.[k] ?? [0, 0, 0], -1e6, 1e6)])) as unknown as Joints;
    const moves = (Array.isArray(r.moves) ? r.moves : []).slice(0, 500).flatMap((m: Record<string, unknown>): Move[] => {
      if (!m || !MOVES.includes(m.move as MoveName)) return [];
      const start = Math.round(num(m.start, 1, 0, MAX_FRAME)), end = Math.round(num(m.end, start + 48, start + 1, MAX_FRAME)), speed = num(m.speed, 1, 0.1, 5), turn = num(m.turn, 0, -3600, 3600);
      return [{ move: m.move as MoveName, start, end, ...(speed !== 1 ? { speed } : {}), ...(turn ? { turn } : {}) }];
    }).sort((a, b) => a.start - b.start);
    const rest = bodyOf(joints).rest, byFrame = new Map<number, HeldPose>();
    for (const h of (Array.isArray(r.poses) ? r.poses : []).slice(0, 1000) as Record<string, unknown>[]) {
      if (typeof h?.frame !== 'number') continue;
      const p = (h.pose ?? {}) as Record<string, unknown>, l = (p.limbs ?? {}) as Record<string, unknown>, frame = Math.round(num(h.frame, 1, 0, MAX_FRAME));
      byFrame.set(frame, { frame, pose: { hips: three(p.hips, [0, 0, 0], -180, 180), spine: three(p.spine, [0, 0, 0], -180, 180), head: three(p.head, [0, 0, 0], -180, 180), lift: num(p.lift, 0, -2, 10), sway: num(p.sway, 0, -2, 2), ...(p.ahead ? { ahead: num(p.ahead, 0, -5, 5) } : {}),
        limbs: Object.fromEntries(LIMBS.map((k) => [k, unit(three(l[k], rest.limbs[k], -100, 100), rest.limbs[k])])) as Record<Limb, Vec3> } });
    }
    const blend = num(r.blend, 0.3, 0, 5);
    const path = (Array.isArray(r.path) ? r.path : []).slice(0, 100).flatMap((p: unknown): [number, number][] => (Array.isArray(p) && p.length >= 2 ? [[num(p[0], 0, -1e6, 1e6), num(p[1], 0, -1e6, 1e6)]] : []));
    out.push({ name, joints, ...(person ? { person: true as const } : {}), moves, poses: [...byFrame.values()].sort((a, b) => a.frame - b.frame), ...(blend !== 0.3 ? { blend } : {}), ...(r.watch === true ? { watch: true as const } : {}), ...(r.float === true ? { float: true as const } : {}), ...(path.length ? { path } : {}), ...readTalk(r as Record<string, unknown>, fps, MAX_FRAME) });
  }
  return out;
}

/** The characters as the file keeps them: a limb held as it was built is left out. */
export function writeCharacters(list: readonly Character[], objects: readonly SceneObject[] = []): unknown[] {
  return list.map((c) => {
    const rest = bodyOf(c.joints).rest;
    return {
      name: c.name, ...(personIn(c.name, objects) ?? { joints: Object.fromEntries(JOINTS.map((k) => [k, c.joints[k].map((v) => Math.round(v * 1e4) / 1e4 + 0)])) }),
      ...(c.moves.length ? { moves: c.moves } : {}),
      ...(c.poses.length ? { poses: c.poses.map(({ frame, pose }) => ({ frame, pose: {
        ...Object.fromEntries((['hips', 'spine', 'head'] as const).filter((k) => pose[k].some((v) => v !== 0)).map((k) => [k, tidy(pose[k])])), ...(pose.lift ? { lift: pose.lift } : {}), ...(pose.sway ? { sway: pose.sway } : {}), ...(pose.ahead ? { ahead: pose.ahead } : {}),
        limbs: Object.fromEntries(LIMBS.filter((l) => len(sub(pose.limbs[l], rest.limbs[l])) > 1e-3).map((l) => [l, tidy(pose.limbs[l])])),
      } })) } : {}),
      ...(c.blend !== undefined ? { blend: c.blend } : {}), ...(c.watch ? { watch: true } : {}), ...(c.float ? { float: true } : {}),
      ...(c.says?.length ? { says: c.says } : {}), ...(c.looks?.length ? { looks: c.looks } : {}), ...(c.lively === false ? { lively: false } : {}),
      ...(c.path?.length ? { path: c.path.map((p) => p.map((v) => Math.round(v * 1000) / 1000)) } : {}),
    };
  });
}

/** Bones for these shapes. */
export const guessFor = (objects: readonly SceneObject[]): Joints => guessJoints(cornersOf(objects), objects.flatMap((o) => {
  const c = cornersOf([o]), by = (pick: (...n: number[]) => number, k: number) => c.reduce((n, p) => pick(n, p[k]!), c[0]?.[k] ?? 0);
  return c.length ? [{ min: [0, 1, 2].map((k) => by(Math.min, k)) as Vec3, max: [0, 1, 2].map((k) => by(Math.max, k)) as Vec3 }] : [];
}));
/** Every corner of these shapes, in the world. */
export function cornersOf(objects: readonly SceneObject[]): Vec3[] {
  return objects.flatMap((o) => {
    if (o.kind === 'light' || o.kind === 'camera') return [];
    const m = matrixOf(o), p = modifiedMesh(o)?.positions ?? [], out: Vec3[] = [];
    for (let i = 0; i < p.length; i += 3) out.push([0, 1, 2].map((k) => m[k]! * p[i]! + m[4 + k]! * p[i + 1]! + m[8 + k]! * p[i + 2]! + m[12 + k]!) as Vec3);
    return out;
  });
}

const SIDED = /^(?:left|l)(?=[^a-z]|[A-Z])|(?:[._ -])(?:left|l)$|^Left|_l_/i, RIGHT = /^(?:right|r)(?=[^a-z]|[A-Z])|(?:[._ -])(?:right|r)$|^Right|_r_/i;
/** The joints of a skeleton another app made, by its bones' names (Mixamo, Blender, VRM, game engines) and where each starts; null when it is not a body's. */
export function jointsNamed(bones: readonly { name: string; at: Vec3 }[]): Joints | null {
  const plain = bones.map((b) => { const name = b.name.replace(/^.*:/, '').replace(/^(DEF|ORG|J_Bip|Bip\d*|CC_Base)[-_ ]?/i, ''), side = RIGHT.test(name) || /^R_/i.test(name) ? 'R' : SIDED.test(name) || /^L_/i.test(name) ? 'L' : ''; return { at: b.at, side, key: name.toLowerCase().replace(/left|right/g, '').replace(/(^|[._ -])[lrc]([._ -]|$)/g, '$1').replace(/[^a-z0-9]/g, '') }; });
  const find = (side: string, ...names: RegExp[]) => { for (const n of names) { const got = plain.find((b) => b.side === side && n.test(b.key)); if (got) return got.at; } return null; };
  const hips = find('', /^hips?$/, /^pelvis/, /^root$/), neck = find('', /^neck/), head = find('', /^head$/), chest = find('', /^(upper)?chest/, /^spine(2|3|002|003|02|03)$/, /^spine/);
  if (!hips || !head) return null;
  const top = find('', /^head(top|end|tip)/), n = neck ?? mix3(hips, head, 0.88), j = { hips, chest: chest && len(sub(chest, hips)) > 1e-4 ? chest : mix3(hips, n, 0.6), neck: n, head: top ?? add(head, times(sub(head, n), len(sub(head, n)) < 0.05 * len(sub(head, hips)) ? 0 : 1.6)) } as Joints;
  if (!top && len(sub(j.head, n)) < 1e-3) j.head = add(n, times(sub(n, hips), 0.4));
  for (const s of ['L', 'R'] as const) {
    const shoulder = find(s, /^(upperarm|uparm|arm)/), elbow = find(s, /^(forearm|lowerarm|lowarm|elbow)/), wrist = find(s, /^(hand|wrist)$/);
    const hip = find(s, /^(upleg|upperleg|thigh)/), knee = find(s, /^(leg|lowerleg|lowleg|calf|shin|knee)$/, /^(calf|shin)/), ankle = find(s, /^(foot|ankle)/), toe = find(s, /^(toe|ball)/);
    if (!shoulder || !elbow || !wrist || !hip || !knee || !ankle) return null;
    j[`shoulder${s}`] = shoulder; j[`elbow${s}`] = elbow; j[`wrist${s}`] = wrist; j[`hand${s}`] = add(wrist, times(sub(wrist, elbow), 0.4));
    j[`hip${s}`] = hip; j[`knee${s}`] = knee; j[`ankle${s}`] = ankle; j[`toe${s}`] = toe ?? [ankle[0], ankle[1], ankle[2]];
  }
  // No toes named: they point the way it faces, straight away from the line of its hips.
  for (const s of ['L', 'R'] as const) if (len(sub(j[`toe${s}`], j[`ankle${s}`])) < 1e-4) { const f = unit(cross(sub(j.hipL, j.hipR), UP), [0, -1, 0]), l = len(sub(j.kneeL, j.ankleL)); j[`toe${s}`] = add(j[`ankle${s}`], [f[0] * l * 0.4, f[1] * l * 0.4, -0.12 * l]); }
  return joinedTo(j, (p) => p);
}

/** A name for a new character that no group has. */
export const freshCharacter = (objects: readonly SceneObject[], base = 'Character') => freshName([...new Set(objects.flatMap((o) => (o.group ? [o.group] : [])))].map((name) => ({ name })), base);
